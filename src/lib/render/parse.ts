import {
  ProjectedComponentSchema,
  ProjectedPageSchema,
  type ComponentOf,
  type ProjectedComponent,
  type ProjectedPage,
} from './contract/projected-page-schema'

export function parseProjectedPage(raw: unknown): ProjectedPage {
  const result = ProjectedPageSchema.safeParse(raw)
  if (!result.success) {
    const first = result.error.issues[0]
    throw new Error(`projected page does not fit the contract: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim())
  }
  return result.data
}

export function parseProjectedComponent(raw: unknown): ProjectedComponent {
  const result = ProjectedComponentSchema.safeParse(raw)
  if (!result.success) {
    const first = result.error.issues[0]
    throw new Error(`projected component does not fit the contract: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim())
  }
  return result.data
}

export function isKind<K extends ProjectedComponent['kind']>(kind: K, component: { kind: string }): component is ComponentOf<K> {
  return component.kind === kind
}
