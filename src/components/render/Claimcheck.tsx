import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { CLAIM_VERDICT, initiallyOpenClaims, NO_CLAIMS } from '../../lib/render/bricks'
import type { ComponentOf } from '../../lib/render/contract/projected-page-schema'
import { statusVisual } from '../../lib/render/status'
import { BrickHeader, Chevron, EmptyLine, Refusal } from './chrome'
import { StatusTag, TagText } from './Value'

type Claim = ComponentOf<'claimcheck'>['claims'][number]

function ClaimRow({ claim, first, defaultOpen }: { claim: Claim; first: boolean; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const verdict = CLAIM_VERDICT[claim.verdict]
  return (
    <View className={first ? '' : 'border-t border-ink-warm/10'}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="px-4 pb-3.5 pt-4"
      >
        <View className="flex-row items-start gap-3">
          <Text className="min-w-0 flex-1 font-bulletin italic font-semibold text-[15.5px] leading-[21px] tracking-[-0.08px] text-ink-warm">
            <Text className="font-extrabold text-gold">“</Text>
            {claim.quote}
            <Text className="font-extrabold text-gold">”</Text>
          </Text>
          <View className="mt-px">
            <Chevron open={open} />
          </View>
        </View>
        <View className="mt-2.5">
          <StatusTag status={verdict.status} glyph={statusVisual(verdict.status).glyph} accessibilityLabel={verdict.word}>
            <TagText>{verdict.word}</TagText>
          </StatusTag>
        </View>
      </Pressable>
      {open ? (
        <Animated.View entering={FadeIn.duration(200)} className="mx-4 mb-3.5 rounded-[10px] border border-ink-warm/10 bg-surface-warm px-3.5 py-3">
          <Text className="text-[13.5px] leading-[21px] font-medium text-ink-warm">{claim.note}</Text>
          {claim.source ? <Text className="mt-2 text-[11px] leading-[15px] text-ink-warm/60">{claim.source}</Text> : null}
        </Animated.View>
      ) : null}
    </View>
  )
}

export function Claimcheck({ component }: { component: ComponentOf<'claimcheck'> }) {
  const opened = initiallyOpenClaims(component)
  return (
    <View>
      <BrickHeader>{component.header}</BrickHeader>
      {component.refusal ? (
        <Refusal text={component.refusal} />
      ) : component.claims.length === 0 ? (
        <EmptyLine text={NO_CLAIMS} />
      ) : (
        <View className="rounded-[12px] border-[1.5px] border-ink-warm bg-paper shadow-[4px_4px_0_var(--color-gold)]">
          {component.claims.map((claim, i) => (
            <ClaimRow key={i} claim={claim} first={i === 0} defaultOpen={opened[i]} />
          ))}
        </View>
      )}
    </View>
  )
}
