import type { AgentUiState } from './agent-ui-state'
import { presentationOf, type Presentation } from './agent-ui-select'

export interface LayerInput {
  readonly presentation: Presentation
  readonly resuming: boolean
}

export function layerOf(state: AgentUiState): LayerInput {
  return { presentation: presentationOf(state), resuming: state.modeCall?.call === 'resume' }
}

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
  readonly touches: boolean
  readonly accessible: boolean
  readonly clip: Rect
  readonly view: Rect
  readonly banner: boolean
}

export function frameOf(
  layer: LayerInput,
  screen: { readonly width: number; readonly height: number },
  insets: { readonly top: number; readonly bottom: number },
  bannerHeight: number,
  hidden: HiddenPlacement = HIDDEN_PLACEMENT,
): LayerFrame {
  const width = screen.width
  const below = screen.height - insets.top
  const touches = !layer.resuming
  const page: Rect = { x: 0, y: 0, width, height: below }
  switch (layer.presentation.kind) {
    case 'hidden':
      return hidden === 'transparent'
        ? { opacity: 0, touches: false, accessible: false, clip: { x: 0, y: insets.top, width, height: below }, view: page, banner: false }
        : { opacity: 1, touches: false, accessible: false, clip: { x: width, y: insets.top, width, height: below }, view: page, banner: false }
    case 'watch':
      return { opacity: 1, touches: false, accessible: false, clip: { x: 0, y: insets.top, width, height: watchHeight(screen, insets) }, view: page, banner: false }
    case 'take_over':
    case 'paying':
      return {
        opacity: 1,
        touches,
        accessible: true,
        clip: { x: 0, y: 0, width, height: screen.height },
        view: { x: 0, y: insets.top + bannerHeight, width, height: screen.height - insets.top - bannerHeight - insets.bottom },
        banner: true,
      }
  }
}

export function watchHeight(screen: { readonly height: number }, insets: { readonly top: number }): number {
  return Math.round((screen.height - insets.top) * WATCH_FRACTION)
}
