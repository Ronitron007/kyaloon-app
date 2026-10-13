import { Text, View } from 'react-native'
import Svg, { G, Rect } from 'react-native-svg'
import type { Hatch } from '../../lib/render/geometry'
import { HatchDefs, patternFills } from './marks'
import { useMeasuredWidth, useRenderPalette, useSvgId } from './theme'

export type BarItem = {
  share: number
  color: string
  striped?: boolean
  hatch?: Hatch
  label?: string | null
  labelInk?: boolean
  labelClassName?: string
}

const GAP = 2
const BORDER = 2

export function StackBar({ items, height, accessibilityLabel }: { items: BarItem[]; height: number; accessibilityLabel: string }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  const [width, onLayout] = useMeasuredWidth()
  const drawn = items.filter((item) => item.share > 0)
  const inner = Math.max(0, width - BORDER * 2)
  const available = Math.max(0, inner - GAP * Math.max(0, drawn.length - 1))
  let x = 0
  const placed = drawn.map((item) => {
    const w = (item.share / 100) * available
    const at = { item, x, w }
    x += w + GAP
    return at
  })
  return (
    <View
      onLayout={onLayout}
      className="w-full overflow-hidden rounded-[12px] border-2 border-ink-warm bg-ink-warm"
      style={{ height }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {width > 0 ? (
        <>
          <Svg width={inner} height={height - BORDER * 2}>
            <HatchDefs id={id} palette={palette} />
            {placed.map(({ item, x: left, w }, i) => (
              <G key={i}>
                <Rect x={left} y={0} width={w} height="100%" fill={item.color} />
                {patternFills(id, item).map((fill) => (
                  <Rect key={fill} x={left} y={0} width={w} height="100%" fill={fill} />
                ))}
              </G>
            ))}
          </Svg>
          {placed.map(({ item, x: left, w }, i) =>
            item.label ? (
              <View key={i} className="absolute inset-y-0 justify-center" style={{ left, width: w }} importantForAccessibility="no-hide-descendants">
                <Text numberOfLines={1} className={`px-3 font-bold tabular-nums ${item.labelClassName ?? 'text-[13px]'} ${item.labelInk ? 'text-ink-warm' : 'text-paper'}`}>
                  {item.label}
                </Text>
              </View>
            ) : null,
          )}
        </>
      ) : null}
    </View>
  )
}

export function Swatch({ color, striped, hatch }: { color: string; striped?: boolean; hatch?: Hatch }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  return (
    <View className="h-[13px] w-[13px] shrink-0 overflow-hidden rounded-[3px] border border-ink-warm/35">
      <Svg width={13} height={13}>
        <HatchDefs id={id} palette={palette} />
        <Rect x={0} y={0} width={13} height={13} fill={color} />
        {patternFills(id, { striped, hatch }).map((fill) => (
          <Rect key={fill} x={0} y={0} width={13} height={13} fill={fill} />
        ))}
      </Svg>
    </View>
  )
}
