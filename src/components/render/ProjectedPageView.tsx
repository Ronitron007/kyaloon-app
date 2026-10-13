import { Text, View } from 'react-native'
import { adjustmentPoints, pageSections, type PageSection } from '../../lib/render/bricks'
import type { ProjectedPage } from '../../lib/render/contract/projected-page-schema'
import { groupTint, type TagDictEntry, type TagGroup, type TagTint } from '../../lib/render/tags'
import { Cost } from './Cost'
import { CriterionBlock } from './Criterion'

const TAG_TINT: Record<TagTint, { chip: string; text: string }> = {
  brand: { chip: 'border-brand/20 bg-brand-lighter', text: 'text-brand' },
  amber: { chip: 'border-amber-200 bg-amber-50', text: 'text-amber-900' },
  stone: { chip: 'border-stone-200 bg-stone-100', text: 'text-stone-700' },
}

function Tags({ groups }: { groups: TagGroup[] }) {
  return (
    <View className="gap-2">
      {groups.map((group) => (
        <View key={group.group} className="flex-row items-center gap-3">
          <Text className="w-20 text-[14px] text-muted">{group.label}</Text>
          <View className="flex-1 flex-row flex-wrap gap-1.5">
            {group.entries.map((entry) => {
              const tint = TAG_TINT[groupTint(entry.group_name)]
              return (
                <View key={entry.slug} className={`rounded-full border px-2.5 py-0.5 ${tint.chip}`}>
                  <Text numberOfLines={1} className={`text-[11px] leading-[18px] font-medium ${tint.text}`}>
                    {entry.label}
                  </Text>
                </View>
              )
            })}
          </View>
        </View>
      ))}
    </View>
  )
}

function Section({ section }: { section: PageSection }) {
  switch (section.kind) {
    case 'score':
      return (
        <View className="pt-5">
          <View className="rounded-[14px] bg-brand px-[18px] py-4 shadow-[4px_4px_0_var(--color-gold)]">
            <Text className="font-bulletin font-semibold text-[17.5px] leading-[24px] tracking-[-0.09px] text-cream">{section.text}</Text>
          </View>
        </View>
      )
    case 'tags':
      return (
        <View className="pt-5">
          <Tags groups={section.groups} />
        </View>
      )
    case 'criteria':
      return (
        <View className="pt-6">
          {section.criteria.map((criterion, i) => (
            <CriterionBlock key={criterion.universal} criterion={criterion} index={i + 1} first={i === 0} />
          ))}
        </View>
      )
    case 'adjustments':
      return (
        <View className="pt-5">
          <Text accessibilityRole="header" className="mb-3 text-[15px] font-bold tracking-[-0.2px] text-foreground">
            What moved the score
          </Text>
          <View className="gap-3 rounded-[14px] border-[1.5px] border-ink-warm bg-paper p-4 shadow-[4px_4px_0_var(--color-gold)]">
            {section.adjustments.map((a, i) => (
              <View key={i} className="flex-row items-start gap-3">
                <Text className={`mt-px shrink-0 text-[15px] font-bold tabular-nums ${a.sign > 0 ? 'text-score-green-ink' : 'text-score-red-ink'}`}>
                  {adjustmentPoints(a)}
                </Text>
                <Text className="flex-1 text-[14px] leading-[19px] text-ink-warm">{a.one_liner}</Text>
              </View>
            ))}
          </View>
        </View>
      )
    case 'cost':
      return (
        <View className="pt-5">
          <Cost component={section.cost} />
        </View>
      )
  }
}

export function ProjectedPageView({ page, tagDictionary = [] }: { page: ProjectedPage; tagDictionary?: TagDictEntry[] }) {
  return (
    <View>
      {pageSections(page, tagDictionary).map((section) => (
        <Section key={section.kind} section={section} />
      ))}
    </View>
  )
}
