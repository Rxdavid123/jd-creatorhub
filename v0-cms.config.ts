import { defineCollection, defineConfig, defaultSchema } from 'v0-cms/config'

export default defineConfig({
  collections: {
    legal: defineCollection({
      label: 'Legal and trust pages',
      schema: defaultSchema,
    }),
  },
})
