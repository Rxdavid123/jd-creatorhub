export const AI_STUDIO_MODEL = 'nvidia/nemotron-3.5-lightning-free'
export const AI_STUDIO_MAX_FIELD_CHARS = 2000
export const AI_STUDIO_MAX_TOTAL_CHARS = 6000

export const AI_STUDIO_CATEGORIES = [
  { id: 'products', label: 'Products' },
  { id: 'social', label: 'Social media' },
  { id: 'courses', label: 'Courses' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'insights', label: 'Business insights' },
] as const

export type AiStudioCategoryId = (typeof AI_STUDIO_CATEGORIES)[number]['id']

export type AiStudioField = {
  key: string
  label: string
  placeholder: string
  multiline?: boolean
  required?: boolean
}

export type AiStudioTool = {
  id: string
  category: AiStudioCategoryId
  title: string
  description: string
  fields: AiStudioField[]
  instruction: string
}

const productName: AiStudioField = { key: 'productName', label: 'Product name', placeholder: 'AI Automation Guide', required: true }
const productDetails: AiStudioField = { key: 'productDetails', label: 'What it includes', placeholder: 'A 20-page guide with templates and a checklist', multiline: true, required: true }
const audience: AiStudioField = { key: 'audience', label: 'Who it is for', placeholder: 'Small business owners who want to save time' }
const courseTitle: AiStudioField = { key: 'courseTitle', label: 'Course title', placeholder: 'Business Automation Basics', required: true }
const outcome: AiStudioField = { key: 'outcome', label: 'Main outcome for students', placeholder: 'Automate invoices and follow-ups', multiline: true }

