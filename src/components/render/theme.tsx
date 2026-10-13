import { createContext, useCallback, useContext, useId, useMemo, useState, type ReactNode } from 'react'
import { useWindowDimensions, View, type LayoutChangeEvent } from 'react-native'
import { useCSSVariable } from 'uniwind'
import { mixColor } from '../../lib/render/color'
import type { FillToken, OverFill } from '../../lib/render/geometry'
import { layoutFor, narrowLayout, type RenderLayout } from '../../lib/render/layout'
import type { StatusTone } from '../../lib/render/status'

const TOKENS = [
  '--color-brand',
  '--color-brand-light',
  '--color-brand-lighter',
  '--color-gold',
  '--color-gold-bright',
  '--color-ink-warm',
  '--color-muted-soft',
  '--color-track',
  '--color-surface-warm',
  '--color-paper',
  '--color-score-green',
  '--color-score-gold',
  '--color-score-orange',
  '--color-score-red',
  '--color-score-green-ink',
  '--color-score-gold-ink',
  '--color-score-red-ink',
  '--color-muted',
  '--color-foreground',
] as const

export type RenderPalette = {
  brand: string
  brandLight: string
  brandLighter: string
  gold: string
  goldBright: string
  ink: string
  inkSoft: string
  mutedSoft: string
  track: string
  surfaceWarm: string
  paper: string
  scoreGreen: string
  scoreGold: string
  scoreOrange: string
  scoreRed: string
  greenInk: string
  goldInk: string
  redInk: string
  muted: string
  foreground: string
}

function resolved(values: Array<string | number | undefined>): string[] {
  return values.map((value, i) => {
    if (typeof value !== 'string' || value === '') throw new Error(`render palette: ${TOKENS[i]} is not defined in global.css`)
    return value
  })
}

export function useRenderPalette(): RenderPalette {
  const values = useCSSVariable([...TOKENS])
  const key = values.join('|')
  return useMemo(() => {
    const [
      brand, brandLight, brandLighter, gold, goldBright, ink, mutedSoft, track, surfaceWarm, paper,
      scoreGreen, scoreGold, scoreOrange, scoreRed, greenInk, goldInk, redInk, muted, foreground,
    ] = resolved(key.split('|'))
    return {
      brand, brandLight, brandLighter, gold, goldBright, ink, inkSoft: mixColor(ink, paper, 0.72), mutedSoft, track, surfaceWarm, paper,
      scoreGreen, scoreGold, scoreOrange, scoreRed, greenInk, goldInk, redInk, muted, foreground,
    }
  }, [key])
}

export function fillColor(palette: RenderPalette, token: FillToken): string {
  switch (token) {
    case 'brand': return palette.brand
    case 'brand-light': return palette.brandLight
    case 'score-green': return palette.scoreGreen
    case 'gold': return palette.gold
    case 'score-orange': return palette.scoreOrange
    case 'ink-soft': return palette.inkSoft
    case 'brand-lighter': return palette.brandLighter
  }
}

export function overColor(palette: RenderPalette, fill: OverFill): string {
  switch (fill) {
    case 'score-gold': return palette.scoreGold
    case 'score-orange': return palette.scoreOrange
    case 'score-red': return palette.scoreRed
  }
}

export function toneColor(palette: RenderPalette, tone: StatusTone): string {
  switch (tone) {
    case 'good': return palette.greenInk
    case 'warn': return palette.goldInk
    case 'bad': return palette.redInk
    case 'gap': return palette.mutedSoft
    case 'held': return palette.redInk
    case 'none': return palette.foreground
  }
}

export const TONE_INK: Record<StatusTone, string> = {
  good: 'text-score-green-ink',
  warn: 'text-score-gold-ink',
  bad: 'text-score-red-ink',
  gap: 'text-muted-soft',
  held: 'text-score-red-ink',
  none: 'text-foreground',
}

const LayoutContext = createContext<RenderLayout | null>(null)

export function useRenderLayout(): RenderLayout {
  const frame = useContext(LayoutContext)
  const window = useWindowDimensions()
  return frame ?? layoutFor(window.width - 64)
}

export function RenderFrame({ children, className }: { children: ReactNode; className?: string }) {
  const [width, onLayout] = useMeasuredWidth()
  const layout = useMemo(() => (width > 0 ? layoutFor(width) : null), [width])
  return (
    <View className={className} onLayout={onLayout}>
      <LayoutContext.Provider value={layout}>{children}</LayoutContext.Provider>
    </View>
  )
}

export function NarrowFrame({ children }: { children: ReactNode }) {
  const parent = useRenderLayout()
  const layout = useMemo(() => narrowLayout(parent.width), [parent.width])
  return <LayoutContext.Provider value={layout}>{children}</LayoutContext.Provider>
}

export function useMeasuredWidth(): [number, (event: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(0)
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width)
    setWidth((current) => (current === next ? current : next))
  }, [])
  return [width, onLayout]
}

export function useSvgId(): string {
  return useId().replace(/[^a-zA-Z0-9]/g, '')
}
