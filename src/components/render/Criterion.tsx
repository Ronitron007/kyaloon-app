import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { brickKey, criterionParts } from '../../lib/render/bricks'
import type { ProjectedCriterion, UniversalId } from '../../lib/render/contract/projected-page-schema'
import { UNIVERSAL_NAME, UNIVERSAL_QUESTION } from '../../lib/render/questions'
import { Meter } from './Meter'
import { RenderComponent } from './RenderComponent'

export function CriterionHead({ universal, index, aside }: { universal: UniversalId; index?: number; aside?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-x-3">
      {index !== undefined ? (
        <Text
          className="w-[26px] self-start font-bulletin font-semibold tabular-nums text-[17px] leading-[21px] text-score-red-ink/55"
          importantForAccessibility="no"
          accessibilityElementsHidden
        >
          {index}
        </Text>
      ) : null}
      <Text
        accessibilityRole="header"
        accessibilityLabel={`${UNIVERSAL_NAME[universal]}. ${UNIVERSAL_QUESTION[universal]}`}
        className="min-w-0 flex-1 font-bulletin font-extrabold text-[17px] leading-[21px] tracking-[-0.25px] text-ink-warm"
      >
        {UNIVERSAL_QUESTION[universal]}
      </Text>
      {aside ? <View className="shrink-0">{aside}</View> : null}
    </View>
  )
}

export function CriterionBlock({ criterion, index, first = false }: { criterion: ProjectedCriterion; index: number; first?: boolean }) {
  const { meter, body } = criterionParts(criterion)
  return (
    <View className={first ? 'mt-[34px]' : 'mt-[52px]'}>
      <View className="absolute -left-[1.5px] -top-[30px] h-[30px] justify-center rounded-t-[10px] border-[1.5px] border-b-0 border-ink-warm bg-brand px-4" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text numberOfLines={1} className="text-[12.5px] font-semibold tracking-[0.12px] text-cream">
          {UNIVERSAL_NAME[criterion.universal]}
        </Text>
      </View>
      <View className="rounded-b-[14px] rounded-tr-[14px] border-[1.5px] border-ink-warm bg-paper px-4 pb-5 pt-[18px] shadow-[4px_4px_0_var(--color-gold)]">
        <CriterionHead universal={criterion.universal} index={index} aside={meter ? <Meter component={meter} /> : undefined} />
        {body.length > 0 ? (
          <View className="mt-5 gap-6">
            {body.map((component, i) => (
              <RenderComponent key={brickKey(component, i)} component={component} />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  )
}
