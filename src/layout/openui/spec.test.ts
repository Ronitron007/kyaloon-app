import { describe, expect, it } from 'vitest'
import { createLibrary, createParser, defineComponent, jsonToOpenUI } from '@openuidev/lang-core'
import type { z } from 'zod/v4'
import { ProjectedPageSchema } from '../schema'
import fixture from '../fixtures/magnesium-v1.json'
import { SPECS, pageToElement } from './spec'

const headless = (spec: { name: string; description: string; props: z.ZodObject }) => defineComponent({ ...spec, component: null })
const library = createLibrary({ root: 'Page', components: SPECS.map(headless) })
const page = ProjectedPageSchema.parse(fixture)

describe('OpenUI round trip of a projected page', () => {
  it('serializes the page to OpenUI Lang and parses back the same data', () => {
    const lang = jsonToOpenUI(pageToElement(page), library)
    const parsed = createParser(library.toJSONSchema(), 'Page').parse(lang)
    expect(parsed.meta.unresolved).toEqual([])
    const sections = parsed.root?.props.sections as { props: { items: { props: { data: unknown } }[] } }[]
    expect(sections[0].props.items[1].props.data).toEqual(page.criteria[0].components[1])
  })

  it('reports the size of the page as JSON and as OpenUI Lang', () => {
    const lang = jsonToOpenUI(pageToElement(page), library)
    const json = JSON.stringify(page)
    console.log(`json=${json.length} chars, lang=${lang.length} chars, ratio=${(lang.length / json.length).toFixed(2)}`)
    expect(lang.length).toBeGreaterThan(0)
  })
})
