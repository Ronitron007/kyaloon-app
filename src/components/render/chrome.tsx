import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { twMerge } from 'tailwind-merge'
import { UNCOLORED_NOTE } from '../../lib/render/bricks'

export function BrickHeader({ children, quiet = false, leading, className = '' }: { children: ReactNode; quiet?: boolean; leading?: ReactNode; className?: string }) {
  const text = (
    <Text
      accessibilityRole="header"
      className={twMerge(
        `font-bulletin italic font-bold tracking-[-0.2px] text-brand ${quiet ? 'text-[15px] leading-[19px] mb-2' : 'text-[18px] leading-[23px] mb-3'}`,
        leading ? 'mb-0' : '',
        leading ? '' : className,
      )}
    >
      {children}
    </Text>
  )
  if (!leading) return text
  return (
    <View className={twMerge(`flex-row items-center gap-2 ${quiet ? 'mb-2' : 'mb-3'}`, className)}>
      {leading}
      {text}
    </View>
  )
}

export function Refusal({ text }: { text: string }) {
  return (
    <View className="border-t border-dashed border-border pt-2">
      <Text className="text-[13px] leading-[18px] text-muted">{text}</Text>
    </View>
  )
}

export function EmptyLine({ text }: { text: string }) {
  return <Text className="text-[13px] leading-[18px] text-muted">{text}</Text>
}

export function Footnote({ children }: { children: ReactNode }) {
  return (
    <View className="mt-1.5 border-t border-dotted border-ink-warm/25 pt-1.5">
      <Text className="text-[11px] leading-[16px] text-muted-soft">
        <Text className="font-bold text-score-red">{'* '}</Text>
        {children}
      </Text>
    </View>
  )
}

export function UncoloredNote() {
  return <Footnote>{UNCOLORED_NOTE}</Footnote>
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <View className={`h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/[0.06] ${open ? 'rotate-90' : 'rotate-0'}`}>
      <Text className="text-[14px] font-bold leading-[16px] text-brand">›</Text>
    </View>
  )
}

export function Disclosure({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      className="mt-3 flex-row items-center gap-2.5 border-t border-ink-warm/[0.12] py-[9px]"
    >
      <Text className="flex-1 text-[13px] font-semibold text-brand">{label}</Text>
      <Chevron open={open} />
    </Pressable>
  )
}

export function FactsLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <Text className={twMerge('font-bulletin italic font-semibold text-[13.5px] leading-[17px] text-brand', className)}>{children}</Text>
}
