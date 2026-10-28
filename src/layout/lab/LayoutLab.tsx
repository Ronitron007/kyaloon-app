import { useMemo, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Button } from 'heroui-native'
import { Renderer } from '@openuidev/react-lang'
import { jsonToOpenUI } from '@openuidev/lang-core'
import { ProjectedPageSchema } from '../schema'
import fixture from '../fixtures/magnesium-v1.json'
import { ProjectedPageView, RenderComponent, UNIVERSAL_TITLE, pickedComponents, type ComponentPick } from '../RenderComponent'
import { layoutLibrary, PageStore } from '../openui/library'
import { pageToElement } from '../openui/spec'

const PRODUCT_ID = 'demo-magnesium'
const page = ProjectedPageSchema.parse(fixture)

const DOSE_CHECK_PICKS: ComponentPick[] = [
  { universal: 'dosage', component_id: 'meter' },
  { universal: 'dosage', component_id: 'elemental_dose_axis' },
  { universal: 'safety_interactions', component_id: 'ul_gate' },
]

const DOSE_CHECK_LANG = [
  'root = Card("Is this dose safe for you?", [intro, dose, limit])',
  'intro = Line("Here is what the label gives you each day.")',
  `dose = Fact("${PRODUCT_ID}", "dosage", "elemental_dose_axis")`,
  `limit = Fact("${PRODUCT_ID}", "safety_interactions", "ul_gate")`,
].join('\n')

export const DEFAULT_TAB: Tab = 'drawer_registry'
export type Tab = 'drawer_registry' | 'drawer_openui' | 'chat_picks' | 'chat_openui'

const TABS: { id: Tab; label: string }[] = [
  { id: 'drawer_registry', label: 'Drawer · registry' },
  { id: 'drawer_openui', label: 'Drawer · OpenUI' },
  { id: 'chat_picks', label: 'Chat · picks' },
  { id: 'chat_openui', label: 'Chat · OpenUI' },
]

function PicksCard({ picks }: { picks: ComponentPick[] }) {
  return (
    <View className="gap-3 rounded-2xl bg-surface p-4">
      <Text className="text-base font-bold text-foreground">Is this dose safe for you?</Text>
      {pickedComponents(page, picks).map(({ universal, component }) => (
        <View key={`${universal}/${component.id}`} className="gap-1">
          <Text className="text-xs text-muted">{UNIVERSAL_TITLE[universal]}</Text>
          <RenderComponent component={component} />
        </View>
      ))}
    </View>
  )
}

export default function LayoutLab({ initialTab = DEFAULT_TAB }: { initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const pageLang = useMemo(() => jsonToOpenUI(pageToElement(page), layoutLibrary), [])
  const store = useMemo(() => ({ [PRODUCT_ID]: page }), [])
  return (
    <View className="flex-1 bg-background pt-16">
      <View className="flex-row flex-wrap gap-2 px-4 pb-3">
        {TABS.map(t => (
          <Button key={t.id} size="sm" variant={tab === t.id ? 'primary' : 'secondary'} onPress={() => setTab(t.id)}>
            <Button.Label>{t.label}</Button.Label>
          </Button>
        ))}
      </View>
      <ScrollView contentContainerClassName="p-4 pb-24">
        {tab === 'drawer_registry' ? <ProjectedPageView page={page} /> : null}
        {tab === 'drawer_openui' ? <Renderer response={pageLang} library={layoutLibrary} /> : null}
        {tab === 'chat_picks' ? <PicksCard picks={DOSE_CHECK_PICKS} /> : null}
        {tab === 'chat_openui' ? (
          <PageStore.Provider value={store}>
            <Renderer response={DOSE_CHECK_LANG} library={layoutLibrary} />
          </PageStore.Provider>
        ) : null}
      </ScrollView>
    </View>
  )
}
