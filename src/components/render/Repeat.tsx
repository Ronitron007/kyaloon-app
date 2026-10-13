import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { hiddenNote, NO_MEMBERS, repeatMode } from '../../lib/render/bricks'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { Bands } from './Bands'
import { Beadset } from './Beadset'
import { Chain } from './Chain'
import { BrickHeader, EmptyLine, Footnote, Refusal } from './chrome'
import { NarrowFrame, useRenderLayout } from './theme'

type Member = ComponentOf<'repeat'>['members'][number]

function Child({ child }: { child: Member['child'] }) {
  switch (child.kind) {
    case 'beadset': return <Beadset component={child} headerless />
    case 'bands': return <Bands component={child} headerless />
    case 'chain': return <Chain component={child} headerless />
  }
}

function Pick({ label, spoken, selected, onPress }: { label: string; spoken: string; selected: boolean; onPress?: () => void }) {
  const look = selected
    ? 'border-brand bg-brand shadow-[3px_3px_0_var(--color-gold)]'
    : 'border-foreground bg-paper'
  const body = (
    <Text numberOfLines={1} className={`text-[13px] leading-[16px] font-semibold ${selected ? 'text-paper' : 'text-foreground'}`}>
      {label}
    </Text>
  )
  if (!onPress) {
    return (
      <View accessible accessibilityRole="header" accessibilityLabel={spoken} className={`min-h-[34px] self-start justify-center rounded-full border-[1.5px] px-3.5 py-1.5 ${look}`}>
        {body}
      </View>
    )
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={spoken}
      accessibilityState={{ selected }}
      className={`min-h-[34px] justify-center rounded-full border-[1.5px] px-3.5 py-1.5 ${look}`}
    >
      {body}
    </Pressable>
  )
}

const spokenMember = (member: Member): string => `${member.label}, ${member.value.display}`

function Panel({ member }: { member: Member }) {
  return (
    <NarrowFrame>
      <Child child={member.child} />
    </NarrowFrame>
  )
}

function MemberTabs({ members }: { members: Member[] }) {
  const [active, setActive] = useState(0)
  const layout = useRenderLayout()
  const current = members[Math.min(active, members.length - 1)]
  if (layout.wide) {
    return (
      <View className="flex-row gap-4">
        {members.map((member) => (
          <View key={member.key} className="min-w-0 flex-1">
            <View className="mb-3">
              <Pick label={member.label} spoken={spokenMember(member)} selected />
            </View>
            <Panel member={member} />
          </View>
        ))}
      </View>
    )
  }
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        className="-mx-4"
        contentContainerClassName="gap-2 px-4 pb-3 pt-1"
      >
        {members.map((member, i) => (
          <Pick key={member.key} label={member.label} spoken={spokenMember(member)} selected={i === active} onPress={() => setActive(i)} />
        ))}
      </ScrollView>
      <Panel key={current.key} member={current} />
    </View>
  )
}

export function Repeat({ component }: { component: ComponentOf<'repeat'> }) {
  const mode = repeatMode(component)
  const hidden = hiddenNote(component)
  return (
    <View>
      <BrickHeader>{component.header}</BrickHeader>
      {mode === 'refused' && component.refusal ? <Refusal text={component.refusal} /> : null}
      {mode === 'empty' ? <EmptyLine text={NO_MEMBERS} /> : null}
      {mode === 'tabs' ? <MemberTabs members={component.members} /> : null}
      {hidden ? <Footnote>{hidden}</Footnote> : null}
    </View>
  )
}
