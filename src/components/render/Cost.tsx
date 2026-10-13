import { Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { COST_EMPTY, costHasNumbers } from '../../lib/render/bricks'
import { withAlpha } from '../../lib/render/color'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { supplyScale } from '../../lib/render/geometry'
import { BrickHeader, EmptyLine, Footnote, Refusal } from './chrome'
import { DashedLine } from './marks'
import { useMeasuredWidth, useRenderPalette, useSvgId } from './theme'

type Way = NonNullable<ComponentOf<'cost'>['as_directed']>

const BAR = 8

function SupplyBar({ scale }: { scale: number }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  const [width, onLayout] = useMeasuredWidth()
  return (
    <View onLayout={onLayout} className="flex-1" style={{ height: BAR }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {width > 0 ? (
        <Svg width={width} height={BAR}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={palette.brand} />
              <Stop offset="1" stopColor={palette.brandLight} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={width} height={BAR} rx={BAR / 2} fill={withAlpha(palette.ink, 0.06)} />
          <Rect x={0} y={0} width={scale * width} height={BAR} rx={BAR / 2} fill={`url(#${id})`} />
        </Svg>
      ) : null}
    </View>
  )
}

function SupplyRow({ label, way, scale }: { label: string; way: Way; scale: number | null }) {
  return (
    <View>
      <Text className="text-[12.5px] leading-[17px] text-foreground">
        {label}
        <Text className="text-muted-soft">{` · ${way.per_day.display}`}</Text>
      </Text>
      <View className="mt-1.5 flex-row items-center gap-3">
        {scale !== null ? <SupplyBar scale={scale} /> : null}
        <Text className={`shrink-0 text-[14px] font-bold text-foreground ${way.days.num === null ? '' : 'tabular-nums'}`}>{way.days.display}</Text>
      </View>
    </View>
  )
}

function Notch({ side }: { side: 'left' | 'right' }) {
  const palette = useRenderPalette()
  const d = side === 'left' ? 'M 0.75 0.75 A 6.25 6.25 0 0 1 0.75 13.25' : 'M 7.25 0.75 A 6.25 6.25 0 0 0 7.25 13.25'
  return (
    <View className={`absolute -top-[6.25px] ${side === 'left' ? '-left-[10.75px]' : '-right-[10.75px]'}`}>
      <Svg width={8} height={14}>
        <Path d={d} fill={palette.paper} stroke={palette.ink} strokeWidth={1.5} />
      </Svg>
    </View>
  )
}

function Eyebrow({ children }: { children: string }) {
  return <Text className="text-[9.5px] font-bold uppercase tracking-[0.95px] text-muted-soft">{children}</Text>
}

export function Cost({ component }: { component: ComponentOf<'cost'> }) {
  const palette = useRenderPalette()
  const way = component.as_directed
  return (
    <View>
      <BrickHeader>{component.header}</BrickHeader>
      {component.refusal ? (
        <Refusal text={component.refusal} />
      ) : !costHasNumbers(component) ? (
        <EmptyLine text={COST_EMPTY} />
      ) : (
        <View className="rounded-[14px] border-[1.5px] border-ink-warm bg-surface-warm shadow-[3px_3px_0_rgba(26,22,18,0.88)]">
          <View className="px-4 pb-4 pt-3.5">
            <View className="flex-row items-start justify-between gap-3">
              <Eyebrow>per pack</Eyebrow>
              {component.servings ? (
                <View className="flex-row items-center gap-1.5">
                  <View className="h-[7px] w-[7px] rounded-full border border-ink-warm/40 bg-gold-bright" />
                  <Text className="text-[10px] font-extrabold uppercase tracking-[1px] text-brand">{component.servings.display}</Text>
                </View>
              ) : null}
            </View>
            {component.price ? (
              <Text className="mt-1 font-bulletin font-semibold tabular-nums text-[36px] leading-[38px] text-ink-warm">{component.price.display}</Text>
            ) : null}
          </View>
          {way ? (
            <>
              <View className="mx-2.5">
                <DashedLine color={withAlpha(palette.ink, 0.35)} />
                <Notch side="left" />
                <Notch side="right" />
              </View>
              <View className="gap-3.5 px-4 pb-4 pt-3.5">
                <Eyebrow>how long the pack lasts</Eyebrow>
                <SupplyRow label="As the label directs" way={way} scale={supplyScale(component)} />
                {component.note ? <Footnote>{component.note}</Footnote> : null}
              </View>
            </>
          ) : null}
        </View>
      )}
    </View>
  )
}
