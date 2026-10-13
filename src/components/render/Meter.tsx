import { useEffect, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { meterReading, WHEEL_ROW_HEIGHT, type LevelBand, type MeterReading } from '../../lib/render/level'
import { Refusal } from './chrome'
import { useRenderPalette, useSvgId } from './theme'

type Band = LevelBand | 'none'

const PILL_SHADOW: Record<Band, string> = {
  green: 'shadow-[2px_2px_0_var(--color-score-green-ink)]',
  gold: 'shadow-[2px_2px_0_var(--color-score-gold-ink)]',
  orange: 'shadow-[2px_2px_0_var(--color-score-orange-ink)]',
  red: 'shadow-[2px_2px_0_var(--color-score-red-ink)]',
  none: 'shadow-[2px_2px_0_var(--color-muted-soft)] border-dashed',
}

const ROW_INK: Record<Band, string> = {
  green: 'text-score-green-ink',
  gold: 'text-score-gold-ink',
  orange: 'text-score-orange-ink',
  red: 'text-score-red-ink',
  none: 'text-muted',
}

function Pill({ band, children, label }: { band: Band; children: ReactNode; label?: { level: number; word: string } }) {
  return (
    <View
      className={`h-[26px] min-w-[96px] self-start rounded-full border-[1.5px] border-ink-warm bg-paper ${PILL_SHADOW[band]}`}
      accessible
      accessibilityLabel={label ? 'level' : undefined}
      accessibilityValue={label ? { min: 1, max: 10, now: label.level, text: label.word } : undefined}
    >
      {children}
    </View>
  )
}

function Row({ word, band, current }: { word: string; band: Band; current: boolean }) {
  return (
    <View className="h-[23px] items-center justify-center px-3">
      <Text numberOfLines={1} className={`text-[12.5px] font-bold tracking-[-0.06px] ${ROW_INK[band]} ${current ? 'opacity-100' : 'opacity-35'}`}>
        {word}
      </Text>
    </View>
  )
}

function Fade() {
  const palette = useRenderPalette()
  const id = useSvgId()
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={palette.paper} stopOpacity={1} />
          <Stop offset="0.22" stopColor={palette.paper} stopOpacity={0} />
          <Stop offset="0.78" stopColor={palette.paper} stopOpacity={0} />
          <Stop offset="1" stopColor={palette.paper} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  )
}

function Wheel({ reading }: { reading: Extract<MeterReading, { kind: 'assessed' }> }) {
  const reduced = useReducedMotion()
  const settled = -reading.settle * WHEEL_ROW_HEIGHT
  const offset = useSharedValue(reduced ? settled : WHEEL_ROW_HEIGHT)
  useEffect(() => {
    if (reduced) {
      offset.value = settled
      return
    }
    offset.value = WHEEL_ROW_HEIGHT
    offset.value = withTiming(settled, { duration: reading.rollMs, easing: Easing.bezier(0.3, 0.75, 0.3, 1) })
  }, [offset, reading.rollMs, reduced, settled])
  const drum = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }))
  return (
    <Pill band={reading.band} label={{ level: reading.level, word: reading.word }}>
      <View className="absolute inset-0 overflow-hidden rounded-full" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Animated.View style={drum}>
          {reading.rows.map((row, i) => (
            <Row key={i} word={row.word} band={row.band} current={i === reading.settle} />
          ))}
        </Animated.View>
        <Fade />
      </View>
    </Pill>
  )
}

export function Meter({ component }: { component: ComponentOf<'meter'> }) {
  const reading = meterReading(component)
  if (reading.kind === 'refused') return <Refusal text={reading.text} />
  if (reading.kind === 'not-assessed') {
    return (
      <Pill band="none">
        <Row word={reading.word} band="none" current />
      </Pill>
    )
  }
  return <Wheel reading={reading} />
}
