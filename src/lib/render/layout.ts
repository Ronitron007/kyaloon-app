export type RenderLayout = { width: number; roomy: boolean; wide: boolean }

const ROOMY_WIDTH = 400
const WIDE_WIDTH = 560

export function layoutFor(width: number): RenderLayout {
  return { width, roomy: width >= ROOMY_WIDTH, wide: width >= WIDE_WIDTH }
}

export function narrowLayout(width: number): RenderLayout {
  return { width, roomy: false, wide: false }
}
