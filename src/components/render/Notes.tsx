import { Text, View } from 'react-native'
import { notesVoices } from '../../lib/render/bricks'
import { mixColor } from '../../lib/render/color'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { BrickHeader, Refusal } from './chrome'
import { Glyph } from './marks'
import { useRenderPalette } from './theme'

function GoldDiamond({ className = '' }: { className?: string }) {
  return <View className={`h-[7px] w-[7px] shrink-0 rotate-45 rounded-[1px] bg-gold ${className}`} />
}

export function Notes({ component }: { component: ComponentOf<'notes'> }) {
  const palette = useRenderPalette()
  if (component.refusal) return <Refusal text={component.refusal} />
  const voices = notesVoices(component)
  if (!voices) return null
  const { finding, gaps, context } = voices
  return (
    <View className="gap-6">
      {finding ? (
        <View className="rounded-[14px] bg-brand px-[18px] py-4 shadow-[4px_4px_0_var(--color-gold)]">
          {finding.oneLiner ? (
            <Text className="font-bulletin font-semibold text-[16.5px] leading-[23px] tracking-[-0.08px] text-cream">{finding.oneLiner}</Text>
          ) : null}
          {finding.facts.length > 0 ? (
            <View className={`gap-2.5 ${finding.oneLiner ? 'mt-3.5 border-t border-paper/15 pt-3.5' : ''}`}>
              {finding.facts.map((fact, i) => (
                <View key={i} className="flex-row items-start gap-2.5">
                  <GoldDiamond className="mt-[7px]" />
                  <Text className="flex-1 text-[13.5px] leading-[21px] text-paper/90">{fact}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {gaps ? (
        <View>
          <BrickHeader quiet className="mb-3">What we could not see</BrickHeader>
          <View className="gap-3.5">
            {gaps.map((gap, i) => (
              <View key={i} className="flex-row items-start gap-3">
                <View
                  className="mt-px h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-ink-warm"
                  style={{ backgroundColor: mixColor(palette.gold, palette.paper, 0.22) }}
                >
                  <Glyph glyph="question" color={palette.ink} size={13} strokeWidth={2.4} />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="text-[14px] leading-[19px] font-bold text-ink-warm">{gap.missing}</Text>
                  <Text className="mt-1 text-[13.5px] leading-[21px] text-ink-warm/80">{gap.impact}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {context ? (
        <View>
          <BrickHeader quiet className="mb-2.5">About the ingredient, not this product</BrickHeader>
          <View className="gap-2.5 rounded-[10px] border border-ink-warm/[0.12] bg-surface-warm py-3 pl-3 pr-3.5">
            {context.map((line, i) => (
              <View key={i} className="flex-row items-start gap-2.5">
                <GoldDiamond className="mt-2 border border-ink-warm/35" />
                <Text className="flex-1 font-bulletin text-[15px] leading-[22px] text-ink-warm">{line}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  )
}
