import type { ViewProps } from 'react-native'
import type { LayerFrame, Rect } from './agent-ui-model'

export type Style = ViewProps['style']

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

export function layerProps(frame: LayerFrame, page: Rect, panelOpen: boolean): LayerProps {
  const { clip } = frame
  const reachable = frame.full && !panelOpen
  return {
    root: { pointerEvents: 'box-none', collapsable: false, accessibilityViewIsModal: frame.full, style: ROOT_STYLE },
    clip: {
      pointerEvents: frame.full ? 'auto' : 'none',
      collapsable: false,
      accessibilityElementsHidden: !reachable,
      importantForAccessibility: reachable ? 'auto' : 'no-hide-descendants',
      style: { position: 'absolute', left: clip.x, top: clip.y, width: clip.width, height: clip.height, opacity: frame.opacity, overflow: 'hidden' },
    },
    page: { style: rectStyle(page) },
  }
}

export function bannerSlotStyle(top: number): Style {
  return { position: 'absolute', left: 0, right: 0, top }
}
