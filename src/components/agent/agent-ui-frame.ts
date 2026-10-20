import type { Presentation } from './agent-ui-select'

export type HiddenPlacement = 'transparent' | 'offscreen'

const HIDDEN_PLACEMENT: HiddenPlacement = 'transparent'

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Size {
  readonly width: number
  readonly height: number
}

export interface Insets {
  readonly top: number
  readonly bottom: number
}

export interface LayerFrame {
  readonly opacity: 0 | 1
  readonly full: boolean
  readonly clip: Rect
}

export function frameOf(presentation: Presentation, screen: Size, hidden: HiddenPlacement = HIDDEN_PLACEMENT): LayerFrame {
  const window: Rect = { x: 0, y: 0, width: screen.width, height: screen.height }
  switch (presentation.kind) {
    case 'hidden':
      return hidden === 'transparent' ? { opacity: 0, full: false, clip: window } : { opacity: 1, full: false, clip: { ...window, x: screen.width } }
    case 'watch':
      return { opacity: 1, full: false, clip: window }
    case 'take_over':
    case 'paying':
      return { opacity: 1, full: true, clip: window }
  }
}

export function pageRectOf(screen: Size, insets: Insets): Rect {
  return { x: 0, y: insets.top, width: screen.width, height: screen.height - insets.top - insets.bottom }
}
