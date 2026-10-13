import { Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { withAlpha } from '../../lib/render/color'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { GATE_LIMIT_AT, GATE_VERDICT, gateReading, type GateKey } from '../../lib/render/geometry'
import { STATUS_VISUAL } from '../../lib/render/status'
import { HatchDefs } from './marks'
import { FactsLabel } from './chrome'
import { useMeasuredWidth, useRenderPalette, useSvgId } from './theme'
import { StatusTag, TagText } from './Value'

const OUTCOME_INK: Record<GateKey, string> = {
  ok: 'text-score-green-ink',
  warn: 'text-score-gold-ink',
  bad: 'text-score-red-ink',
  unknown: 'text-muted',
  withheld: 'text-score-red-ink',
  unchecked: 'text-muted',
}

const GAUGE = 10
const LINE = 20

function Gauge({ fill, over, label }: { fill: number; over: number; label: string }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  const [width, onLayout] = useMeasuredWidth()
  const top = (LINE - GAUGE) / 2
  return (
    <View onLayout={onLayout} className="mt-3 w-full" style={{ height: LINE }} accessible accessibilityRole="image" accessibilityLabel={label}>
      {width > 0 ? (
        <Svg width={width} height={LINE}>
          <HatchDefs id={id} palette={palette} />
          <Defs>
            <LinearGradient id={`${id}fill`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={palette.brand} />
              <Stop offset="1" stopColor={palette.brandLight} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={top} width={width} height={GAUGE} rx={GAUGE / 2} fill={withAlpha(palette.ink, 0.06)} />
          <Rect x={0} y={top} width={fill * width} height={GAUGE} rx={GAUGE / 2} fill={`url(#${id}fill)`} />
          {over > 0 ? (
            <>
              <Rect x={GATE_LIMIT_AT * width} y={top} width={over * width} height={GAUGE} fill={`url(#${id}helda)`} />
              <Rect x={GATE_LIMIT_AT * width} y={top} width={over * width} height={GAUGE} fill={`url(#${id}heldb)`} />
            </>
          ) : null}
          <Rect x={GATE_LIMIT_AT * width - 1} y={0} width={2} height={LINE} rx={1} fill={palette.ink} />
        </Svg>
      ) : null}
    </View>
  )
}

export function Gate({ component }: { component: ComponentOf<'gate'> }) {
  const reading = gateReading(component)
  const look = GATE_VERDICT[reading.key]
  const outcome = reading.outcome
  return (
    <View className="rounded-[12px] border-[1.5px] border-ink-warm bg-paper shadow-[4px_4px_0_var(--color-gold)]">
      <View className="px-4 pb-4 pt-4">
        <View className="flex-row flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <View className="min-w-0">
            <FactsLabel>the limit</FactsLabel>
            <Text className="mt-1 font-bulletin font-semibold tabular-nums text-[30px] leading-[32px] text-ink-warm">{reading.limit}</Text>
          </View>
          <StatusTag status={look.status} glyph={STATUS_VISUAL[look.status].glyph} className="mt-1 shrink-0" accessibilityLabel={look.word}>
            <TagText>{look.word}</TagText>
          </StatusTag>
        </View>
        <Text className="mt-3.5 text-[14px] leading-[19px] font-semibold text-ink-warm">{component.rule}</Text>
      </View>
      <View className="mx-4 border-t border-dotted border-ink-warm/30" />
      <View className="px-4 pb-4 pt-3.5">
        <FactsLabel>this product</FactsLabel>
        {outcome === null ? (
          <Text className="mt-1.5 text-[13.5px] leading-[19px] text-ink-warm/80">{component.refusal ?? 'we did not check this rule against this product'}</Text>
        ) : (
          <>
            <Text className={`mt-1.5 text-[15px] leading-[20px] font-bold ${outcome.num === null ? '' : 'tabular-nums'} ${OUTCOME_INK[reading.key]}`}>{outcome.display}</Text>
            {reading.fill !== null ? <Gauge fill={reading.fill} over={reading.over} label={outcome.display} /> : null}
          </>
        )}
        <Text className="mt-3 text-[11px] leading-[15px] text-ink-warm/60">{component.source}</Text>
      </View>
    </View>
  )
}
