import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Defs, Line, Path, Pattern, Polyline, Rect } from 'react-native-svg'
import { withAlpha } from '../../lib/render/color'
import type { Hatch as HatchKind } from '../../lib/render/geometry'
import type { StatusGlyph } from '../../lib/render/status'
import { useMeasuredWidth, useRenderPalette, useSvgId, type RenderPalette } from './theme'

export function Glyph({ glyph, color, size = 10, strokeWidth = 2.75 }: { glyph: StatusGlyph; color: string; size?: number; strokeWidth?: number }) {
  if (!glyph) return null
  const stroke = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {glyph === 'check' && <Polyline points="20 6 9 17 4 12" {...stroke} />}
      {glyph === 'exclaim' && (
        <>
          <Line x1={12} y1={4} x2={12} y2={14} {...stroke} />
          <Line x1={12} y1={19.5} x2={12} y2={19.6} {...stroke} />
        </>
      )}
      {glyph === 'cross' && (
        <>
          <Line x1={6} y1={6} x2={18} y2={18} {...stroke} />
          <Line x1={18} y1={6} x2={6} y2={18} {...stroke} />
        </>
      )}
      {glyph === 'question' && (
        <>
          <Path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3" {...stroke} />
          <Line x1={12} y1={18.5} x2={12} y2={18.6} {...stroke} />
        </>
      )}
      {glyph === 'slash' && (
        <>
          <Circle cx={12} cy={12} r={8} {...stroke} />
          <Line x1={6.5} y1={6.5} x2={17.5} y2={17.5} {...stroke} />
        </>
      )}
    </Svg>
  )
}

type Slant = 'back' | 'forward'

function slantPath(slant: Slant, p: number): string {
  return slant === 'back'
    ? `M0,0 L${p},${p} M${-p},0 L0,${p} M${p},0 L${2 * p},${p}`
    : `M0,${p} L${p},0 M${-p},${p} L0,0 M${p},${p} L${2 * p},0`
}

function Lines({ id, slant, period, thickness, color }: { id: string; slant: Slant; period: number; thickness: number; color: string }) {
  const p = period * Math.SQRT2
  return (
    <Pattern id={id} patternUnits="userSpaceOnUse" width={p} height={p}>
      <Path d={slantPath(slant, p)} stroke={color} strokeWidth={thickness} />
    </Pattern>
  )
}

export function HatchDefs({ id, palette }: { id: string; palette: RenderPalette }) {
  const gap = withAlpha(palette.ink, 0.11)
  const held = withAlpha(palette.scoreRed, 0.16)
  return (
    <Defs>
      <Lines id={`${id}gap`} slant="back" period={6} thickness={1.5} color={gap} />
      <Lines id={`${id}helda`} slant="back" period={5} thickness={1.5} color={held} />
      <Lines id={`${id}heldb`} slant="forward" period={5} thickness={1.5} color={held} />
      <Lines id={`${id}stripe`} slant="forward" period={9} thickness={4} color={withAlpha(palette.paper, 0.38)} />
      <Lines id={`${id}under`} slant="forward" period={8} thickness={3} color={withAlpha(palette.ink, 0.16)} />
    </Defs>
  )
}

export function patternFills(id: string, item: { striped?: boolean; hatch?: HatchKind }): string[] {
  const fills: string[] = []
  if (item.striped) fills.push(`url(#${id}stripe)`)
  if (item.hatch === 'gap') fills.push(`url(#${id}gap)`)
  if (item.hatch === 'held') fills.push(`url(#${id}helda)`, `url(#${id}heldb)`)
  return fills
}

export function Hatch({ kind }: { kind: HatchKind }) {
  const palette = useRenderPalette()
  const id = useSvgId()
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <HatchDefs id={id} palette={palette} />
      {patternFills(id, { hatch: kind }).map((fill) => (
        <Rect key={fill} x={0} y={0} width="100%" height="100%" fill={fill} />
      ))}
    </Svg>
  )
}

export function DashedLine({ color, thickness = 1.5 }: { color: string; thickness?: number }) {
  const [width, onLayout] = useMeasuredWidth()
  return (
    <View onLayout={onLayout} className="w-full" style={{ height: thickness }}>
      {width > 0 ? (
        <Svg width={width} height={thickness}>
          <Line x1={0} y1={thickness / 2} x2={width} y2={thickness / 2} stroke={color} strokeWidth={thickness} strokeDasharray={[4.5, 3]} />
        </Svg>
      ) : null}
    </View>
  )
}
