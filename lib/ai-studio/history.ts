export const generationSelectFields = 'id,tool_id,status,error_code,output_text,created_at'

export type GenerationStatus = 'succeeded' | 'failed'

export type GenerationRecord = {
  id: string
  tool_id: string
  status: GenerationStatus
  error_code: string | null
  output_text: string | null
  created_at: string
}

export type NewGenerationRecord = {
  creator_id: string
  tool_id: string
  status: GenerationStatus
  error_code: string | null
  model: string
  input_chars: number
  output_text: string | null
}
