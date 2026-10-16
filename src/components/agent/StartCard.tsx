import { useMemo, type ReactElement } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { Button, Card, Separator, Spinner } from 'heroui-native'
import { START_CARD_COPY, startFailureCopy } from './agent-ui-copy'
import { UNAVAILABLE_CARD, startCardOf, type DecodedStart, type StartCardView } from './agent-ui-model'
import { startDeadlineOf, startFactsOf } from './agent-ui-view'
import { FactRows } from './AgentAskSurface'
import { useAgentUiDispatch, useAgentUiState } from './AgentUiProvider'

type OpenCard = Extract<StartCardView, { readonly kind: 'open' }>
type ClosedCard = Exclude<StartCardView, { readonly kind: 'open' }>

const BUSY_COPY: { readonly [B in NonNullable<OpenCard['busy']>]: string } = {
  starting: START_CARD_COPY.starting,
  cancelling: START_CARD_COPY.cancelling,
  consent: START_CARD_COPY.consent,
}

const OUTCOME_COPY: { readonly [O in Extract<ClosedCard, { readonly kind: 'closed' }>['outcome']]: string } = {
  started: START_CARD_COPY.started,
  cancelled: START_CARD_COPY.cancelled,
  gone: START_CARD_COPY.gone,
}

const UNAVAILABLE_COPY: { readonly [R in Extract<ClosedCard, { readonly kind: 'unavailable' }>['reason']]: string } = {
  no_agent: START_CARD_COPY.noAgent,
  halted: START_CARD_COPY.halted,
}

function closedLine(card: ClosedCard): string {
  switch (card.kind) {
    case 'unavailable':
      return UNAVAILABLE_COPY[card.reason]
    case 'waiting':
      return START_CARD_COPY.waiting
    case 'closed':
      return OUTCOME_COPY[card.outcome]
  }
}

function StartCardClosed({ card, chatId }: { readonly card: ClosedCard; readonly chatId: string }): ReactElement {
  return (
    <Card className="mt-2">
      <Card.Header>
        <Card.Title>{START_CARD_COPY.title}</Card.Title>
      </Card.Header>
      <Card.Body>
        <Text className="text-base text-muted">{closedLine(card)}</Text>
      </Card.Body>
      {card.kind === 'closed' && card.canWatch ? (
        <Card.Footer className="pt-3">
          <Button variant="secondary" onPress={() => router.push({ pathname: '/task/[id]', params: { id: chatId } })}>
            <Button.Label>{START_CARD_COPY.watch}</Button.Label>
          </Button>
        </Card.Footer>
      ) : null}
    </Card>
  )
}

export interface StartCardProps {
  readonly chatId: string
  readonly toolUseId: string
  readonly decoded: DecodedStart | null
}

export function StartCard({ chatId, toolUseId, decoded }: StartCardProps): ReactElement {
  const state = useAgentUiState()
  const dispatch = useAgentUiDispatch()
  const card = useMemo(() => (state === null ? UNAVAILABLE_CARD : startCardOf(state, chatId, toolUseId, decoded)), [state, chatId, toolUseId, decoded])
  if (card.kind !== 'open') return <StartCardClosed card={card} chatId={chatId} />
  const deadline = startDeadlineOf(card.task)
  return (
    <Card className="mt-2">
      <Card.Header>
        <Card.Title>{START_CARD_COPY.title}</Card.Title>
      </Card.Header>
      <Card.Body className="gap-3">
        <FactRows rows={startFactsOf(card.task, card.request)} />
        <Separator />
        {deadline === null ? null : <Text className="text-sm text-muted">{deadline}</Text>}
        {card.busy === null ? null : (
          <View className="flex-row items-center gap-2">
            {card.busy === 'consent' ? null : <Spinner size="sm" />}
            <Text className="text-base text-foreground">{BUSY_COPY[card.busy]}</Text>
          </View>
        )}
        {card.failure === null ? null : <Text className="text-base text-danger">{startFailureCopy(card.failure)}</Text>}
      </Card.Body>
      <Card.Footer className="flex-row gap-3 pt-3">
        <Button className="flex-1" isDisabled={!card.canStart} onPress={() => dispatch({ type: 'start_tapped', chatId, toolUseId })}>
          <Button.Label>{START_CARD_COPY.start}</Button.Label>
        </Button>
        <Button className="flex-1" variant="secondary" isDisabled={!card.canCancel} onPress={() => dispatch({ type: 'cancel_tapped', chatId, toolUseId })}>
          <Button.Label>{START_CARD_COPY.cancel}</Button.Label>
        </Button>
      </Card.Footer>
    </Card>
  )
}
