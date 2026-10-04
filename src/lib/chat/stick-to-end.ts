/** Gap under the viewport that still counts as the end (the old pin used 80). */
export const END_GAP = 80

export type Viewport = {
  offsetY: number
  layoutHeight: number
  contentHeight: number
}

export type FollowState = {
  /** The end was on screen before this event. */
  endWasVisible: boolean
  /** A drag or a fling from the user is in progress. */
  userMoved: boolean
}

export type FollowResult = {
  endWasVisible: boolean
  scrollToEnd: boolean
}

/** Points of content below the viewport. An unmeasured list counts as flush. */
export function hiddenBelow(view: Viewport): number {
  if (view.layoutHeight <= 0) return 0
  return view.contentHeight - view.layoutHeight - view.offsetY
}

/** True when the newest line is still on screen. The gap is the leave-follow threshold. */
export function endIsVisible(view: Viewport, gap = END_GAP): boolean {
  return hiddenBelow(view) < gap
}

/** A finger sets follow mode. It never asks for a programmatic scroll. */
export function afterUserScroll(endIsVisibleNow: boolean): FollowResult {
  return { endWasVisible: endIsVisibleNow, scrollToEnd: false }
}

/**
 * Content grew.
 * Scroll to the end only when follow mode is on and the user did not move the list.
 * A follow scroll runs when the newest line is not flush with the bottom.
 */
export function afterContentGrowth(state: FollowState, view: Viewport): FollowResult {
  if (state.userMoved) return afterUserScroll(endIsVisible(view))
  if (!state.endWasVisible) return { endWasVisible: false, scrollToEnd: false }
  return { endWasVisible: true, scrollToEnd: hiddenBelow(view) > 1 }
}

/** A scroll event from scrollToEnd, layout, or the keyboard. It does not scroll again, and it keeps follow mode. */
export function afterProgrammaticScroll(state: FollowState): FollowResult {
  return { endWasVisible: state.endWasVisible, scrollToEnd: false }
}

/** The down button shows only while an answer streams off screen. */
export function showScrollToEndButton(isStreaming: boolean, endWasVisible: boolean): boolean {
  return isStreaming && !endWasVisible
}
