import { z } from 'zod'
import type { ComponentOf, ProjectedComponent, ProjectedPage, UniversalId } from './contract/projected-page-schema'
import { isKind, parseProjectedPage } from './parse'
import legacyJson from './fixtures/legacy.json'
import magnesiumJson from './fixtures/magnesium.json'
import pureJson from './fixtures/pure.json'
import wheyJson from './fixtures/whey.json'

const MetaSchema = z.object({
  source_eval: z.string(),
  product_name: z.string(),
  brand: z.string().nullable(),
  category: z.string().nullable(),
})

export type EvalFixture = { meta: z.infer<typeof MetaSchema>; page: ProjectedPage }

function loadFixture(raw: { meta: unknown; page: unknown }): EvalFixture {
  return { meta: MetaSchema.parse(raw.meta), page: parseProjectedPage(raw.page) }
}

export const FIXTURES = {
  magnesium: loadFixture(magnesiumJson),
  whey: loadFixture(wheyJson),
  legacy: loadFixture(legacyJson),
  pure: loadFixture(pureJson),
}

export type FixtureName = keyof typeof FIXTURES

type Kind = ProjectedComponent['kind']
type Hit<K extends Kind> = { universal: UniversalId; component: ComponentOf<K> }

export function componentsOfKind<K extends Kind>(page: ProjectedPage, kind: K): Hit<K>[] {
  const out: Hit<K>[] = []
  for (const criterion of page.criteria) {
    for (const component of criterion.components) {
      if (isKind(kind, component)) out.push({ universal: criterion.universal, component })
      if (component.kind !== 'repeat') continue
      for (const member of component.members) {
        if (isKind(kind, member.child)) out.push({ universal: criterion.universal, component: member.child })
      }
    }
  }
  return out
}

export function componentAt<K extends Kind>(page: ProjectedPage, universal: UniversalId, kind: K, index = 0): ComponentOf<K> {
  const hit = componentsOfKind(page, kind).filter((h) => h.universal === universal)[index]
  if (!hit) throw new Error(`fixture has no ${kind} #${index} under ${universal}`)
  return hit.component
}
