import type { ProjectedComponent } from './contract/projected-page-schema'

export const RENDERABLE_KINDS = [
  'meter',
  'beadset',
  'notes',
  'split',
  'bands',
  'chain',
  'claimcheck',
  'gate',
  'repeat',
  'cost',
] as const satisfies readonly ProjectedComponent['kind'][]

export function canRender(kind: string): boolean {
  return RENDERABLE_KINDS.some((known) => known === kind)
}
