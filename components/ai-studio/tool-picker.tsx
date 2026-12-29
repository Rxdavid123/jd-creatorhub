import { AI_STUDIO_CATEGORIES, type AiStudioTool } from '@/lib/ai-studio/catalog'

type ToolPickerProps = {
  tools: AiStudioTool[]
  selectedToolId: string
  onSelect: (toolId: string) => void
}

export function ToolPicker({ tools, selectedToolId, onSelect }: ToolPickerProps) {
  return (
    <nav aria-label="AI Studio tools" className="flex flex-col gap-5">
      {AI_STUDIO_CATEGORIES.map(category => {
        const categoryTools = tools.filter(tool => tool.category === category.id)
        if (categoryTools.length === 0) return null

        return (
          <div key={category.id}>
            <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{category.label}</p>
            <div className="flex flex-col gap-1">
              {categoryTools.map(tool => {
                const isSelected = tool.id === selectedToolId
                return (
                  <button
                    key={tool.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelect(tool.id)}
                    className={`rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                      isSelected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {tool.title}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </nav>
  )
}