export const aiStudioTools: AiStudioTool[] = [
  {
    id: 'product_titles',
    category: 'products',
    title: 'Product titles',
    description: 'Clear titles that name the outcome the buyer gets.',
    fields: [productDetails, audience],
    instruction: 'Write 5 product title options. Put each on its own line, keep each under 70 characters, and do not number them or wrap them in quotes.',
  },
  {
    id: 'product_description',
    category: 'products',
    title: 'Product description',
    description: 'A professional description that leads with the benefit.',
    fields: [productName, productDetails, audience],
    instruction: 'Write a product description of 120 to 180 words in short paragraphs. Lead with the benefit, then describe what is included.',
  },
  {
    id: 'product_highlights',
    category: 'products',
    title: 'Product highlights',
    description: 'Short bullet points for the product page.',
    fields: [productName, productDetails],
    instruction: 'Write 5 to 7 highlights as bullet points that start with "- ". Each highlight states one concrete benefit taken from the details provided.',
  },
  {
    id: 'product_tags',
    category: 'products',
    title: 'Categories and tags',
    description: 'A category suggestion and search tags.',
    fields: [productName, productDetails],
    instruction: 'Write exactly two lines. The first line is "Category: " followed by one category. The second line is "Tags: " followed by 8 comma-separated search tags.',
  },
  {
    id: 'improve_description',
    category: 'products',
    title: 'Improve a description',
    description: 'Rewrite an existing description without adding claims.',
    fields: [
      { key: 'currentDescription', label: 'Current description', placeholder: 'Paste your existing description', multiline: true, required: true },
      audience,
    ],
    instruction: 'Rewrite the description to be clearer and more persuasive. Keep every factual claim from the original. Do not add features, prices, or results that the original does not state.',
  },
  {
    id: 'instagram_caption',
    category: 'social',
    title: 'Instagram caption',
    description: 'A caption with a strong first line and a call to action.',
    fields: [productName, productDetails],
    instruction: 'Write an Instagram caption under 150 words. Open with a hook in the first line and finish with a clear call to action.',
  },
  {
    id: 'facebook_post',
    category: 'social',
    title: 'Facebook post',
    description: 'A friendly post with a clear next step.',
    fields: [productName, productDetails],
    instruction: 'Write a friendly Facebook post of 60 to 100 words that ends with a call to action.',
  },
  {
    id: 'launch_announcement',
    category: 'social',
    title: 'Launch announcement',
    description: 'An announcement for a new product or course.',
    fields: [productName, productDetails, { key: 'launchDate', label: 'Launch date', placeholder: 'Monday, 15 December' }],
    instruction: 'Write a launch announcement under 120 words. Mention the launch date exactly as given.',
  },
  {
    id: 'hashtags',
    category: 'social',
    title: 'Hashtags',
    description: 'Hashtags grouped by reach.',
    fields: [productName, { key: 'niche', label: 'Your niche', placeholder: 'Digital marketing for small businesses', required: true }],
    instruction: 'Suggest 15 hashtags in three groups labelled "Broad:", "Niche:", and "Branded:". Use only hashtags relevant to the niche.',
  },
  {
    id: 'ad_copy',
    category: 'social',
    title: 'Ad copy',
    description: 'Short headlines and body lines for paid ads.',
    fields: [productName, productDetails],
    instruction: 'Write 3 headlines under 40 characters each, then 3 body lines under 90 characters each. Label the two groups "Headlines:" and "Body:".',
  },
  {
    id: 'course_titles',
    category: 'courses',
    title: 'Course titles and descriptions',
    description: 'Title options with a short description for each.',
    fields: [{ key: 'topic', label: 'Course topic', placeholder: 'Automating small business admin', required: true }, audience],
    instruction: 'Write 5 course title options. Under each title, write a two-sentence course description.',
  },
  {
    id: 'course_outline',
    category: 'courses',
    title: 'Course outline',
    description: 'Modules and lesson titles for a course.',
    fields: [courseTitle, audience, outcome],
    instruction: 'Write a course outline with 4 to 6 modules. For each module give a module title and 3 to 4 lesson titles. Use plain text, not tables.',
  },
  {
    id: 'lesson_draft',
    category: 'courses',
    title: 'Lesson draft',
    description: 'A first draft for one lesson, for you to review.',
    fields: [
      { key: 'lessonTitle', label: 'Lesson title', placeholder: 'Setting up automatic invoices', required: true },
      courseTitle,
      { key: 'keyPoints', label: 'Key points to cover', placeholder: 'Tools, setup steps, common mistakes', multiline: true, required: true },
    ],
    instruction: 'Write a lesson draft of 300 to 450 words with an opening, three short sections, and a short recap. Begin the text with "DRAFT FOR REVIEW".',
  },
  {
    id: 'learning_objectives',
    category: 'courses',
    title: 'Learning objectives',
    description: 'Measurable objectives that start with action verbs.',
    fields: [courseTitle, audience],
    instruction: 'Write 4 to 6 learning objectives. Start each with an action verb and make each one measurable.',
  },
  {
    id: 'course_promo',
    category: 'courses',
    title: 'Course promotion',
    description: 'A promotional description for a course page.',
    fields: [courseTitle, audience, outcome],
    instruction: 'Write a promotional course description of 100 to 150 words that focuses on the student outcome.',
  },
  {
    id: 'announcement_email',
    category: 'marketing',
    title: 'Customer announcement email',
    description: 'An email with a subject line and a short body.',
    fields: [{ key: 'message', label: 'What to announce', placeholder: 'New membership tier opening this week', multiline: true, required: true }, audience],
    instruction: 'Write a customer announcement email. Start with "Subject: " and a subject line, then a greeting using {{first_name}}, then a body under 150 words.',
  },
  {
    id: 'discount_announcement',
    category: 'marketing',
    title: 'Discount announcement',
    description: 'An email and a short SMS-length version.',
    fields: [{ key: 'discount', label: 'Discount details', placeholder: '20% off until Sunday', required: true }, productName],
    instruction: 'Write a discount announcement email and a one-line SMS-length version. State the discount exactly as given and do not add other terms.',
  },
  {
    id: 'membership_promo',
    category: 'marketing',
    title: 'Membership promotion',
    description: 'Promotional text for a creator membership.',
    fields: [{ key: 'membershipName', label: 'Membership name', placeholder: 'Insider Circle', required: true }, productDetails],
    instruction: 'Write promotional text for a membership of 80 to 120 words. Describe what members receive without inventing benefits.',
  },
  {
    id: 'booking_promo',
    category: 'marketing',
    title: 'Booking service promotion',
    description: 'Promotional text for a bookable service.',
    fields: [{ key: 'serviceName', label: 'Service name', placeholder: '30-minute strategy call', required: true }, productDetails],
    instruction: 'Write promotional text for a booking service of 60 to 100 words with a call to book. Do not state prices or availability unless the details include them.',
  },
  {
    id: 'followup_message',
    category: 'marketing',
    title: 'Customer follow-up',
    description: 'A polite follow-up message draft.',
    fields: [{ key: 'customerContext', label: 'Customer situation', placeholder: 'Bought the guide last week and has not replied', multiline: true, required: true }],
    instruction: 'Write a polite follow-up message under 100 words. Do not promise delivery dates, refunds, or outcomes unless the situation states them.',
  },
  {
    id: 'business_insights',
    category: 'insights',
    title: 'Business suggestions',
    description: 'Practical suggestions based on your actual order statistics.',
    fields: [
      { key: 'summary', label: 'Actual store statistics', placeholder: 'Statistics appear here from your orders', multiline: true, required: true },
    ],
    instruction: 'You are reviewing a creator\'s actual store statistics. Give 3 to 5 practical suggestions. Start each line with "Statistic:" when you restate a figure from the input, or "Suggestion:" when you give advice. Never invent figures.',
  },
]

