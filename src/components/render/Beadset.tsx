import { View } from 'react-native'
import { beadsetReading, type BeadRow } from '../../lib/render/bricks'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { BrickHeader, EmptyLine, FactsLabel, Refusal, UncoloredNote } from './chrome'
import { useRenderLayout } from './theme'
import { StatusBadge, Value } from './Value'

function Bead({ row, marked, dense }: { row: BeadRow; marked: boolean; dense: boolean }) {
  return (
    <View className={`flex-1 flex-row items-center ${dense ? 'gap-2 px-2.5 py-2' : 'gap-3 px-4 py-3'}`}>
      <View className="min-w-0 flex-1">
        {row.label !== null ? <FactsLabel className={dense ? 'text-[11.5px] leading-[15px]' : ''}>{row.label}</FactsLabel> : null}
        <Value
          value={row.value}
          uncolored={!marked}
          variant="row"
          className={`font-bold ${dense ? 'text-[13px] leading-[18px]' : 'text-[16px] leading-[21px]'} ${row.label !== null ? 'mt-0.5' : ''}`}
        />
      </View>
      {marked ? <StatusBadge status={row.value.status} dense={dense} /> : null}
    </View>
  )
}

function pairs<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += 2) out.push(items.slice(i, i + 2))
  return out
}

export function Beadset({ component, headerless = false, dense = false }: { component: ComponentOf<'beadset'>; headerless?: boolean; dense?: boolean }) {
  const reading = beadsetReading(component)
  const layout = useRenderLayout()
  const lines = reading.kind === 'rows' ? (layout.wide && !dense ? pairs(reading.rows) : reading.rows.map((row) => [row])) : []
  return (
    <View>
      {!headerless ? <BrickHeader>{component.header}</BrickHeader> : null}
      {reading.kind === 'refused' ? <Refusal text={reading.text} /> : null}
      {reading.kind === 'empty' ? <EmptyLine text={reading.text} /> : null}
      {reading.kind === 'rows' ? (
        <>
          <View className="rounded-[8px] border-[1.5px] border-ink-warm bg-paper shadow-[3px_3px_0_var(--color-gold)]">
            {lines.map((line, i) => (
              <View key={i} className={`flex-row ${i > 0 ? 'border-t border-ink-warm/[0.12]' : ''}`}>
                {line.map((row, j) => (
                  <View key={`${row.label ?? row.value.display}-${j}`} className={`flex-1 flex-row ${j > 0 ? 'border-l border-ink-warm/[0.12]' : ''}`}>
                    <Bead row={row} marked={reading.marked} dense={dense} />
                  </View>
                ))}
              </View>
            ))}
          </View>
          {!reading.marked ? <UncoloredNote /> : null}
        </>
      ) : null}
    </View>
  )
}
