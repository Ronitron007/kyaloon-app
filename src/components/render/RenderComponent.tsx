import type { ReactElement } from 'react'
import type { ComponentOf, ProjectedComponent } from '../../lib/render/contract/projected-page-schema'
import { canRender } from '../../lib/render/kinds'
import { Bands } from './Bands'
import { Beadset } from './Beadset'
import { Chain } from './Chain'
import { Claimcheck } from './Claimcheck'
import { Cost } from './Cost'
import { Gate } from './Gate'
import { Meter } from './Meter'
import { Notes } from './Notes'
import { Repeat } from './Repeat'
import { Split } from './Split'

type Kind = ProjectedComponent['kind']
type ByKind = { [K in Kind]: ComponentOf<K> }

const PIECES: { [K in Kind]: (component: ByKind[K]) => ReactElement } = {
  meter: (c) => <Meter component={c} />,
  beadset: (c) => <Beadset component={c} />,
  notes: (c) => <Notes component={c} />,
  split: (c) => <Split component={c} />,
  bands: (c) => <Bands component={c} />,
  chain: (c) => <Chain component={c} />,
  claimcheck: (c) => <Claimcheck component={c} />,
  gate: (c) => <Gate component={c} />,
  repeat: (c) => <Repeat component={c} />,
  cost: (c) => <Cost component={c} />,
}

function draw<K extends Kind>(kind: K, component: ByKind[K]): ReactElement {
  return PIECES[kind](component)
}

export function RenderComponent({ component }: { component: ProjectedComponent }) {
  if (!canRender(component.kind)) return null
  return draw(component.kind, component)
}
