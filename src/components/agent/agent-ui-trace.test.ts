import { afterEach, describe, expect, it, vi } from 'vitest'
import { askKey } from './agent-ui-model'
import { bannerTouch, pressHandlers, sheetMotion, sheetTouch, traceSheetState } from './agent-ui-trace'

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

describe('the Debug trace of a touch on the sheet and of the sheet state (A3-4, B3-6)', () => {
  it('in a Debug build, a touch on the sheet logs the card key, live and the time, also for an inert card', () => {
    Reflect.set(globalThis, '__DEV__', true)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_789)
    sheetTouch(KEY, false).onTouchStart?.()
    sheetTouch(null, true).onTouchStart?.()
    expect(info.mock.calls).toEqual([
      ['agent_ui.sheet_touch', { key: KEY, live: false, at: 1_760_000_000_789 }],
      ['agent_ui.sheet_touch', { key: null, live: true, at: 1_760_000_000_789 }],
    ])
  })

  it('in a Debug build, each sheet state logs open, live and the card key with the time', () => {
    Reflect.set(globalThis, '__DEV__', true)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_321)
    traceSheetState(true, false, KEY)
    traceSheetState(false, false, null)
    expect(info.mock.calls).toEqual([
      ['agent_ui.sheet_state', { open: true, live: false, key: KEY, at: 1_760_000_000_321 }],
      ['agent_ui.sheet_state', { open: false, live: false, key: null, at: 1_760_000_000_321 }],
    ])
  })

  it('without __DEV__, the sheet gets no touch handler and a state change logs nothing', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const touch = sheetTouch(KEY, true)
    traceSheetState(true, true, KEY)
    expect({ touch, logs: info.mock.calls }).toEqual({ touch: {}, logs: [] })
  })
})

describe('the Debug trace of a touch on the take-over banner (N3)', () => {
  it('in a Debug build, a touch on the banner logs the banner key, live and the time, also for the free banner and an inert banner', () => {
    Reflect.set(globalThis, '__DEV__', true)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_654)
    bannerTouch(KEY, false).onTouchStart?.()
    bannerTouch('free', true).onTouchStart?.()
    expect(info.mock.calls).toEqual([
      ['agent_ui.banner_touch', { key: KEY, live: false, at: 1_760_000_000_654 }],
      ['agent_ui.banner_touch', { key: 'free', live: true, at: 1_760_000_000_654 }],
    ])
  })

  it('in a Debug build, the free banner button logs press_in and press with the free key, and the press still dispatches', () => {
    Reflect.set(globalThis, '__DEV__', true)
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_987)
    const pressed: string[] = []
    const handlers = pressHandlers('banner', 'free', 'free_resume', () => pressed.push('dispatch'))
    handlers.onPressIn?.()
    handlers.onPress()
    expect({ logs: info.mock.calls, pressed }).toEqual({
      logs: [
        ['agent_ui.press_in', { where: 'banner', key: 'free', choice: 'free_resume', at: 1_760_000_000_987 }],
        ['agent_ui.press', { where: 'banner', key: 'free', choice: 'free_resume', at: 1_760_000_000_987 }],
      ],
      pressed: ['dispatch'],
    })
  })

  it('without __DEV__, the banner gets no touch handler and the free button gets only its press, so nothing logs', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const press = (): void => undefined
    expect({ touch: bannerTouch('free', true), handlers: pressHandlers('banner', 'free', 'free_resume', press), logs: info.mock.calls }).toEqual({ touch: {}, handlers: { onPress: press }, logs: [] })
  })
})
