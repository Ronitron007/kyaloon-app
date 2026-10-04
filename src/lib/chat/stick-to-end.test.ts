import { describe, expect, it } from 'vitest'
import {
  afterContentGrowth,
  afterProgrammaticScroll,
  afterUserScroll,
  endIsVisible,
  showScrollToEndButton,
  type FollowState,
  type Viewport,
} from './stick-to-end'

const tall: Viewport = { offsetY: 1000, layoutHeight: 800, contentHeight: 1800 }
const above: Viewport = { offsetY: 200, layoutHeight: 800, contentHeight: 1800 }
const following: FollowState = { endWasVisible: true, userMoved: false }
const away: FollowState = { endWasVisible: false, userMoved: false }
const dragging: FollowState = { endWasVisible: true, userMoved: true }

describe('endIsVisible', () => {
  it('is true when the gap below the viewport is under 80', () => {
    expect(endIsVisible(tall)).toBe(true)
    expect(endIsVisible({ ...tall, offsetY: 921 })).toBe(true)
  })

  it('is false when the end is 80 or more points below the viewport', () => {
    expect(endIsVisible({ ...tall, offsetY: 920 })).toBe(false)
    expect(endIsVisible(above)).toBe(false)
  })

  it('is true when the content is shorter than the viewport', () => {
    expect(endIsVisible({ offsetY: 0, layoutHeight: 800, contentHeight: 400 })).toBe(true)
  })

  it('is true before the scroll view has a height', () => {
    expect(endIsVisible({ offsetY: 0, layoutHeight: 0, contentHeight: 0 })).toBe(true)
  })

  it('is true when the user has scrolled past the end', () => {
    expect(endIsVisible({ ...tall, offsetY: 1100 })).toBe(true)
  })
})

describe('afterContentGrowth', () => {
  it('scrolls to the end when the end was on screen', () => {
    const grown = { ...tall, contentHeight: 2000 }
    expect(afterContentGrowth(following, grown)).toEqual({
      endWasVisible: true,
      scrollToEnd: true,
    })
  })

  it('scrolls when a short growth leaves the end a few points off', () => {
    expect(afterContentGrowth(following, { ...tall, contentHeight: 1820 })).toEqual({
      endWasVisible: true,
      scrollToEnd: true,
    })
  })

  it('does not scroll when the end was already off screen', () => {
    const grown = { ...above, contentHeight: 2100 }
    expect(afterContentGrowth(away, grown)).toEqual({
      endWasVisible: false,
      scrollToEnd: false,
    })
  })

  it('does not scroll while the user is moving the list', () => {
    const grown = { ...above, contentHeight: 2100 }
    expect(afterContentGrowth(dragging, grown)).toEqual({
      endWasVisible: false,
      scrollToEnd: false,
    })
  })

  it('does not scroll when the end is flush with the bottom', () => {
    expect(afterContentGrowth(following, tall)).toEqual({
      endWasVisible: true,
      scrollToEnd: false,
    })
  })
})

describe('afterUserScroll', () => {
  it('leaves follow mode when the user moves the end off screen', () => {
    expect(afterUserScroll(false)).toEqual({ endWasVisible: false, scrollToEnd: false })
  })

  it('returns to follow mode when the user brings the end back on screen', () => {
    expect(afterUserScroll(true)).toEqual({ endWasVisible: true, scrollToEnd: false })
  })
})

describe('afterProgrammaticScroll', () => {
  it('does not scroll again when follow mode is on', () => {
    expect(afterProgrammaticScroll(following)).toEqual({
      endWasVisible: true,
      scrollToEnd: false,
    })
  })

  it('keeps follow mode off when the end is already off screen', () => {
    expect(afterProgrammaticScroll(away)).toEqual({
      endWasVisible: false,
      scrollToEnd: false,
    })
  })
})

describe('showScrollToEndButton', () => {
  it('shows the button only while an answer streams off screen', () => {
    expect(showScrollToEndButton(true, false)).toBe(true)
    expect(showScrollToEndButton(true, true)).toBe(false)
    expect(showScrollToEndButton(false, false)).toBe(false)
  })
})
