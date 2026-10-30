import Svg, { Circle, Path, Rect } from 'react-native-svg'

export interface IconProps {
  color: string | undefined
  size?: number
}

function LineIcon({ color, size = 24, paths }: IconProps & { paths: string[] }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {paths.map(path => <Path key={path} d={path} />)}
    </Svg>
  )
}

export function HistoryIcon(props: IconProps) {
  return <LineIcon {...props} paths={['M4 8.5h16', 'M4 15.5h9.5']} />
}

export function NewChatIcon(props: IconProps) {
  return (
    <LineIcon
      {...props}
      paths={[
        'M11 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V13',
        'M17.6 3.9a2.05 2.05 0 0 1 2.9 2.9l-7.7 7.7-3.8 0.9 0.9-3.8z',
      ]}
    />
  )
}

export function MoreIcon({ color, size = 24 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Circle cx={5} cy={12} r={1.75} />
      <Circle cx={12} cy={12} r={1.75} />
      <Circle cx={19} cy={12} r={1.75} />
    </Svg>
  )
}

export function SendIcon(props: IconProps) {
  return <LineIcon {...props} paths={['M12 19V5.5', 'M6 11.5l6-6 6 6']} />
}

export function StopIcon({ color, size = 24 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Rect x={7} y={7} width={10} height={10} rx={2} />
    </Svg>
  )
}

export function DraftIcon(props: IconProps) {
  return <LineIcon {...props} paths={['M16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.5 18.3 4.5 19.5l1.2-4z', 'M15.25 7.2l1.5 1.5']} />
}

const GEAR_PATH = (() => {
  const teeth = 8
  const outer = 10
  const inner = 7.4
  const point = (radius: number, degrees: number) => {
    const radians = (degrees * Math.PI) / 180
    return `${(12 + radius * Math.cos(radians)).toFixed(2)} ${(12 + radius * Math.sin(radians)).toFixed(2)}`
  }
  const parts: string[] = []
  for (let tooth = 0; tooth < teeth; tooth++) {
    const center = (360 / teeth) * tooth
    const base = `${parts.length === 0 ? 'M' : 'L'}${point(inner, center - 12)}`
    parts.push(base, `L${point(outer, center - 6.5)}`, `L${point(outer, center + 6.5)}`, `L${point(inner, center + 12)}`)
    parts.push(`A${inner} ${inner} 0 0 1 ${point(inner, center + 360 / teeth - 12)}`)
  }
  return `${parts.join(' ')}Z`
})()

export function SettingsIcon({ color, size = 24 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={GEAR_PATH} />
      <Circle cx={12} cy={12} r={3} />
    </Svg>
  )
}
