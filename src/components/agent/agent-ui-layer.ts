import type { ViewProps } from 'react-native'
import type { LayerFrame, LayerInput, Rect } from './agent-ui-model'

export const WATCH_GUTTER = 20

type Style = ViewProps['style']

export interface LayerProps {
  readonly root: {
    readonly pointerEvents: 'box-none'
    readonly collapsable: false
    readonly accessibilityViewIsModal: boolean
    readonly style: Style
  }
  readonly clip: {
    readonly pointerEvents: 'auto' | 'none'
    readonly collapsable: false
    readonly accessibilityElementsHidden: boolean
    readonly importantForAccessibility: 'auto' | 'no-hide-descendants'
    readonly style: Style
  }
  readonly page: { readonly style: Style }
}

const ROOT_STYLE: Style = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }

export function rectStyle(rect: Rect): Style {
  return { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }
}

export function layerProps(frame: LayerFrame): LayerProps {
  const { clip } = frame
  return {
    root: { pointerEvents: 'box-none', collapsable: false, accessibilityViewIsModal: frame.banner, style: ROOT_STYLE },
    clip: {
      pointerEvents: frame.touches ? 'auto' : 'none',
      collapsable: false,
      accessibilityElementsHidden: !frame.accessible,
      importantForAccessibility: frame.accessible ? 'auto' : 'no-hide-descendants',
      style: { position: 'absolute', left: clip.x, top: clip.y, width: clip.width, height: clip.height, opacity: frame.opacity, overflow: 'hidden' },
    },
    page: { style: rectStyle(frame.view) },
  }
}

export function watchPadOf(layer: LayerInput, frame: LayerFrame): Rect | null {
  if (layer.presentation.kind !== 'watch') return null
  return { x: frame.clip.x + WATCH_GUTTER, y: frame.clip.y, width: frame.clip.width - WATCH_GUTTER, height: frame.clip.height }
}

export function bannerSlotStyle(top: number): Style {
  return { position: 'absolute', left: 0, right: 0, top }
}
