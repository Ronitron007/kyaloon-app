import { describe, expect, it } from 'vitest'
import { ProjectedPageSchema } from './schema'
import page from './fixtures/magnesium-v1.json'

describe('ProjectedPageSchema', () => {
  it('parses the magnesium-v1 fixture from the RealDose web mocks', () => {
    const result = ProjectedPageSchema.safeParse(page)
    expect(result.success ? 'ok' : result.error.issues.map(i => i.message).join('; ')).toBe('ok')
  })
})
