import type { Presentation } from './agent-ui-select'

export const WATCH_FRACTION = 0.55

export type HiddenPlacement = 'transparent' | 'offscreen'

export const HIDDEN_PLACEMENT: HiddenPlacement = 'transparent'

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface LayerFrame {
  readonly opacity: 0 | 1
  readonly full: boolean
  readonly clip: Rect
  readonly view: Rect
}

export function frameOf(
  presentation: Presentation,
  screen: { readonly width: number; readonly height: number },
  insets: { readonly top: number; readonly bottom: number },
  bannerHeight: number,
  hidden: HiddenPlacement = HIDDEN_PLACEMENT,
): LayerFrame {
  const width = screen.width
  const below = screen.height - insets.top
  const page: Rect = { x: 0, y: 0, width, height: below }
  switch (presentation.kind) {
    case 'hidden':
      return hidden === 'transparent'
        ? { opacity: 0, full: false, clip: { x: 0, y: insets.top, width, height: below }, view: page }
        : { opacity: 1, full: false, clip: { x: width, y: insets.top, width, height: below }, view: page }
    case 'watch':
      return { opacity: 1, full: false, clip: { x: 0, y: insets.top, width, height: watchHeight(screen, insets) }, view: page }
    case 'take_over':
    case 'paying':
      return {
        opacity: 1,
        full: true,
        clip: { x: 0, y: 0, width, height: screen.height },
        view: { x: 0, y: insets.top + bannerHeight, width, height: screen.height - insets.top - bannerHeight - insets.bottom },
      }
  }
}

export function watchHeight(screen: { readonly height: number }, insets: { readonly top: number }): number {
  return Math.round((screen.height - insets.top) * WATCH_FRACTION)
}
