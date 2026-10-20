import type { DockAction, ReturnAction, ReturnSlot, SlotKey } from './agent-ui-dock'
import type { AskKey, Choice } from './agent-ui-model'

export type TraceChoice = Choice | Exclude<DockAction['kind'], 'choose'> | ReturnAction['kind'] | 'minimise'

export interface PressHandlers {
  readonly onPress: () => void
  readonly onPressIn?: () => void
}

export interface SheetMotion {
  readonly onAnimate?: (fromIndex: number, toIndex: number) => void
  readonly onChange?: (index: number) => void
}

export function pressHandlers(where: 'sheet' | 'dock' | 'bar', key: AskKey | SlotKey | ReturnSlot, choice: TraceChoice, press: () => void): PressHandlers {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return { onPress: press }
  return {
    onPressIn: () => console.info('agent_ui.press_in', { where, key, choice, at: Date.now() }),
    onPress: () => {
      console.info('agent_ui.press', { where, key, choice, at: Date.now() })
      press()
    },
  }
}

export function sheetMotion(): SheetMotion {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return {}
  return {
    onAnimate: (fromIndex, toIndex) => console.info('agent_ui.sheet_animate', { fromIndex, toIndex, at: Date.now() }),
    onChange: (index) => console.info('agent_ui.sheet_change', { index, at: Date.now() }),
  }
}

export interface TouchTrace {
  readonly onTouchStart?: () => void
}

export function sheetTouch(key: AskKey | null, live: boolean): TouchTrace {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return {}
  return { onTouchStart: () => console.info('agent_ui.sheet_touch', { key, live, at: Date.now() }) }
}

export function dockTouch(key: SlotKey, live: boolean): TouchTrace {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return {}
  return { onTouchStart: () => console.info('agent_ui.dock_touch', { key, live, at: Date.now() }) }
}

export function traceSheetState(open: boolean, live: boolean, key: AskKey | null): void {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return
  console.info('agent_ui.sheet_state', { open, live, key, at: Date.now() })
}
