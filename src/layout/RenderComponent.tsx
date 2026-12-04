import { Text, View } from 'react-native'
import { Bands, Beadset, Chain, Claimcheck, Cost, Gate, Meter, Notes, Repeat, Split } from './bricks'
import type { ProjectedComponent, ProjectedPage, UniversalId } from './schema'

export function RenderComponent({ component }: { component: ProjectedComponent }) {
  switch (component.kind) {
    case 'meter': return <Meter component={component} />
    case 'beadset': return <Beadset component={component} />
    case 'notes': return <Notes component={component} />
    case 'split': return <Split component={component} />
    case 'bands': return <Bands component={component} />
    case 'chain': return <Chain component={component} />
    case 'claimcheck': return <Claimcheck component={component} />
    case 'gate': return <Gate component={component} />
    case 'cost': return <Cost component={component} />
    case 'repeat': return <Repeat component={component} renderChild={child => <RenderComponent component={child} />} />
    default: {
      const unknown: never = component
      void unknown
      return null
    }
  }
}

export const UNIVERSAL_TITLE: Record<UniversalId, string> = {
  dosage: 'Dose',
  form: 'Form',
  formulation_cofactors: 'Formulation',
  additive_profile: 'Additives',
  safety_interactions: 'Safety',
  communication: 'Label claims',
}

export function ProjectedPageView({ page }: { page: ProjectedPage }) {
  return (
    <View className="gap-5">
      <Text className="text-base text-foreground">{page.score_one_liner}</Text>
      {page.cost ? <RenderComponent component={page.cost} /> : null}
      {page.criteria.map(criterion => (
        <View key={criterion.universal} className="gap-3">
          <Text className="text-lg font-bold text-foreground">{UNIVERSAL_TITLE[criterion.universal]}</Text>
          {criterion.components.map(component => <RenderComponent key={component.id} component={component} />)}
        </View>
      ))}
    </View>
  )
}

export type ComponentPick = { universal: UniversalId; component_id: string }

export function pickedComponents(page: ProjectedPage, picks: ComponentPick[]): { universal: UniversalId; component: ProjectedComponent }[] {
  return picks.flatMap(pick => {
    const criterion = page.criteria.find(c => c.universal === pick.universal)
    const component = criterion?.components.find(c => c.id === pick.component_id)
    return component ? [{ universal: pick.universal, component }] : []
  })
}
