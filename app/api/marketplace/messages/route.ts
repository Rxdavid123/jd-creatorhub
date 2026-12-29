import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Authentication required.', 401)
  const conversationId = new URL(request.url).searchParams.get('conversation')
  if (!conversationId || !/^[0-9a-f-]{36}$/i.test(conversationId)) return fail('Choose a conversation.', 400)
  const { data: conversation, error: conversationError } = await supabase.from('creator_conversations').select('id,participant_a,participant_b').eq('id', conversationId).maybeSingle()
  if (conversationError || !conversation || ![conversation.participant_a,conversation.participant_b].includes(user.id)) return fail('Conversation unavailable.', 404)
  const otherId = conversation.participant_a === user.id ? conversation.participant_b : conversation.participant_a
  const { data: messages,error }=await supabase.from('creator_messages').select('id,sender_id,body,attachment_path,created_at,read_at').eq('conversation_id',conversationId).order('created_at',{ascending:true}).limit(200)
  if(error) return fail('Messages are unavailable.',503)
  const unread=(messages??[]).filter(message=>message.sender_id!==user.id && !message.read_at).map(message=>message.id)
  if(unread.length) await supabase.from('creator_messages').update({read_at:new Date().toISOString()}).in('id',unread).eq('conversation_id',conversationId)
  const {data: profile}=await supabase.from('creator_marketplace_profiles').select('display_name,username').eq('creator_id',otherId).maybeSingle()
  return NextResponse.json({conversation:{id:conversationId,otherCreator:profile},messages:messages??[]},{headers:{'Cache-Control':'no-store'}})
}

export async function POST(request: Request) {
  const supabase=await createClient()
  const {data:{user}}=await supabase.auth.getUser()
  if(!user) return fail('Authentication required.',401)
  if(request.headers.get('origin')!==new URL(request.url).origin) return fail('Invalid request origin.',403)
  const raw=await request.text()
  if(raw.length>8000) return fail('Message is too long.',413)
  let body:Record<string,unknown>
  try { const value:unknown=JSON.parse(raw); if(!value||typeof value!=='object'||Array.isArray(value)) return fail('Invalid message.',400); body=value as Record<string,unknown> } catch { return fail('Invalid message.',400) }
  if(body.action==='open') {
    if(typeof body.creator_id!=='string'||!/^[0-9a-f-]{36}$/i.test(body.creator_id)) return fail('Choose a creator.',400)
    const {data,error}=await supabase.rpc('creator_marketplace_open_conversation',{p_other:body.creator_id})
    if(error) return fail('Conversation could not be opened.',409)
    return NextResponse.json({conversation_id:data},{status:201})
  }
  if(body.action!=='send'||typeof body.conversation_id!=='string'||!/^[0-9a-f-]{36}$/i.test(body.conversation_id)||typeof body.body!=='string'||body.body.trim().length<1||body.body.length>6000) return fail('Write a message of up to 6,000 characters.',400)
  const {data:conversation,error:conversationError}=await supabase.from('creator_conversations').select('id').eq('id',body.conversation_id).maybeSingle()
  if(conversationError||!conversation) return fail('Conversation unavailable.',404)
  const attachmentPath=body.attachment_path===null||body.attachment_path===undefined?null:typeof body.attachment_path==='string'&&body.attachment_path.length<=500?body.attachment_path:null
  if(body.attachment_path!=null&&(!attachmentPath||!attachmentPath.startsWith(`${body.conversation_id}/${user.id}/`))) return fail('Attachment path is invalid.',400)
  const {data,error}=await supabase.from('creator_messages').insert({conversation_id:body.conversation_id,sender_id:user.id,body:body.body.trim(),attachment_path:attachmentPath}).select('id,created_at').single()
  if(error) return fail('Message could not be sent.',409)
  return NextResponse.json({message:data},{status:201})
}
