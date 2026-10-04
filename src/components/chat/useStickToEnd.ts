import { useEffect, useRef, useState, type RefObject } from 'react'
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import type { KeyboardChatScrollViewRef } from 'react-native-keyboard-controller'
import {
  afterContentGrowth,
  afterProgrammaticScroll,
  afterUserScroll,
  endIsVisible,
  showScrollToEndButton,
  type FollowState,
  type Viewport,
} from '../../lib/chat/stick-to-end'

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>

function viewportOf(event: ScrollEvent): Viewport {
  const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent
  return {
    offsetY: contentOffset.y,
    layoutHeight: layoutMeasurement.height,
    contentHeight: contentSize.height,
  }
}

/**
 * Keeps the transcript on the newest line while that line stays on screen.
 * Spec: docs/superpowers/specs/2026-10-04-chat-stick-to-end-design.md
 */
export function useStickToEnd(
  scroller: RefObject<KeyboardChatScrollViewRef | null>,
  isStreaming: boolean,
  chatId: string | null,
) {
  const follow = useRef<FollowState>({ endWasVisible: true, userMoved: false })
  const viewRef = useRef<Viewport>({ offsetY: 0, layoutHeight: 0, contentHeight: 0 })
  const [endWasVisible, setEndWasVisible] = useState(true)
  const frame = useRef<number | null>(null)

  const publish = (visible: boolean) => {
    follow.current = { ...follow.current, endWasVisible: visible }
    setEndWasVisible(prev => (prev === visible ? prev : visible))
  }

  const scrollToEnd = () => {
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      scroller.current?.scrollToEnd({ animated: false })
    })
  }

  const apply = (result: { endWasVisible: boolean; scrollToEnd: boolean }) => {
    publish(result.endWasVisible)
    if (result.scrollToEnd) scrollToEnd()
  }

  useEffect(() => {
    follow.current = { endWasVisible: true, userMoved: false }
    setEndWasVisible(true)
    const id = requestAnimationFrame(() => {
      scroller.current?.scrollToEnd({ animated: false })
    })
    return () => cancelAnimationFrame(id)
  }, [chatId, scroller])

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
  }, [])

  const finishGesture = (event: ScrollEvent) => {
    const view = viewportOf(event)
    viewRef.current = view
    follow.current = { ...follow.current, userMoved: false }
    apply(afterUserScroll(endIsVisible(view)))
  }

  return {
    showJumpButton: showScrollToEndButton(isStreaming, endWasVisible),
    jumpToEnd: () => {
      follow.current = { endWasVisible: true, userMoved: false }
      setEndWasVisible(true)
      scroller.current?.scrollToEnd({ animated: false })
    },
    onLayout: (event: LayoutChangeEvent) => {
      viewRef.current = { ...viewRef.current, layoutHeight: event.nativeEvent.layout.height }
    },
    onScrollBeginDrag: () => {
      follow.current = { ...follow.current, userMoved: true }
    },
    onScroll: (event: ScrollEvent) => {
      const view = viewportOf(event)
      viewRef.current = view
      if (!follow.current.userMoved) {
        apply(afterProgrammaticScroll(follow.current))
        return
      }
      apply(afterUserScroll(endIsVisible(view)))
    },
    onScrollEndDrag: (event: ScrollEvent) => {
      if (!follow.current.userMoved) return
      const velocity = event.nativeEvent.velocity?.y ?? 0
      if (velocity !== 0) return
      finishGesture(event)
    },
    onMomentumScrollEnd: (event: ScrollEvent) => {
      if (!follow.current.userMoved) return
      finishGesture(event)
    },
    onContentSizeChange: (_width: number, height: number) => {
      const view = { ...viewRef.current, contentHeight: height }
      viewRef.current = view
      apply(afterContentGrowth(follow.current, view))
    },
  }
}
