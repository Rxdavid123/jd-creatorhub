import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { CreatorAssistantWorkspace } from '@/components/ai-assistant/creator-assistant-workspace'
import { loadCreatorBusinessSnapshot } from '@/lib/ai-assistant/business-data'
import type { AssistantModuleId } from '@/lib/ai-assistant/catalog'
import { getPlatformUserContext, isPlatformSchemaMissing } from '@/lib/platform-subscription-server'

export const metadata: Metadata = {
  title: 'AI Creator Assistant | JD CreatorHub',
  description: 'Get creator business advice grounded in your own products and order data.',
  robots: { index: false, follow: false },
}

type Conversation = { id: string; title: string; module: AssistantModuleId; updated_at: string }
type Message = { id: string; role: 'user' | 'assistant'; content: string; created_at: string }

export default async function AiCreatorAssistantPage() {
  const { supabase, user } = await getPlatformUserContext()
  if (!user) redirect('/login')

  const [businessResult, historyResult] = await Promise.all([
    loadCreatorBusinessSnapshot(supabase, user.id),
    supabase
      .from('creator_ai_conversations')
      .select('id,title,module,updated_at')
      .eq('creator_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(20),
  ])

  const conversations = (historyResult.data ?? []) as Conversation[]
  let initialMessages: Message[] = []
  if (conversations[0]) {
    const messagesResult = await supabase
      .from('creator_ai_messages')
      .select('id,role,content,created_at')
      .eq('conversation_id', conversations[0].id)
      .eq('creator_id', user.id)
      .order('created_at', { ascending: true })
      .limit(100)
    if (!messagesResult.error) initialMessages = (messagesResult.data ?? []) as Message[]
  }

  const historyStatus = historyResult.error
    ? isPlatformSchemaMissing(historyResult.error) ? 'migration_required' : 'unavailable'
    : 'ready'

  return (
    <CreatorAssistantWorkspace
      conversations={conversations}
      initialMessages={initialMessages}
      initialModule={conversations[0]?.module ?? 'business_advisor'}
      snapshot={businessResult.ok ? businessResult.snapshot : null}
      historyStatus={historyStatus}
    />
  )
}
