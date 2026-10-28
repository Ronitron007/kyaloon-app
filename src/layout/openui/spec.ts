import { z } from 'zod/v4'
import type { ElementNode } from '@openuidev/lang-core'
import type { ProjectedComponent, ProjectedPage } from '../schema'
import { UNIVERSALS } from '../schema'

const data = () => z.object({ data: z.record(z.string(), z.unknown()) })

export const KIND_TO_NAME: Record<ProjectedComponent['kind'], string> = {
  meter: 'Meter',
  beadset: 'Beadset',
  notes: 'Notes',
  split: 'Split',
  bands: 'Bands',
  chain: 'Chain',
  claimcheck: 'Claimcheck',
  gate: 'Gate',
  repeat: 'Repeat',
  cost: 'Cost',
}

export const BASE_SPECS = {
  Page: { name: 'Page', description: 'A product page: a one-line verdict, the cost, and its sections.', props: z.object({ oneLiner: z.string(), cost: z.unknown().nullable(), sections: z.array(z.unknown()) }) },
  Section: { name: 'Section', description: 'One criterion of the page with its components.', props: z.object({ universal: z.enum(UNIVERSALS), items: z.array(z.unknown()) }) },
  Card: { name: 'Card', description: 'A chat card with a title and children.', props: z.object({ title: z.string(), items: z.array(z.unknown()) }) },
  Line: { name: 'Line', description: 'One line of plain text.', props: z.object({ text: z.string() }) },
  Fact: { name: 'Fact', description: 'One evaluated fact of a product, drawn from its page. Pick it by product id, criterion and component id.', props: z.object({ productId: z.string(), universal: z.enum(UNIVERSALS), componentId: z.string() }) },
}

export const KIND_SPECS = Object.values(KIND_TO_NAME).map(name => ({ name, description: `The ${name} layout component, filled by code from the eval.`, props: data() }))

export const SPECS: { name: string; description: string; props: z.ZodObject }[] = [...Object.values(BASE_SPECS), ...KIND_SPECS]

function el(typeName: string, props: Record<string, unknown>): ElementNode {
  return { type: 'element', typeName, props, partial: false } as ElementNode
}

export function componentToElement(component: ProjectedComponent): ElementNode {
  return el(KIND_TO_NAME[component.kind], { data: component })
}

export function pageToElement(page: ProjectedPage): ElementNode {
  const sections = page.criteria.map(c => el('Section', { universal: c.universal, items: c.components.map(componentToElement) }))
  return el('Page', { oneLiner: page.score_one_liner, cost: page.cost ? componentToElement(page.cost) : null, sections })
}
