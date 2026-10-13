import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { twMerge } from 'tailwind-merge'
import { mixColor } from '../../lib/render/color'
import type { Status, Value as ValueShape } from '../../lib/render/contract/projected-page-schema'
import { spokenValue, statusVisual, valueStatus, type StatusGlyph, type ValueStatus } from '../../lib/render/status'
import { Glyph, Hatch } from './marks'
import { TONE_INK, toneColor, useRenderPalette, type RenderPalette } from './theme'

const TAG_SHADOW: Record<ValueStatus, string> = {
  ok: 'shadow-[2px_2px_0_var(--color-brand)]',
  warn: 'shadow-[2px_2px_0_var(--color-score-gold)]',
  bad: 'shadow-[2px_2px_0_var(--color-score-red-ink)]',
  unknown: 'shadow-[2px_2px_0_var(--color-muted-soft)]',
  withheld: 'shadow-[2px_2px_0_var(--color-score-red-ink)]',
  uncolored: 'shadow-[2px_2px_0_rgba(26,22,18,0.35)]',
}

const TAG_WORD: Record<ValueStatus, string> = {
  ok: 'text-brand',
  warn: 'text-score-gold-ink',
  bad: 'text-score-red-ink',
  unknown: 'text-muted',
  withheld: 'text-score-red-ink',
  uncolored: 'text-ink-warm',
}

type Disc = { fill: string; ink: string }

function tagDisc(p: RenderPalette, status: ValueStatus): Disc | null {
  switch (status) {
    case 'ok': return { fill: mixColor(p.brandLighter, p.scoreGreen, 0.6), ink: p.brand }
    case 'warn': return { fill: mixColor(p.goldBright, p.scoreOrange, 0.6), ink: p.ink }
    case 'bad': return { fill: mixColor(p.redInk, p.paper, 0.3), ink: p.redInk }
    case 'unknown': return { fill: p.paper, ink: p.muted }
    case 'withheld': return { fill: p.paper, ink: p.redInk }
    case 'uncolored': return null
  }
}

function badgeDisc(p: RenderPalette, status: Status): Disc {
  switch (status) {
    case 'ok': return { fill: mixColor(p.brandLighter, p.scoreGreen, 0.6), ink: p.brand }
    case 'warn': return { fill: mixColor(p.goldBright, p.scoreOrange, 0.6), ink: p.ink }
    case 'bad': return { fill: mixColor(p.scoreRed, p.paper, 0.24), ink: p.redInk }
    case 'unknown': return { fill: p.paper, ink: p.muted }
    case 'withheld': return { fill: p.paper, ink: p.redInk }
  }
}

const hatchOf = (status: ValueStatus) => (status === 'unknown' ? 'gap' : status === 'withheld' ? 'held' : null)

export function StatusBadge({ status, dense = false }: { status: Status; dense?: boolean }) {
  const palette = useRenderPalette()
  const visual = statusVisual(status)
  const disc = badgeDisc(palette, status)
  return (
    <View
      className={`shrink-0 items-center justify-center overflow-hidden rounded-full border-[1.5px] border-ink-warm ${dense ? 'h-[22px] w-[22px]' : 'h-7 w-7'}`}
      style={{ backgroundColor: disc.fill }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={visual.word || status}
    >
      {status === 'withheld' ? <Hatch kind="held" /> : null}
      <Glyph glyph={visual.glyph} color={disc.ink} size={dense ? 12 : 14} />
    </View>
  )
}

export function StatusTag({
  status,
  glyph,
  children,
  className = '',
  accessibilityLabel,
}: {
  status: ValueStatus
  glyph: StatusGlyph
  children: ReactNode
  className?: string
  accessibilityLabel?: string
}) {
  const palette = useRenderPalette()
  const disc = tagDisc(palette, status)
  const hatch = hatchOf(status)
  return (
    <View
      className={`max-w-full flex-row items-center self-start gap-2 rounded-full border-[1.5px] border-ink-warm bg-paper py-1 pr-[11px] ${glyph && disc ? 'pl-[5px]' : 'pl-[11px]'} ${TAG_SHADOW[status]} ${className}`}
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
    >
      {hatch ? (
        <View className="absolute inset-0 overflow-hidden rounded-full">
          <Hatch kind={hatch} />
        </View>
      ) : null}
      {glyph && disc ? (
        <View className="h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink-warm" style={{ backgroundColor: disc.fill }}>
          <Glyph glyph={glyph} color={disc.ink} size={10} strokeWidth={3} />
        </View>
      ) : null}
      {children}
    </View>
  )
}

function TagWord({ status, children }: { status: ValueStatus; children: ReactNode }) {
  return <Text className={`text-[12.5px] leading-[16px] font-semibold ${TAG_WORD[status]}`}>{children}</Text>
}

export function TagText({ children }: { children: ReactNode }) {
  return <Text className="shrink text-[12.5px] leading-[16px] font-semibold text-ink-warm">{children}</Text>
}

export type ValueVariant = 'row' | 'inline' | 'chip'

export function Value({
  value,
  uncolored = false,
  variant = 'row',
  quietWord = false,
  className = '',
}: {
  value: ValueShape
  uncolored?: boolean
  variant?: ValueVariant
  quietWord?: boolean
  className?: string
}) {
  const palette = useRenderPalette()
  const visual = statusVisual(value.status, uncolored)
  const status = valueStatus(value.status, uncolored)
  const voice = value.num === null ? 'font-semibold' : 'font-semibold tabular-nums'
  const spoken = spokenValue(value.display, visual)
  const showWord = visual.wordVisible && !quietWord && visual.word !== ''

  if (variant === 'chip') {
    return (
      <StatusTag status={status} glyph={visual.glyph} className={className} accessibilityLabel={spoken}>
        <Text className={`shrink text-[12.5px] leading-[16px] text-ink-warm ${voice}`}>{value.display}</Text>
        {showWord ? (
          <TagWord status={status}>
            <Text className="text-ink-warm/35">{'· '}</Text>
            {visual.word}
          </TagWord>
        ) : null}
      </StatusTag>
    )
  }

  if (variant === 'inline') {
    return (
      <Text className={twMerge(`${voice} ${uncolored ? 'text-foreground' : TONE_INK[visual.tone]}`, className)} accessibilityLabel={spoken}>
        {visual.glyph ? (
          <View className="mr-1">
            <Glyph glyph={visual.glyph} color={toneColor(palette, visual.tone)} />
          </View>
        ) : null}
        {value.display}
        {showWord ? <Text className="font-normal opacity-80">{` ${visual.word}`}</Text> : null}
      </Text>
    )
  }

  return (
    <Text className={twMerge(`text-[13.5px] leading-[19px] text-foreground ${voice}`, className)} accessibilityLabel={spoken}>
      {value.display}
    </Text>
  )
}
