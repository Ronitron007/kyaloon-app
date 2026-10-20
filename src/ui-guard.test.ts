import { describe, expect, it } from 'vitest'
import layout from '../app/_layout.tsx?raw'
import callback from '../app/auth/callback.tsx?raw'
import taskRoute from '../app/task/[id].tsx?raw'
import signIn from '../app/sign-in.tsx?raw'
import chatHeader from './components/chat/ChatHeader.tsx?raw'
import chatMarkdown from './components/chat/ChatMarkdown.tsx?raw'
import chatScreen from './components/chat/ChatScreen.tsx?raw'
import scrollToEndButton from './components/chat/ScrollToEndButton.tsx?raw'
import chatComposer from './components/chat/composer/ChatComposer.tsx?raw'
import mentionPickList from './components/chat/composer/MentionPickList.tsx?raw'
import historyDrawer from './components/chat/HistoryDrawer.tsx?raw'
import chatIcons from './components/icons/ChatIcons.tsx?raw'
import agentAskSurface from './components/agent/AgentAskSurface.tsx?raw'
import agentBrowserLayer from './components/agent/AgentBrowserLayer.tsx?raw'
import agentDock from './components/agent/AgentDock.tsx?raw'
import pageReturnBar from './components/agent/PageReturnBar.tsx?raw'
import agentUiProvider from './components/agent/AgentUiProvider.tsx?raw'
import runScreen from './components/agent/RunScreen.tsx?raw'
import startCard from './components/agent/StartCard.tsx?raw'
import productSheet from './components/chat/ProductSheet.tsx?raw'
import toolCards from './components/chat/ToolCards.tsx?raw'
import agentLab from './agent/lab/AgentLab.tsx?raw'
import userMessageText from './components/chat/UserMessageText.tsx?raw'

const MIGRATED: Array<{ file: string; source: string; styles: number }> = [
  { file: 'app/_layout.tsx', source: layout, styles: 1 },
  { file: 'app/sign-in.tsx', source: signIn, styles: 0 },
  { file: 'app/auth/callback.tsx', source: callback, styles: 0 },
  { file: 'src/components/chat/ChatScreen.tsx', source: chatScreen, styles: 2 },
  { file: 'src/components/chat/ScrollToEndButton.tsx', source: scrollToEndButton, styles: 0 },
  { file: 'src/components/chat/ToolCards.tsx', source: toolCards, styles: 0 },
  { file: 'src/components/chat/ChatMarkdown.tsx', source: chatMarkdown, styles: 0 },
  { file: 'src/components/chat/composer/ChatComposer.tsx', source: chatComposer, styles: 1 },
  { file: 'src/components/chat/composer/MentionPickList.tsx', source: mentionPickList, styles: 0 },
  { file: 'src/components/chat/UserMessageText.tsx', source: userMessageText, styles: 1 },
  { file: 'src/components/chat/ProductSheet.tsx', source: productSheet, styles: 0 },
  { file: 'src/components/chat/ChatHeader.tsx', source: chatHeader, styles: 0 },
  { file: 'src/components/chat/HistoryDrawer.tsx', source: historyDrawer, styles: 1 },
  { file: 'src/components/icons/ChatIcons.tsx', source: chatIcons, styles: 0 },
  { file: 'src/components/agent/AgentUiProvider.tsx', source: agentUiProvider, styles: 0 },
  { file: 'src/components/agent/AgentBrowserLayer.tsx', source: agentBrowserLayer, styles: 0 },
  { file: 'src/components/agent/AgentDock.tsx', source: agentDock, styles: 0 },
  { file: 'src/components/agent/PageReturnBar.tsx', source: pageReturnBar, styles: 0 },
  { file: 'src/components/agent/AgentAskSurface.tsx', source: agentAskSurface, styles: 0 },
  { file: 'src/components/agent/StartCard.tsx', source: startCard, styles: 0 },
  { file: 'src/components/agent/RunScreen.tsx', source: runScreen, styles: 0 },
  { file: 'app/task/[id].tsx', source: taskRoute, styles: 0 },
]

