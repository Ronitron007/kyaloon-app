import { createContext, useContext } from 'react'
import { Text, View } from 'react-native'
import { createLibrary, defineComponent } from '@openuidev/react-lang'
import { ProjectedComponentSchema, type ProjectedPage } from '../schema'
import { RenderComponent, UNIVERSAL_TITLE } from '../RenderComponent'
import { BASE_SPECS, KIND_SPECS } from './spec'

export const PageStore = createContext<Record<string, ProjectedPage>>({})

function KindComponent({ props }: { props: { data: Record<string, unknown> } }) {
  const parsed = ProjectedComponentSchema.safeParse(props.data)
  if (!parsed.success) return <Text className="text-xs text-danger">Component data failed its schema</Text>
  return <RenderComponent component={parsed.data} />
}

function FactView({ productId, universal, componentId }: { productId: string; universal: keyof typeof UNIVERSAL_TITLE; componentId: string }) {
  const pages = useContext(PageStore)
  const component = pages[productId]?.criteria.find(c => c.universal === universal)?.components.find(c => c.id === componentId)
  if (!component) return null
  return (
    <View className="gap-1">
      <Text className="text-xs text-muted">{UNIVERSAL_TITLE[universal]}</Text>
      <RenderComponent component={component} />
    </View>
  )
}

export const layoutLibrary = createLibrary({
  root: 'Page',
  components: [
    defineComponent({
      ...BASE_SPECS.Page,
      component: ({ props, renderNode }) => (
        <View className="gap-5">
          <Text className="text-base text-foreground">{props.oneLiner}</Text>
          {props.cost ? renderNode(props.cost) : null}
          {renderNode(props.sections)}
        </View>
      ),
    }),
    defineComponent({
      ...BASE_SPECS.Section,
      component: ({ props, renderNode }) => (
        <View className="gap-3">
          <Text className="text-lg font-bold text-foreground">{UNIVERSAL_TITLE[props.universal]}</Text>
          {renderNode(props.items)}
        </View>
      ),
    }),
    defineComponent({
      ...BASE_SPECS.Card,
      component: ({ props, renderNode }) => (
        <View className="gap-3 rounded-2xl bg-surface p-4">
          <Text className="text-base font-bold text-foreground">{props.title}</Text>
          {renderNode(props.items)}
        </View>
      ),
    }),
    defineComponent({ ...BASE_SPECS.Line, component: ({ props }) => <Text className="text-sm text-foreground">{props.text}</Text> }),
    defineComponent({ ...BASE_SPECS.Fact, component: ({ props }) => <FactView {...props} /> }),
    ...KIND_SPECS.map(spec => defineComponent({ ...spec, component: KindComponent })),
  ],
})
