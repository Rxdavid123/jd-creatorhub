import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const NO_STORE = { 'Cache-Control': 'no-store' }
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function GET(request: Request) {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return NextResponse.json({ error: 'Log in to view your conversations.' }, { status: 401, headers: NO_STORE })

  const conversationId = new URL(request.url).searchParams.get('conversationId')
  if (!conversationId || !UUID_PATTERN.test(conversationId)) {
    return NextResponse.json({ error: 'Choose a valid conversation.' }, { status: 400, headers: NO_STORE })
  }

  const { data: conversation, error: conversationError } = await supabase
    .from('creator_ai_conversations')
    .select('id,title,module,updated_at')
    .eq('id', conversationId)
    .eq('creator_id', auth.user.id)
    .maybeSingle()

  if (conversationError) return NextResponse.json({ error: 'Conversation history is unavailable.' }, { status: 503, headers: NO_STORE })
  if (!conversation) return NextResponse.json({ error: 'That conversation is not available.' }, { status: 404, headers: NO_STORE })

  const { data: messages, error: messagesError } = await supabase
    .from('creator_ai_messages')
    .select('id,role,content,created_at')
    .eq('conversation_id', conversation.id)
    .eq('creator_id', auth.user.id)
    .order('created_at', { ascending: true })
    .limit(100)

  if (messagesError) return NextResponse.json({ error: 'Conversation messages are unavailable.' }, { status: 503, headers: NO_STORE })
  return NextResponse.json({ conversation, messages: messages ?? [] }, { headers: NO_STORE })
}
