import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic='force-dynamic'
const bucket='creator-private-attachments'
const maxSize=10*1024*1024
const extensions:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'}
const fail=(message:string,status:number)=>NextResponse.json({error:message},{status,headers:{'Cache-Control':'no-store'}})

export async function POST(request:Request){
  if(request.headers.get('origin')!==new URL(request.url).origin)return fail('Invalid request origin.',403)
  const length=Number(request.headers.get('content-length')||0)
  if(length>maxSize+64*1024)return fail('Attachment must be 10 MB or smaller.',413)
  const supabase=await createClient()
  const {data:{user}}=await supabase.auth.getUser()
  if(!user)return fail('Authentication required.',401)
  let form:FormData
  try{form=await request.formData()}catch{return fail('Invalid attachment upload.',400)}
  const conversationId=form.get('conversation_id'),file=form.get('file')
  if(typeof conversationId!=='string'||!/^[0-9a-f-]{36}$/i.test(conversationId)||!(file instanceof File))return fail('Choose a conversation and file.',400)
  if(file.size===0||file.size>maxSize||!extensions[file.type])return fail('Use a PDF, JPEG, PNG or WebP file up to 10 MB.',400)
  const {data:conversation,error:conversationError}=await supabase.from('creator_conversations').select('id').eq('id',conversationId).maybeSingle()
  if(conversationError||!conversation)return fail('Conversation unavailable.',404)
  const path=`${conversationId}/${user.id}/${crypto.randomUUID()}.${extensions[file.type]}`
  const {error}=await supabase.storage.from(bucket).upload(path,file,{contentType:file.type,upsert:false,cacheControl:'60'})
  if(error)return fail('Attachment could not be uploaded.',409)
  return NextResponse.json({attachment_path:path},{status:201,headers:{'Cache-Control':'no-store'}})
}

export async function GET(request:Request){
  const supabase=await createClient()
  const {data:{user}}=await supabase.auth.getUser()
  if(!user)return fail('Authentication required.',401)
  const path=new URL(request.url).searchParams.get('path')
  if(!path||path.length>500||!/^([0-9a-f-]{36})\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/i.test(path))return fail('Attachment unavailable.',404)
  const {data:message,error:messageError}=await supabase.from('creator_messages').select('id').eq('attachment_path',path).maybeSingle()
  if(messageError||!message)return fail('Attachment unavailable.',404)
  const {data,error}=await supabase.storage.from(bucket).createSignedUrl(path,60)
  if(error||!data?.signedUrl)return fail('Attachment unavailable.',404)
  return NextResponse.redirect(data.signedUrl,{status:302,headers:{'Cache-Control':'private, no-store'}})
}
