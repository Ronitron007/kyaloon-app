import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import type { ComponentOf, Status, Value as ValueT } from './schema'

const STATUS_INK: Record<Status, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  bad: 'text-danger',
  unknown: 'text-muted',
  withheld: 'text-muted',
}

const STATUS_DOT: Record<Status, string> = {
  ok: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-danger',
  unknown: 'bg-default',
  withheld: 'bg-default',
}

export function Header({ children }: { children: ReactNode }) {
  return <Text className="text-xs font-semibold uppercase text-muted">{children}</Text>
}

export function Refusal({ text }: { text: string }) {
  return <Text className="text-sm italic text-muted">{text}</Text>
}

export function StatusDot({ status }: { status: Status }) {
  return <View className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT[status]}`} />
}

export function ValueText({ value, uncolored = false }: { value: ValueT; uncolored?: boolean }) {
  const size = value.emphasis === 'lead' ? 'text-lg font-bold' : 'text-sm font-semibold'
  const ink = uncolored || value.emphasis === 'muted' ? 'text-foreground' : STATUS_INK[value.status]
  return <Text className={`${size} ${ink}`}>{value.display}</Text>
}

export function Meter({ component: c }: { component: ComponentOf<'meter'> }) {
  if (!c.assessed || c.level === null) return <Text className="text-sm text-muted">Not assessed</Text>
  const pct = Math.max(0, Math.min(100, c.level * 10))
  return (
    <View className="gap-1">
      <View className="h-2 rounded-full bg-default overflow-hidden">
        <View className="h-2 rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </View>
      <Text className="text-xs text-muted">{`${c.level} / 10`}</Text>
    </View>
  )
}

export function Beadset({ component: c }: { component: ComponentOf<'beadset'> }) {
  const uncolored = !c.status_authored
  return (
    <View className="gap-1.5">
      <Header>{c.header}</Header>
      {c.refusal ? <Refusal text={c.refusal} /> : null}
      {!c.refusal && c.beads.length === 0 ? <Text className="text-sm text-muted">we checked, there are none</Text> : null}
      {c.beads.map((b, i) => (
        <View key={`${b.label}-${i}`} className="flex-row items-center justify-between border-b border-separator py-1.5">
          <View className="flex-1 pr-2">
            {c.mode === 'fixed' ? <Text className="text-xs text-muted">{b.label}</Text> : null}
            <ValueText value={b.value} uncolored={uncolored} />
          </View>
          {uncolored ? null : <StatusDot status={b.value.status} />}
        </View>
      ))}
    </View>
  )
}

export function Notes({ component: c }: { component: ComponentOf<'notes'> }) {
  return (
    <View className="gap-1.5">
      {c.finding ? <Text className="text-sm text-foreground">{c.finding.one_liner}</Text> : null}
      {c.finding?.facts.map((f, i) => <Text key={i} className="text-xs text-muted">{`• ${f}`}</Text>)}
      {c.our_gap?.map((g, i) => <Text key={`g${i}`} className="text-xs text-warning">{`${g.missing}: ${g.impact}`}</Text>)}
      {c.category_context?.map((t, i) => <Text key={`c${i}`} className="text-xs italic text-muted">{t}</Text>)}
    </View>
  )
}

export function Split({ component: c }: { component: ComponentOf<'split'> }) {
  const whole = c.whole?.num ?? null
  return (
    <View className="gap-1.5">
      <Header>{c.header}</Header>
      {c.refusal ? <Refusal text={c.refusal} /> : null}
      {c.lead ? <ValueText value={c.lead} /> : null}
      {whole ? (
        <View className="h-3 flex-row rounded bg-default overflow-hidden">
          {c.parts.map((p, i) => (
            <View key={i} className={i % 2 === 0 ? 'bg-accent' : 'bg-foreground'} style={{ width: `${Math.min(100, ((p.num ?? 0) / whole) * 100)}%` }} />
          ))}
        </View>
      ) : null}
      {c.parts.map((p, i) => <Text key={i} className="text-xs text-foreground">{p.display}</Text>)}
      {c.whole ? <Text className="text-xs text-muted">{`of ${c.whole.display}`}</Text> : null}
      {c.caveat ? <Text className="text-xs italic text-muted">{c.caveat}</Text> : null}
    </View>
  )
}

export function Bands({ component: c }: { component: ComponentOf<'bands'> }) {
  const nums = [...c.marks.map(m => m.num), c.pin?.num ?? null].filter((n): n is number => n !== null)
  const max = nums.length ? Math.max(...nums) * 1.15 : 1
  const at = (n: number) => `${Math.min(100, (n / max) * 100)}%` as const
  return (
    <View className="gap-1.5">
      <Header>{c.header}</Header>
      {c.refusal ? <Refusal text={c.refusal} /> : null}
      <View className="h-6 justify-center">
        <View className="h-1 rounded-full bg-default" />
        {c.marks.map((m, i) => (m.num === null ? null : (
          <View key={i} className="absolute w-0.5 h-4 bg-foreground" style={{ left: at(m.num) }} />
        )))}
        {c.pin?.num != null ? <View className={`absolute w-3 h-3 rounded-full ${STATUS_DOT[c.pin.status]}`} style={{ left: at(c.pin.num) }} /> : null}
      </View>
      {c.pin ? <ValueText value={c.pin} /> : null}
      {c.marks.map((m, i) => (
        <Text key={i} className="text-xs text-muted">{`${m.polarity === 'at_least' ? '≥' : '≤'} ${m.num ?? '?'} ${m.unit ?? c.unit} · ${m.label}`}</Text>
      ))}
    </View>
  )
}

export function Chain({ component: c }: { component: ComponentOf<'chain'> }) {
  return (
    <View className="gap-1">
      <Header>{c.header}</Header>
      {c.refusal ? <Refusal text={c.refusal} /> : null}
      {c.start ? <Text className="text-xs text-muted">{c.start.display}</Text> : null}
      {c.rows.map((r, i) => (
        <View key={i} className="flex-row justify-between">
          <Text className="text-xs text-foreground flex-1">{r.label}</Text>
          <ValueText value={r.value} />
        </View>
      ))}
      {c.total ? <View className="flex-row justify-between border-t border-separator pt-1"><Text className="text-xs font-semibold">Total</Text><ValueText value={c.total} /></View> : null}
      {c.declared ? <Text className="text-xs text-muted">{`Label says ${c.declared.display}`}</Text> : null}
    </View>
  )
}

const VERDICT: Record<ComponentOf<'claimcheck'>['claims'][number]['verdict'], { label: string; ink: string }> = {
  supported: { label: 'Supported', ink: 'text-success' },
  unsupported: { label: 'Not supported', ink: 'text-danger' },
  cannot_check: { label: 'Could not check', ink: 'text-muted' },
}

export function Claimcheck({ component: c }: { component: ComponentOf<'claimcheck'> }) {
  return (
    <View className="gap-1.5">
      <Header>{c.header}</Header>
      {c.claims.length === 0 ? <Text className="text-sm text-muted">No checkable claims on the label.</Text> : null}
      {c.claims.map((cl, i) => (
        <View key={i} className="gap-0.5">
          <Text className="text-sm italic text-foreground">{`“${cl.quote}”`}</Text>
          <Text className={`text-xs font-semibold ${VERDICT[cl.verdict].ink}`}>{VERDICT[cl.verdict].label}</Text>
          <Text className="text-xs text-muted">{cl.note}</Text>
        </View>
      ))}
    </View>
  )
}

export function Gate({ component: c }: { component: ComponentOf<'gate'> }) {
  if (c.refusal) return <Refusal text={c.refusal} />
  return (
    <View className="flex-row items-center gap-2">
      {c.outcome ? <StatusDot status={c.outcome.status} /> : null}
      <View className="flex-1">
        <Text className="text-sm text-foreground">{c.rule}</Text>
        {c.outcome ? <ValueText value={c.outcome} /> : null}
      </View>
    </View>
  )
}

export function Cost({ component: c }: { component: ComponentOf<'cost'> }) {
  return (
    <View className="gap-1">
      <Header>{c.header}</Header>
      {c.price ? <ValueText value={c.price} /> : null}
      {c.servings ? <Text className="text-xs text-muted">{c.servings.display}</Text> : null}
      {c.as_directed ? <Text className="text-sm text-foreground">{`${c.as_directed.per_day.display} · ${c.as_directed.days.display}`}</Text> : null}
      {c.note ? <Text className="text-xs italic text-muted">{c.note}</Text> : null}
      {!c.price && !c.servings ? <Text className="text-sm text-muted">No price on record</Text> : null}
    </View>
  )
}

export function Repeat({ component: c, renderChild }: { component: ComponentOf<'repeat'>; renderChild: (child: ComponentOf<'repeat'>['members'][number]['child']) => ReactNode }) {
  return (
    <View className="gap-2">
      <Header>{c.header}</Header>
      {c.list ? <ValueText value={c.list} /> : null}
      {c.members.map(m => (
        <View key={m.key} className="gap-1 rounded-lg bg-surface p-2">
          <Text className="text-sm font-semibold text-foreground">{m.label}</Text>
          {renderChild(m.child)}
        </View>
      ))}
      {c.hidden > 0 ? <Text className="text-xs text-muted">{`+${c.hidden} more`}</Text> : null}
    </View>
  )
}
