import { memo, useCallback, type ReactElement } from 'react'
import { Text, View } from 'react-native'
import { Button, Card, Separator, Spinner } from 'heroui-native'
import { RETURN_COPY, START_CARD_COPY, startFailureCopy } from './agent-ui-copy'
import { openRun } from './agent-routes'
import type { AgentUiState, DecodedStart } from './agent-ui-model'
import { busyLineOf, closedLineOf, startCardFor, startDeadlineOf, startFactsOf, type ClosedStartCard } from './agent-ui-view'
import { FactRows } from './AgentAskSurface'
import { useAgentUiDispatch, useAgentUiSelector } from './AgentUiProvider'
import { sameData } from './same-data'

function StartCardClosed({ card, chatId }: { readonly card: ClosedStartCard; readonly chatId: string }): ReactElement {
  return (
    <Card className="mt-2">
      <Card.Header>
        <Card.Title>{START_CARD_COPY.title}</Card.Title>
      </Card.Header>
      <Card.Body>
        <Text className="text-base text-muted">{closedLineOf(card)}</Text>
      </Card.Body>
      {card.kind === 'closed' && card.canWatch ? (
        <Card.Footer className="pt-3">
          <Button variant="secondary" onPress={() => openRun(chatId)}>
            <Button.Label>{RETURN_COPY.open}</Button.Label>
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

export const StartCard = memo(function StartCard({ chatId, toolUseId, decoded }: StartCardProps): ReactElement {
  const select = useCallback((state: AgentUiState) => startCardFor(state, chatId, toolUseId, decoded), [chatId, toolUseId, decoded])
  const card = useAgentUiSelector(select, sameData) ?? startCardFor(null, chatId, toolUseId, decoded)
  const dispatch = useAgentUiDispatch()
  if (card.kind !== 'open') return <StartCardClosed card={card} chatId={chatId} />
  const deadline = startDeadlineOf(card.task)
  return (
    <Card className="mt-2">
      <Card.Header>
        <Card.Title>{START_CARD_COPY.title}</Card.Title>
      </Card.Header>
      <Card.Body className="gap-3">
        <FactRows rows={startFactsOf(card.task)} />
        <Separator />
        {deadline === null ? null : <Text className="text-sm text-muted">{deadline}</Text>}
        {card.busy === null ? null : (
          <View className="flex-row items-center gap-2">
            {card.busy === 'consent' ? null : <Spinner size="sm" />}
            <Text className="text-base text-foreground">{busyLineOf(card.busy)}</Text>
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
})
