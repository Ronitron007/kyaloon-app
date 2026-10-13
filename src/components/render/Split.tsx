import { Text, View } from 'react-native'
import { withAlpha } from '../../lib/render/color'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { splitBar } from '../../lib/render/geometry'
import { StackBar, Swatch, type BarItem } from './bars'
import { BrickHeader, Refusal } from './chrome'
import { fillColor, useRenderPalette } from './theme'

const voice = (num: number | null) => (num === null ? '' : 'tabular-nums')

export function Split({ component, headerless = false }: { component: ComponentOf<'split'>; headerless?: boolean }) {
  const palette = useRenderPalette()
  const bar = splitBar(component)
  const whole = component.whole
  return (
    <View>
      {!headerless ? <BrickHeader>{component.header}</BrickHeader> : null}
      {bar === null || whole === null ? (
        <Refusal text={component.refusal ?? 'the label does not state a total'} />
      ) : (
        <>
          <StackBar
            height={40}
            accessibilityLabel={whole.display}
            items={[
              ...bar.segments.map(
                (s): BarItem => ({ share: s.share, color: fillColor(palette, s.fill.token), striped: s.fill.striped, label: s.label, labelInk: s.fill.ink }),
              ),
              ...(bar.remainder ? [{ share: bar.remainder.share, color: withAlpha(palette.paper, 0.7), hatch: bar.remainder.hatch }] : []),
            ]}
          />
          <View className="mt-[18px]">
            {component.parts.map((part, i) => {
              const fill = bar.segments[i].fill
              return (
                <View key={i} className={`flex-row items-center gap-2.5 px-0.5 ${i > 0 ? 'border-t border-ink-warm/[0.12] py-[9px]' : 'pb-[9px]'}`}>
                  <Swatch color={fillColor(palette, fill.token)} striped={fill.striped} />
                  <Text className={`flex-1 text-[14px] leading-[18px] font-semibold text-ink-warm ${voice(part.num)}`}>{part.display}</Text>
                </View>
              )
            })}
            {component.remainder && bar.remainder ? (
              <View className={`flex-row items-center gap-2.5 px-0.5 ${component.parts.length > 0 ? 'border-t border-ink-warm/[0.12] py-[9px]' : 'pb-[9px]'}`}>
                <Swatch color={palette.paper} hatch={bar.remainder.hatch} />
                <Text className={`flex-1 text-[14px] leading-[18px] text-ink-warm/75 ${voice(component.remainder.num)}`}>{component.remainder.display}</Text>
              </View>
            ) : null}
            <View className="mt-1 border-t border-ink-warm" />
            <View className="mt-[1.5px] flex-row items-baseline justify-between gap-3 border-t border-ink-warm px-0.5 pt-2.5">
              <Text className="font-bulletin italic font-bold text-[15px] text-brand">the whole</Text>
              <Text className={`shrink text-right text-[16px] font-extrabold text-ink-warm ${voice(whole.num)}`}>{whole.display}</Text>
            </View>
          </View>
        </>
      )}
    </View>
  )
}
