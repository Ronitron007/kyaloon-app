import { useState } from 'react'
import { Text, View } from 'react-native'
import Svg, { Rect } from 'react-native-svg'
import { mixColor } from '../../lib/render/color'
import type { ComponentOf, Status } from '../../lib/render/contract/projected-page-schema'
import {
  bandsAxis,
  bandsLegend,
  bandZones,
  figureAnchor,
  markFigure,
  markGroups,
  markTicks,
  overFill,
  POLARITY_WORD,
  scaleFigures,
  type ZoneKind,
} from '../../lib/render/geometry'
import { statusVisual } from '../../lib/render/status'
import { HatchDefs } from './marks'
import { BrickHeader, Disclosure, Refusal } from './chrome'
import { Glyph } from './marks'
import { overColor, TONE_INK, useMeasuredWidth, useRenderLayout, useRenderPalette, useSvgId, type RenderPalette } from './theme'

const PIN_FILL: Record<Status, string> = {
  ok: 'bg-score-green-ink',
  warn: 'bg-score-gold-ink',
  bad: 'bg-score-red-ink',
  unknown: 'bg-muted-soft',
  withheld: 'bg-score-red-ink',
}

const BORDER = 2
const TRACK_HEIGHT = 22

function zoneFill(palette: RenderPalette, kind: ZoneKind, depth: number): string {
  if (kind === 'in') return mixColor(palette.scoreGreen, palette.paper, 0.82)
  if (kind === 'over') return mixColor(overColor(palette, overFill(depth)), palette.paper, 0.88)
  return palette.track
}

function ZoneSwatch({ kind }: { kind: 'under' | 'in' }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  return (
    <View className="h-2.5 w-4 overflow-hidden rounded-[3px] border border-ink-warm/35">
      <Svg width={16} height={10}>
        <HatchDefs id={id} palette={palette} />
        <Rect x={0} y={0} width={16} height={10} fill={zoneFill(palette, kind, 0)} />
        {kind === 'under' ? <Rect x={0} y={0} width={16} height={10} fill={`url(#${id}under)`} /> : null}
      </Svg>
    </View>
  )
}

