export const END_GAP = 80

export type Viewport = {
  offsetY: number
  layoutHeight: number
  contentHeight: number
}

export type FollowState = {
  endWasVisible: boolean
  userMoved: boolean
}

export type FollowResult = {
  endWasVisible: boolean
  scrollToEnd: boolean
}

export function hiddenBelow(view: Viewport): number {
  if (view.layoutHeight <= 0) return 0
  return view.contentHeight - view.layoutHeight - view.offsetY
}

export function endIsVisible(view: Viewport, gap = END_GAP): boolean {
  return hiddenBelow(view) < gap
}

export function afterUserScroll(endIsVisibleNow: boolean): FollowResult {
  return { endWasVisible: endIsVisibleNow, scrollToEnd: false }
}

export function afterContentGrowth(state: FollowState, view: Viewport): FollowResult {
  if (state.userMoved) return afterUserScroll(endIsVisible(view))
  if (!state.endWasVisible) return { endWasVisible: false, scrollToEnd: false }
  return { endWasVisible: true, scrollToEnd: hiddenBelow(view) > 1 }
}

export function afterProgrammaticScroll(state: FollowState): FollowResult {
  return { endWasVisible: state.endWasVisible, scrollToEnd: false }
}

export function showScrollToEndButton(isStreaming: boolean, endWasVisible: boolean): boolean {
  return isStreaming && !endWasVisible
}