export const AI_STUDIO_SYSTEM_PROMPT = 'You help independent creators write business content for JD CreatorHub. Write only the requested content, with no preamble or closing remarks. Do not invent prices, guarantees, testimonials, or statistics that the creator did not provide.'

export function getAiStudioTool(toolId: string): AiStudioTool | undefined {
  return aiStudioTools.find(tool => tool.id === toolId)
}

export function buildGenerationPrompt(tool: AiStudioTool, values: Record<string, string>) {
  return {
    system: `${AI_STUDIO_SYSTEM_PROMPT}\n\n${tool.instruction}`,
    prompt: tool.fields.map(field => `${field.label}: ${values[field.key] ?? ''}`).join('\n'),
  }
}

export type ParsedGenerationRequest = { tool: AiStudioTool; values: Record<string, string> }
export type ParseGenerationRequestResult = { ok: true; value: ParsedGenerationRequest } | { ok: false; error: string }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseGenerationRequest(body: unknown): ParseGenerationRequestResult {
  if (!isPlainRecord(body)) return { ok: false, error: 'Send a JSON object with toolId and values.' }

  const tool = typeof body.toolId === 'string' ? getAiStudioTool(body.toolId) : undefined
  if (!tool) return { ok: false, error: 'Choose a valid AI Studio tool.' }

  const rawValues = isPlainRecord(body.values) ? body.values : {}
  const values: Record<string, string> = {}
  let totalLength = 0

  for (const field of tool.fields) {
    const raw = rawValues[field.key]
    const value = typeof raw === 'string' ? raw.trim() : ''

    if (value.includes('\u0000')) return { ok: false, error: `${field.label} contains unsupported characters.` }
    if (field.required && value.length === 0) return { ok: false, error: `${field.label} is required.` }
    if (value.length > AI_STUDIO_MAX_FIELD_CHARS) {
      return { ok: false, error: `${field.label} must be ${AI_STUDIO_MAX_FIELD_CHARS} characters or fewer.` }
    }

    totalLength += value.length
    values[field.key] = value
  }

  if (totalLength > AI_STUDIO_MAX_TOTAL_CHARS) {
    return { ok: false, error: 'Your inputs are too long together. Shorten them and try again.' }
  }

  return { ok: true, value: { tool, values } }
}
