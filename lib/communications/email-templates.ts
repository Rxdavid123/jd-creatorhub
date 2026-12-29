export type EmailTemplate = { subject: string; html: string; text: string }

export const emailTemplates: Record<string, EmailTemplate> = {
  welcome: {
    subject: 'Welcome to JD CreatorHub, {{name}}',
    html: '<main><h1>Welcome, {{name}}</h1><p>Your JD CreatorHub account is ready.</p><p><a href="{{action_url}}">Open your account</a></p></main>',
    text: 'Welcome, {{name}}. Your JD CreatorHub account is ready. Open your account: {{action_url}}',
  },
  order_update: {
    subject: 'Order update: {{order_reference}}',
    html: '<main><h1>Order update</h1><p>Order {{order_reference}}: {{status}}</p><p>{{message}}</p></main>',
    text: 'Order {{order_reference}}: {{status}}. {{message}}',
  },
  message_notice: {
    subject: 'You have a new CreatorHub message',
    html: '<main><h1>New message from {{sender_name}}</h1><p>{{message_preview}}</p><p><a href="{{action_url}}">View conversation</a></p></main>',
    text: 'New message from {{sender_name}}: {{message_preview}}. View conversation: {{action_url}}',
  },
  collaboration_invite: {
    subject: 'Collaboration invitation from {{sender_name}}',
    html: '<main><h1>You have a collaboration invitation</h1><p>{{message}}</p><p><a href="{{action_url}}">Review invitation</a></p></main>',
    text: 'You have a collaboration invitation from {{sender_name}}. {{message}} Review: {{action_url}}',
  },
  affiliate_invite: {
    subject: 'Affiliate invitation from {{sender_name}}',
    html: '<main><h1>Affiliate invitation</h1><p>{{message}}</p><p><a href="{{action_url}}">Review invitation</a></p></main>',
    text: 'Affiliate invitation from {{sender_name}}. {{message}} Review: {{action_url}}',
  },
  commission_update: {
    subject: 'Affiliate commission update',
    html: '<main><h1>Commission update</h1><p>{{message}}</p><p><a href="{{action_url}}">View affiliate activity</a></p></main>',
    text: 'Commission update: {{message}} View: {{action_url}}',
  },
  subscription_update: {
    subject: 'Subscription update for your account',
    html: '<main><h1>Subscription update</h1><p>{{message}}</p><p><a href="{{action_url}}">Review billing</a></p></main>',
    text: 'Subscription update: {{message}} Review billing: {{action_url}}',
  },
  support_update: {
    subject: 'Support ticket update',
    html: '<main><h1>Support ticket update</h1><p>{{message}}</p><p><a href="{{action_url}}">View your ticket</a></p></main>',
    text: 'Support ticket update: {{message}} View: {{action_url}}',
  },
  security_notice: {
    subject: 'Important security notice for your account',
    html: '<main><h1>Account security notice</h1><p>{{message}}</p><p><a href="{{action_url}}">Review account activity</a></p></main>',
    text: 'Account security notice: {{message}} Review account activity: {{action_url}}',
  },
}

export function escapeEmailHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)
}

export function renderEmailTemplate(templateKey: string, values: Record<string, unknown>): EmailTemplate | null {
  const template = emailTemplates[templateKey]
  if (!template) return null
  const render = (source: string) => source.replace(/\{\{([a-z][a-z0-9_]*)\}\}/gi, (_, key: string) => {
    const raw = values[key]
    if (key === 'action_url') {
      const target = String(raw ?? '')
      const safeTarget = target.startsWith('/') && !target.startsWith('//') && !target.includes('\\') && !/[\u0000-\u001f]/.test(target) ? target : ''
      return escapeEmailHtml(safeTarget)
    }
    return escapeEmailHtml(raw)
  })
  return { subject: render(template.subject), html: render(template.html), text: render(template.text) }
}
