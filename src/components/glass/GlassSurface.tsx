import { useEffect, useState, type ReactNode } from 'react'
import { AccessibilityInfo, StyleSheet, View, type ViewProps } from 'react-native'
import { BlurView } from 'expo-blur'
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useCSSVariable, useUniwind } from 'uniwind'
import { cssColor } from '../../lib/css-color'
import { glassBlur } from './glass-tokens'

const NATIVE_GLASS = (() => {
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable()
  } catch {
    return false
  }
})()

type A11yEvent = 'reduceTransparencyChanged' | 'darkerSystemColorsChanged'

function useA11yFlag(read: () => Promise<boolean>, event: A11yEvent): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    void read().then(value => { if (live) setOn(value) })
    const sub = AccessibilityInfo.addEventListener(event, setOn)
    return () => { live = false; sub.remove() }
  }, [read, event])
  return on
}

export type GlassLevel = 'regular' | 'strong'
export type GlassTone = 'default' | 'accent'

export interface GlassSurfaceProps {
  level?: GlassLevel
  tone?: GlassTone
  interactive?: boolean
  radius: number
  style?: ViewProps['style']
  children?: ReactNode
}

export function GlassSurface({ level = 'regular', tone = 'default', interactive = false, radius, style, children }: GlassSurfaceProps) {
  const { theme } = useUniwind()
  const reduceTransparency = useA11yFlag(AccessibilityInfo.isReduceTransparencyEnabled, 'reduceTransparencyChanged')
  const increaseContrast = useA11yFlag(AccessibilityInfo.isDarkerSystemColorsEnabled, 'darkerSystemColorsChanged')
  const [fill, strong, tint, accentTint, solid, edge, edgeContrast] = useCSSVariable([
    '--glass', '--glass-strong', '--glass-tint', '--glass-accent', '--glass-solid', '--glass-edge', '--glass-edge-contrast',
  ]).map(cssColor)
  const shape = { borderRadius: radius, borderCurve: 'continuous' as const }

  if (reduceTransparency || increaseContrast) {
    return (
      <View style={[shape, { overflow: 'hidden', backgroundColor: solid, borderWidth: 1, borderColor: increaseContrast ? edgeContrast : edge }, style]}>
        {children}
      </View>
    )
  }

  if (NATIVE_GLASS) {
    return (
      <GlassView glassEffectStyle="regular" tintColor={tone === 'accent' ? accentTint : tint} isInteractive={interactive} colorScheme={theme} style={[shape, style]}>
        {children}
      </GlassView>
    )
  }

  const blur = glassBlur[level][theme]
  return (
    <View style={[shape, { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: edge }, style]}>
      <BlurView tint={blur.tint} intensity={blur.intensity} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: level === 'strong' ? strong : fill }]} />
      {children}
    </View>
  )
}
