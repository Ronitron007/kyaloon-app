import { useState } from 'react'
import { Text, View } from 'react-native'
import { chainNote } from '../../lib/render/bricks'
import { withAlpha } from '../../lib/render/color'
import type { ComponentOf, Value as ValueShape } from '../../lib/render/contract/projected-page-schema'
import { chainFooted, chainWorking, fillAt } from '../../lib/render/geometry'
import { statusVisual } from '../../lib/render/status'
import { StackBar, Swatch, type BarItem } from './bars'
import { BrickHeader, Disclosure, FactsLabel, Footnote, Refusal } from './chrome'
import { fillColor, TONE_INK, useRenderLayout, useRenderPalette } from './theme'
import { StatusBadge } from './Value'

const voice = (num: number | null) => (num === null ? '' : 'tabular-nums')

function Working({ component }: { component: ComponentOf<'chain'> }) {
  const palette = useRenderPalette()
  const working = chainWorking(component)
  const start = component.start
  return (
    <View>
      {start ? (
        <View className="mb-2.5 flex-row items-baseline justify-between gap-3">
          <FactsLabel>starts from</FactsLabel>
          <Text className={`shrink text-right text-[15px] font-bold text-ink-warm ${voice(start.num)}`}>{start.display}</Text>
        </View>
      ) : null}
      {working.drawn ? (
        <StackBar
          height={36}
          accessibilityLabel={start?.display ?? component.header}
          items={[
            ...working.segments.map(
              (s): BarItem => ({
                share: s.share,
                color: fillColor(palette, s.fill.token),
                striped: s.fill.striped,
                label: s.label,
                labelInk: s.fill.ink,
                labelClassName: 'text-[12px]',
              }),
            ),
            ...(working.rest > 0 ? [{ share: working.rest, color: withAlpha(palette.paper, 0.7), hatch: 'gap' as const }] : []),
          ]}
        />
      ) : null}
      <View className="mt-3.5">
        {component.rows.map((row, i) => {
          const fill = fillAt(i)
          return (
            <View key={i} className={`flex-row items-center gap-2.5 px-0.5 py-2 ${i > 0 ? 'border-t border-ink-warm/[0.12]' : 'pt-0'}`}>
              <Swatch color={fillColor(palette, fill.token)} striped={fill.striped} />
              <View className="min-w-0 flex-1">
                <FactsLabel className="text-[12px] leading-[16px]">{row.label}</FactsLabel>
                <Text className={`text-[14px] leading-[18px] font-semibold text-ink-warm ${voice(row.value.num)}`}>{row.value.display}</Text>
              </View>
            </View>
          )
        })}
        {working.drawn && working.rest > 0 ? (
          <View className={`flex-row items-center gap-2.5 px-0.5 py-2 ${component.rows.length > 0 ? 'border-t border-ink-warm/[0.12]' : 'pt-0'}`}>
            <Swatch color={palette.paper} hatch="gap" />
            <Text className="flex-1 text-[13.5px] leading-[18px] text-ink-warm/75">the rest of the weight, which does not count</Text>
          </View>
        ) : null}
      </View>
    </View>
  )
}

function Figure({ label, value }: { label: string; value: ValueShape | null }) {
  if (!value) return null
  return (
    <View className="min-w-0 flex-1">
      <FactsLabel>{label}</FactsLabel>
      <Text className={`mt-1 text-[18px] leading-[22px] font-extrabold text-ink-warm ${voice(value.num)}`}>{value.display}</Text>
    </View>
  )
}

export function Chain({ component, headerless = false }: { component: ComponentOf<'chain'>; headerless?: boolean }) {
  const footed = chainFooted(component)
  const [open, setOpen] = useState(!footed)
  const layout = useRenderLayout()
  const delta = component.delta
  const note = chainNote(component)
  const figures = [
    { label: 'the salts add up to', value: component.total },
    { label: 'the label says', value: component.declared },
  ].filter((f) => f.value !== null)
  return (
    <View>
      {!headerless ? <BrickHeader>{component.header}</BrickHeader> : null}
      {component.refusal ? (
        <Refusal text={component.refusal} />
      ) : (
        <>
          {footed ? (
            <View className="rounded-[12px] border-[1.5px] border-ink-warm bg-paper shadow-[4px_4px_0_var(--color-gold)]">
              {figures.length > 0 ? (
                <View className={`px-4 pb-3 pt-3.5 ${layout.roomy ? 'flex-row gap-3.5' : 'gap-2.5'}`}>
                  {figures.map((f, i) => (
                    <View
                      key={f.label}
                      className={`flex-1 ${i > 0 ? (layout.roomy ? 'border-l border-ink-warm/[0.12] pl-3.5' : 'border-t border-ink-warm/[0.12] pt-2.5') : ''}`}
                    >
                      <Figure label={f.label} value={f.value} />
                    </View>
                  ))}
                </View>
              ) : null}
              {delta ? (
                <View className={`flex-row items-center gap-2.5 rounded-b-[11px] bg-surface-warm px-4 pb-3 pt-2.5 ${figures.length > 0 ? 'border-t border-ink-warm/[0.12]' : 'rounded-t-[11px]'}`}>
                  <StatusBadge status={delta.status} />
                  <FactsLabel>the difference</FactsLabel>
                  <Text className={`shrink text-[16px] leading-[20px] font-extrabold ${voice(delta.num)} ${TONE_INK[statusVisual(delta.status).tone]}`}>{delta.display}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {footed ? <Disclosure label="How we added it up" open={open} onToggle={() => setOpen((o) => !o)} /> : null}
          {open ? (
            <View className={footed ? 'mt-2' : ''}>
              <Working component={component} />
            </View>
          ) : null}
          {note ? <Footnote>{note}</Footnote> : null}
        </>
      )}
    </View>
  )
}
