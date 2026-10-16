import { afterEach, describe, expect, it, vi } from 'vitest'
import { askKey } from './agent-ui-model'
import { pressHandlers, sheetMotion } from './agent-ui-trace'

const KEY = askKey('chat-a', 'toolu_pay')

afterEach(() => {
  Reflect.deleteProperty(globalThis, '__DEV__')
  vi.restoreAllMocks()
})

describe('the Debug touch trace of the ask buttons and the ask sheet (round-2 item 11)', () => {
  it('in a Debug build, a button logs press_in and press with the time, and the press still dispatches', () => {
    Reflect.set(globalThis, '__DEV__', true)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_123)
    const pressed: string[] = []
    const handlers = pressHandlers('sheet', KEY, 'paid', () => pressed.push('dispatch'))
    handlers.onPressIn?.()
    handlers.onPress()
    expect({ logs: info.mock.calls, pressed }).toEqual({
      logs: [
        ['agent_ui.press_in', { where: 'sheet', key: KEY, choice: 'paid', at: 1_760_000_000_123 }],
        ['agent_ui.press', { where: 'sheet', key: KEY, choice: 'paid', at: 1_760_000_000_123 }],
      ],
      pressed: ['dispatch'],
    })
  })

  it('in a Debug build, the sheet logs each gorhom animation and index change with the time', () => {
    Reflect.set(globalThis, '__DEV__', true)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_456)
    const motion = sheetMotion()
    motion.onAnimate?.(-1, 0)
    motion.onChange?.(0)
    expect(info.mock.calls).toEqual([
      ['agent_ui.sheet_animate', { fromIndex: -1, toIndex: 0, at: 1_760_000_000_456 }],
      ['agent_ui.sheet_change', { index: 0, at: 1_760_000_000_456 }],
    ])
  })

  it('without __DEV__, a button gets only its press and the sheet gets no handler, so nothing logs', () => {
    const press = (): void => undefined
    expect({ handlers: pressHandlers('banner', KEY, 'resume', press), motion: sheetMotion() }).toEqual({ handlers: { onPress: press }, motion: {} })
  })
})
