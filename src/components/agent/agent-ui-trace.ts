import type { AskKey, Choice } from './agent-ui-model'

export interface PressHandlers {
  readonly onPress: () => void
  readonly onPressIn?: () => void
}

export interface SheetMotion {
  readonly onAnimate?: (fromIndex: number, toIndex: number) => void
  readonly onChange?: (index: number) => void
}

export function pressHandlers(where: 'sheet' | 'banner', key: AskKey, choice: Choice, press: () => void): PressHandlers {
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