describe('04c UI guard', () => {
  for (const { file, source, styles } of MIGRATED) {
    it(`${file} uses kit components and theme classes`, () => {
      expect(source).not.toMatch(/\/theme['"]/)
      expect(source).not.toMatch(/\bcolors\./)
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(source).not.toMatch(/\bActivityIndicator\b/)
      expect(source).not.toMatch(/\bBottomSheetTextInput\b/)
      expect(source.match(/style=\{\{/g)?.length ?? 0).toBe(styles)
    })
  }
})

describe('the ask sheet source', () => {
  const askCard = agentAskSurface.slice(agentAskSurface.indexOf('function AskCard('), agentAskSurface.indexOf('function ignoreClose('))

  it('the ask sheet content is not one accessibility element, so VoiceOver reaches the card text and the choice buttons (W2)', () => {
    const content = agentAskSurface.slice(agentAskSurface.indexOf('<BottomSheet.Content'), agentAskSurface.indexOf('</BottomSheet.Content>'))
    expect(/\saccessible=\{false\}/.test(content.slice(0, content.indexOf('>\n')))).toBe(true)
  })

  it('the ask sheet closes a React Native keyboard each time it opens, so the keyboard does not cover the footer (N1)', () => {
    const askSheet = agentAskSurface.slice(agentAskSurface.indexOf('function AskSheet('), agentAskSurface.indexOf('function NoticeBlockView('))
    expect({
      imported: /import \{[^}]*\bKeyboard\b[^}]*\} from 'react-native'/.test(agentAskSurface),
      onOpen: /useEffect\(\(\) => \{\s*if \(sheet\.open\) Keyboard\.dismiss\(\)\s*\}, \[sheet\.open\]\)/.test(askSheet),
    }).toEqual({ imported: true, onOpen: true })
  })

  it('the ask card renders the pinned part after the scroll body and flashes the scroll indicators when it mounts (W1)', () => {
    const scrollEnd = askCard.indexOf('</ScrollView>')
    expect({ pinnedAfterScroll: scrollEnd >= 0 && askCard.indexOf('card.pinned') > scrollEnd, flash: /\.flashScrollIndicators\(\)/.test(askCard) }).toEqual({ pinnedAfterScroll: true, flash: true })
  })
})

describe('the See the page button source (PS-D6)', () => {
  const askCard = agentAskSurface.slice(agentAskSurface.indexOf('function AskCard('), agentAskSurface.indexOf('function ignoreClose('))

  it('the ask card shows See the page above its scroll body, off while the card is not live, and the button only minimises its own ask', () => {
    const button = askCard.indexOf('PAGE_SWITCH_COPY.see_page')
    expect({
      above: button >= 0 && button < askCard.indexOf('<ScrollView ref'),
      guarded: /\{card\.minimise \? \(/.test(askCard),
      off: /isDisabled=\{!card\.live\}/.test(askCard.slice(askCard.indexOf('card.minimise'), button)),
      sends: /pressHandlers\('sheet', card\.key, 'minimise', \(\) => dispatch\(\{ type: 'ask_minimised', key: card\.key \}\)\)/.test(askCard),
    }).toEqual({ above: true, guarded: true, off: true, sends: true })
  })
})

describe('the run screen source', () => {
  it('the Watch target builds its tap with watchTapOf and sends watch_tapped, so the tested tap rule is the rule on the screen (N6, CC-D4)', () => {
    expect(runScreen).toMatch(/watchTapOf\(Gesture\.Tap\(\), enabled, \(\) => dispatch\(\{ type: 'watch_tapped' \}\)\)/)
  })

  it('the run screen is bare: a full-screen Watch target while the page shows, and no status, step or button over the page (CC-D3)', () => {
    const target = runScreen.slice(runScreen.indexOf('export function WatchTarget('), runScreen.indexOf('function RunStatus('))
    const screen = runScreen.slice(runScreen.indexOf('export function RunScreen('))
    expect({
      fill: /<View collapsable=\{false\} accessible=\{false\} className="absolute inset-0" \/>/.test(target),
      bare: /\{target\?\.shown \? <WatchTarget enabled=\{target\.enabled\} \/> : <RunEnd chatId=\{chatId\} \/>\}/.test(screen),
    }).toEqual({ fill: true, bare: true })
  })
})

describe('the return bar source (CC-D7)', () => {
  it('the return bar sits in the KeyboardStickyView right above the composer, so it never scrolls away', () => {
    const sticky = chatScreen.slice(chatScreen.indexOf('<KeyboardStickyView'), chatScreen.indexOf('</KeyboardStickyView>'))
    expect(/<PageReturnBar activeChatId=\{activeChatId\} \/>\s*<ChatComposer/.test(sticky)).toBe(true)
  })

  it('the bar sends its button actions to the model, page_shown or ask_restored, so the store opens the page, and it takes no opener and does not switch the chat (PS-D5, PS-D8)', () => {
    expect({
      dispatch: /pressHandlers\('bar', view\.slot, button\.action\.kind, \(\) => dispatch\(returnActionOf\(button\.action\)\)\)/.test(pageReturnBar),
      opener: /onOpen|openRun/.test(pageReturnBar),
      chat: /openRun/.test(chatScreen),
      switch: /switchConversation|openChat/.test(pageReturnBar),
      keyed: /<View key=\{view\.slot\}/.test(pageReturnBar),
    }).toEqual({ dispatch: true, opener: false, chat: false, switch: false, keyed: true })
  })

  it('the bar puts two buttons under its line, so Show the page and Answer never squeeze the line to one letter wide (lab run 2026-10-20)', () => {
    const stacked = /const STACKED_BAR = '([^']*)'/.exec(pageReturnBar)?.[1] ?? ''
    expect({
      picks: /className=\{view\.buttons\.length > 1 \? STACKED_BAR : INLINE_BAR\}/.test(pageReturnBar),
      row: stacked.split(' ').includes('flex-row'),
      styled: stacked.length > 0,
    }).toEqual({ picks: true, row: false, styled: true })
  })

  it('the closed Start card says Show the page, like the return bar', () => {
    expect({ open: /RETURN_COPY\.open/.test(startCard), watch: /START_CARD_COPY\.watch/.test(startCard) }).toEqual({ open: true, watch: false })
  })
})

describe('the agent lab source (CC open question 3)', () => {
  it('the lab panel shows the return bar for the lab active chat, and the lab store maps openRun to route_focused and backToChat to route_blurred, so Show the page and Back to chat move the lab route, not the real one (D3, PS-D3)', () => {
    const panel = agentLab.slice(agentLab.indexOf('function LabNode22Panel('), agentLab.indexOf('function LabWatchTarget('))
    const store = agentLab.slice(agentLab.indexOf('function labStore('), agentLab.indexOf('function LabNode22Panel('))
    expect({
      bar: /<PageReturnBar activeChatId=\{activeChatId\} \/>/.test(panel),
      open: /openRun: \(chatId\) => \{\s*write\(`openRun \$\{chatId\}`\)\s*route\(\{ type: 'route_focused', chatId \}\)/.test(store),
      back: /backToChat: \(\) => \{[^}]*route\(\{ type: 'route_blurred', chatId: LAB_CHAT_ID \}\)/.test(store),
      later: /const route = \(action: UiAction\) => queueMicrotask\(\(\) => store\.dispatch\(action\)\)/.test(store),
    }).toEqual({ bar: true, open: true, back: true, later: true })
  })

  it('the lab knows a second chat, sends its active chat to the store, and Open chat makes that chat active, so the bar and the sheet can show an ask of another chat (PS check 5)', () => {
    expect({
      known: /const LAB_CHAT_IDS = \[LAB_CHAT_ID, LAB_OTHER_CHAT_ID\]/.test(agentLab) && /store\.setChats\(LAB_CHAT_IDS, LAB_CHAT_ID\)/.test(agentLab),
      active: /store\?\.setChats\(LAB_CHAT_IDS, activeChatId\)\s*\}, \[store, activeChatId\]\)/.test(agentLab),
      openChat: /const openLabChat = useCallback\(\s*\(chatId: string\) => \{\s*write\(`openChat \$\{chatId\}`\)\s*setActiveChatId\(chatId\)/.test(agentLab),
    }).toEqual({ known: true, active: true, openChat: true })
  })

  it('the lab maps Back to chat to route_blurred, and puts its Watch target over the whole lab only while the page shows in Watch, so the lab controls stay reachable when the page hides', () => {
    const target = agentLab.slice(agentLab.indexOf('function LabWatchTarget('), agentLab.indexOf('export default function AgentLab('))
    expect({
      back: /const labBack = useCallback\(\(\) => store\?\.dispatch\(\{ type: 'route_blurred', chatId: LAB_CHAT_ID \}\), \[store\]\)/.test(agentLab) && /<AgentBrowserLayer [^>]*onBack=\{labBack\}/.test(agentLab),
      watchOnly: /presentationOf\(state\)\.kind !== 'watch'\) return null/.test(target),
      afterControls: agentLab.indexOf('<LabWatchTarget />') > agentLab.indexOf('Ledger of'),
    }).toEqual({ back: true, watchOnly: true, afterControls: true })
  })
})