function Track({ component, axis }: { component: ComponentOf<'bands'>; axis: ReturnType<typeof bandsAxis> }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  const [width, onLayout] = useMeasuredWidth()
  const inner = Math.max(0, width - BORDER * 2)
  const zones = bandZones(component.marks, axis)
  const ticks = markTicks(component.marks, axis)
  const pin = component.pin
  return (
    <View
      onLayout={onLayout}
      className="mt-3.5 w-full rounded-full border-2 border-ink-warm bg-track"
      style={{ height: TRACK_HEIGHT }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={pin?.display ?? component.header}
    >
      {width > 0 ? (
        <>
          <View className="absolute inset-0 overflow-hidden rounded-full">
            <Svg width={inner} height={TRACK_HEIGHT - BORDER * 2}>
              <HatchDefs id={id} palette={palette} />
              {zones.map((z, i) => (
                <Rect key={`z${i}`} x={(z.left / 100) * inner} y={0} width={(z.width / 100) * inner} height="100%" fill={zoneFill(palette, z.kind, z.depth)} />
              ))}
              {zones.map((z, i) =>
                z.kind === 'under' ? (
                  <Rect key={`u${i}`} x={(z.left / 100) * inner} y={0} width={(z.width / 100) * inner} height="100%" fill={`url(#${id}under)`} />
                ) : null,
              )}
              {ticks.map((at, i) => (
                <Rect key={`t${i}`} x={(at / 100) * inner - 1} y={0} width={2} height="100%" fill={palette.ink} />
              ))}
            </Svg>
          </View>
          {pin && pin.num !== null ? (
            <View
              className="absolute h-[23px] w-[23px] items-center justify-center rounded-full bg-ink-warm"
              style={{ left: (axis.place(pin.num) / 100) * inner - 11.5, top: -2.5 }}
            >
              <View className={`h-5 w-5 rounded-full border-[3px] border-paper ${PIN_FILL[pin.status]}`} />
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  )
}

function Scale({ component, axis }: { component: ComponentOf<'bands'>; axis: ReturnType<typeof bandsAxis> }) {
  const [width, onLayout] = useMeasuredWidth()
  return (
    <View onLayout={onLayout} className="mt-1.5 h-5 w-full" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {width > 0
        ? scaleFigures(component.marks, axis).map((figure) => {
            const x = (figure.at / 100) * width
            const anchor = figureAnchor(figure.at)
            const place =
              anchor === 'start' ? { left: x } : anchor === 'end' ? { right: width - x } : { left: x - 60, width: 120 }
            return (
              <Text
                key={figure.at}
                numberOfLines={1}
                className={`absolute top-0 text-[11.5px] font-bold tabular-nums text-ink-warm ${anchor === 'middle' ? 'text-center' : anchor === 'end' ? 'text-right' : 'text-left'}`}
                style={place}
              >
                {figure.text}
              </Text>
            )
          })
        : null}
    </View>
  )
}

function Legend({ component, zones }: { component: ComponentOf<'bands'>; zones: ReturnType<typeof bandZones> }) {
  const palette = useRenderPalette()
  const legend = bandsLegend(zones)
  const pin = component.pin
  return (
    <View className="mt-2.5 flex-row flex-wrap items-center gap-x-3.5 gap-y-1.5">
      {pin && pin.num !== null ? (
        <View className="flex-row items-center gap-1.5">
          <View className="h-3 w-3 items-center justify-center rounded-full bg-ink-warm">
            <View className={`h-[10px] w-[10px] rounded-full border border-paper ${PIN_FILL[pin.status]}`} />
          </View>
          <Text className="text-[11.5px] font-medium text-ink-warm/80">this product</Text>
        </View>
      ) : null}
      {legend.zones.map((zone) => (
        <View key={zone.kind} className="flex-row items-center gap-1.5">
          {zone.kind === 'over' ? (
            <View className="h-2.5 flex-row overflow-hidden rounded-[3px] border border-ink-warm/35">
              {zone.swatches.map((fill) => (
                <View key={fill} className="h-full w-2" style={{ backgroundColor: overColor(palette, fill) }} />
              ))}
            </View>
          ) : (
            <ZoneSwatch kind={zone.kind} />
          )}
          <Text className="text-[11.5px] font-medium text-ink-warm/80">{zone.word}</Text>
        </View>
      ))}
    </View>
  )
}

function Marks({ component }: { component: ComponentOf<'bands'> }) {
  const palette = useRenderPalette()
  const layout = useRenderLayout()
  return (
    <View className={`pb-1 ${layout.wide ? 'flex-row gap-4' : 'gap-3'}`}>
      {markGroups(component.marks).map((group) => (
        <View key={group.polarity} className="min-w-0 flex-1">
          <BrickHeader
            quiet
            className="mb-0"
            leading={
              <View
                className="h-[10px] w-[10px] rounded-full border border-ink-warm/35"
                style={{ backgroundColor: group.polarity === 'at_least' ? zoneFill(palette, 'in', 0) : overColor(palette, overFill(1)) }}
              />
            }
          >
            {POLARITY_WORD[group.polarity]}
          </BrickHeader>
          <View className="mt-2 gap-2.5">
            {group.marks.map((mark, i) => {
              const figure = markFigure(mark, component.unit)
              return (
                <View key={i}>
                  <Text className="text-[13px] leading-[18px] text-foreground">
                    {figure !== null ? <Text className="font-bold tabular-nums">{`${figure} `}</Text> : null}
                    {mark.label}
                  </Text>
                  {mark.source ? <Text className="mt-0.5 text-[10.5px] leading-[14px] text-muted-soft">{mark.source}</Text> : null}
                </View>
              )
            })}
          </View>
        </View>
      ))}
    </View>
  )
}

export function Bands({ component, headerless = false }: { component: ComponentOf<'bands'>; headerless?: boolean }) {
  const palette = useRenderPalette()
  const [open, setOpen] = useState(false)
  const axis = bandsAxis(component)
  const zones = bandZones(component.marks, axis)
  const pin = component.pin
  return (
    <View>
      {!headerless ? <BrickHeader>{component.header}</BrickHeader> : null}
      {axis.axisMax <= 0 ? (
        <Refusal text={component.refusal ?? 'no figure on this line'} />
      ) : (
        <>
          <Track component={component} axis={axis} />
          <Scale component={component} axis={axis} />
          <View className="mt-1 flex-row items-start justify-between gap-3">
            {pin ? (
              <View className="min-w-0 flex-1 flex-row items-center gap-2">
                {pin.num !== null ? (
                  <View className="h-3 w-3 items-center justify-center rounded-full bg-ink-warm">
                    <View className={`h-[10px] w-[10px] rounded-full border-2 border-paper ${PIN_FILL[pin.status]}`} />
                  </View>
                ) : null}
                <Text className={`shrink text-[15px] leading-[20px] font-bold ${pin.num === null ? 'text-muted' : `tabular-nums ${TONE_INK[statusVisual(pin.status).tone]}`}`}>
                  {pin.display}
                </Text>
              </View>
            ) : (
              <View className="min-w-0 flex-1 flex-row items-start gap-2.5">
                <View
                  className="mt-0.5 h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-ink-warm"
                  style={{ backgroundColor: mixColor(palette.gold, palette.paper, 0.22) }}
                >
                  <Glyph glyph="question" color={palette.ink} size={11} strokeWidth={2.4} />
                </View>
                <Text className="flex-1 font-bulletin italic font-semibold text-[14.5px] leading-[20px] text-ink-warm">
                  {component.refusal ?? 'no figure to place on this line'}
                </Text>
              </View>
            )}
            <Text className="shrink-0 pt-[3px] text-[11px] text-muted-soft">{`${component.unit} · ${component.basis}`}</Text>
          </View>
          <Legend component={component} zones={zones} />
          <Disclosure label="The marks, and where they come from" open={open} onToggle={() => setOpen((o) => !o)} />
          {open ? <Marks component={component} /> : null}
        </>
      )}
    </View>
  )
}
