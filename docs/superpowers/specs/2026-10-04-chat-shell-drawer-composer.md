# Spec · Chat shell: header, history drawer, and composer · 2026-10-04

> **Owner request (2026-10-04).** Take the functions of the ChatGPT iOS chat screen (two screenshots). Change the layout: the history lives on the right side. When the chat is dirty, a New chat button shows on the right. Use the same icons. The send button is part of the composer, on its right side, and it is an icon, not the word "Send".
>
> **Owner rules that apply (specs 04b and 04c).** React Native only. HeroUI Native is the only component kit. Reuse what exists before you build. The app is light only.

## 1. Purpose and scope

### 1.1 Purpose

Give the chat screen the shape of a modern chat app: a clean header, a history drawer, and one composer field with the send icon inside it.

### 1.2 In scope

- The header: the chat title, a chat menu, a New chat button, and a History button.
- The history drawer on the right side, with a footer for New chat and the account menu.
- The composer: one rounded field with a round send button inside it, on the right.
- A draft for each chat, and a pencil mark in the history list for a chat with a draft.
- The icons, drawn to match the reference.

### 1.3 Out of scope

- Stop and the queue during a turn. Node 19 owns them (spec 04b section 1.3).
- Attachments (the "+" button) and voice input (the mic button). The app has no function for them.
- Search, rename, delete, and share for a chat. Projects.
- A settings screen. The gear opens a menu with the account and Sign out only.
- Dark mode (spec 04c R9).
- Changes to messages, tool cards, the pick list, or the transport.

## 2. Reference (owner screenshots, 2026-10-04)

| Part | ChatGPT iOS | Kyaloon (this spec) |
|---|---|---|
| History button | Top left. An icon with two lines, the lower line shorter. | Top right, because the history lives on the right. The same icon. |
| New chat | Top right. A square with a pencil, in a pill with the "…" button. Always shown. | Top right, in the pill with the History button. Shown only when the chat is dirty. |
| More ("…") | Top right, in the pill. | Top left. It holds the chat actions. |
| Title | Center. | Center. The chat title, or "Kyaloon" for a new chat. |
| Drawer | Slides in from the left and pushes the chat aside. | Slides in from the right and pushes the chat aside. |
| Drawer list | Recent chats. The open chat has a rounded highlight. "See all…" under the list. | The same. |
| Draft mark | A pencil next to a chat with an unsent draft. | The same. |
| Drawer footer | A filled "Chat" pill (new chat) at the outer edge, a round gear button at the inner edge. | The same, mirrored for the right side: the gear on the left, the "Chat" pill on the right. |
| Composer | One pill: "+", the field, a mic, and a round send or stop button on the right. | One pill: the field, and a round send button on the right. |
| Waiting text | "Working". | "Thinking…" (no change). |

## 3. Current state (main at `52c778a`)

- The header shows the word "Kyaloon" and 3 text buttons: New, History, and Sign out (`src/components/chat/ChatScreen.tsx`).
- History opens as a `ListGroup` under the header. It pushes the messages down.
- The composer field has its own border. A "Send" text button sits outside the field. An "End" button sits after it when the chat has messages (`src/components/chat/composer/ChatComposer.tsx`).
- The field keeps its text when the user opens another chat. The app has no drafts.
- The app has no icons. `react-native-svg` 15.15.5 is a direct dependency.
- `react-native-drawer-layout` 4.2.11 is in `node_modules`. `expo-router` 58.0.12 depends on it (`^4.2.2`).
- `ChatProvider` has `isHistoryOpen` and `toggleHistory`.

## 4. Requirements

### 4.1 Header

- R1. The header has 3 parts on one row: a left slot, a centered title, and a right pill. The title stays centered when the side parts change.
- R2. The title is the title of the open chat from `conversations`. A new chat, or a chat with no title, shows "Kyaloon" in the accent color. The title has one line and ends with "…" when it is too long.
- R3. The right pill holds the New chat button and the History button, in this order. The History button is always shown.
- R4. The New chat button shows only when the chat is dirty (R5). A tap calls `createConversation`.
- R5. The chat is dirty when the screen shows a saved chat (`activeChatId` is set) or the chat has at least one message.
- R6. The left slot holds the "…" button. It opens a kit `Menu` with "End chat". The button shows only when End chat is possible: the chat has messages, no turn streams, and the chat has not ended. End chat calls `endActiveChat`, as the old End button did.

### 4.2 History drawer

- R7. Use `Drawer` from `react-native-drawer-layout` with `drawerPosition="right"` and `drawerType="slide"`. The drawer is 80% of the screen width.
- R8. The History button opens the drawer. A swipe from the right edge also opens it. A tap on the dimmed chat, or a swipe to the right, closes it. The button and the swipe both close the keyboard with `KeyboardController.dismiss()`, so the enriched field also loses focus (spec 04b R11). The drawer's own `Keyboard.dismiss()` does not do that.
- R9. The list shows the chats in `conversations` order (newest first). A row shows the title, or "Untitled chat". The open chat has a rounded highlight (`bg-default`). A tap opens the chat and closes the drawer (`switchConversation`).
- R10. The list shows the first 8 chats. When there are more, a "See all…" row shows under them. A tap shows all chats. The list goes back to 8 when the drawer closes.
- R11. A row shows a pencil icon after the title when that chat has a draft (R16). The open chat shows no pencil.
- R12. With no chats, the list shows "No saved conversations yet."
- R13. The footer has a round gear button on the left and a filled "Chat" button with the New chat icon on the right. "Chat" calls `createConversation`, which also closes the drawer.
- R14. The gear opens a kit `Menu` with the account email as a label and "Sign out" as a danger item. Sign out calls `signOut`.

### 4.3 Composer

- R15. The composer is one rounded field (fully round ends, `bg-surface`, a 1 pt `border-border` line). The text field has no border of its own. A round send button (36 pt) sits inside the field, on the right, at the bottom edge. It shows an arrow-up icon. It has no text and no "End" button next to it.
- R16. The send button is a kit `Button` (`variant="primary"`, `isIconOnly`) with the accessibility label "Send". It is disabled when the field is empty or the composer is disabled. All 04b send rules stay: trim, the 8,000 character limit, the 10 mention limit, and the sensitive-data warning.
- R17. The mention pick list and the character counter stay where they are: the list above the field, the counter under it.
- R18. When the chat has ended, the composer stays on screen but is disabled, with the placeholder "This chat has ended". The field clears, and the ended chat keeps no draft. A "Start a new chat" button shows above it.

### 4.4 Drafts

- R19. Each chat has its own draft. A new chat uses the key `new`. A saved chat uses its `chat_id`.
- R20. When the open chat changes, the composer saves the HTML and the text of the field under the old key. Then it loads the draft of the new key with `setValue`, or clears the field. A field with only white space saves no draft and removes the old one. If the HTML read fails, the plain text is the draft, without its mentions, and the load still runs. A new composer loads the draft of the open chat.
- R21. Drafts stay in memory only. A change of account clears them, as it clears the chats.
- R22. A send clears the draft of the chat.

### 4.5 Icons

- R23. The icons are SVG components on a 24 pt grid, drawn with `react-native-svg`: a 2 pt line with round ends and joins. They match the reference: History (two lines, the lower line shorter), New chat (a rounded square with a pencil), More (three dots), Send (an arrow up), Settings (a gear), and Draft (a small pencil).
- R24. An icon takes its color from a prop. Screens pass a color from a theme CSS variable. Icon code has no hex color.

### 4.6 Checks

- R25. `npm run typecheck` and `npm test` pass.
- R26. `npx expo export --platform ios` passes, so Metro and Uniwind accept the new files.
- R27. The 04c UI guard test covers the new UI files.

## 5. Interfaces and shapes

### 5.1 Chat context

```ts
interface ChatContextType {
  // removed: toggleHistory
  setHistoryOpen: (open: boolean) => void
  drafts: ReadonlyMap<string, ChatDraft>
  saveDraft: (key: string, draft: ChatDraft | null) => void
  // the other members do not change
}
```

### 5.2 Pure helpers (`src/lib/chat/chat-shell.ts`)

```ts
interface ChatDraft { html: string; text: string }
const NEW_CHAT_DRAFT_KEY = 'new'
const HISTORY_PREVIEW_COUNT = 8
function draftKeyFor(activeChatId: string | null): string
function putDraft(drafts: ReadonlyMap<string, ChatDraft>, key: string, draft: ChatDraft | null): ReadonlyMap<string, ChatDraft>
function isChatDirty(activeChatId: string | null, entry: ChatEntry): boolean
function canEndChat(entry: ChatEntry): boolean
function chatTitle(conversations: ChatMetadata[], activeChatId: string | null): string | null
function historyRows(conversations: ChatMetadata[], showAll: boolean): { rows: ChatMetadata[]; hiddenCount: number }
```

`putDraft` returns the same map when nothing changes, so React does not render again.

### 5.3 Files

- New: `src/components/icons/ChatIcons.tsx`, `src/components/chat/ChatHeader.tsx`, `src/components/chat/HistoryDrawer.tsx`, `src/lib/chat/chat-shell.ts`, `src/lib/chat/chat-shell.test.ts`.
- Changed: `src/components/chat/ChatScreen.tsx`, `src/components/chat/ChatProvider.tsx`, `src/components/chat/composer/ChatComposer.tsx`, `src/ui-guard.test.ts`, `package.json`, `package-lock.json`, and `CLAUDE.md`.
- `package.json` gets `react-native-drawer-layout` as a direct dependency, at the version that `expo-router` already installs. The app imports it, so it must not stay a hidden dependency of `expo-router`.

## 6. Behavior

| Case | Expected result |
|---|---|
| The app opens with no last chat | Title "Kyaloon". The right pill shows only the History button. No "…" button. |
| The user sends the first message | The New chat button shows. The "…" button shows when the turn ends. |
| The user taps New chat | An empty chat shows. The New chat button goes away. A draft of the new chat comes back. |
| The user types in chat A, then opens chat B | The field shows the draft of B, or is empty. Chat A shows a pencil in the history list. |
| The user opens chat A again | The text and the mentions of the draft come back. |
| The user ends a chat | The composer is disabled with "This chat has ended". "Start a new chat" shows above it. |
| The user signs out, and another account signs in | No draft and no chat of the first account shows. |
| The history has 20 chats | The drawer shows 8 and "See all…". A tap shows all 20. |

## 7. Acceptance criteria

- **AC1 (R1 to R5).** Given: a new chat with no messages. When: the screen shows. Then: the right pill shows only the History icon. Given: a chat with messages. Then: the pill shows the New chat icon and the History icon.
- **AC2 (R7, R8).** Given: the chat screen. When: the user taps the History icon or swipes from the right edge. Then: the drawer slides in from the right and pushes the chat to the left.
- **AC3 (R9 to R11).** Given: 10 saved chats and a draft in one of them. When: the drawer opens. Then: it shows 8 rows and "See all…". The open chat has a highlight. The chat with the draft shows a pencil.
- **AC4 (R15, R16).** Given: the composer. When: it shows. Then: the send button is a round arrow-up icon inside the field, on the right. The word "Send" is not on screen.
- **AC5 (R19 to R22).** Given: a draft with a mention in chat A. When: the user opens chat B and then chat A. Then: the draft of A comes back with its mention.
- **AC6 (R6, R14).** Given: a chat with messages. When: the user opens the "…" menu. Then: "End chat" ends the chat. When: the user opens the gear menu. Then: it shows the email and "Sign out".
- **AC7 (R25 to R27).** The type check, the tests, and the iOS export pass.

## 8. Decisions

- **D1. History on the right.** The owner asked for it. The History button sits on the same side as the drawer, so the button points to where the drawer comes from. The side is one prop (`drawerPosition`).
- **D2. `react-native-drawer-layout` for the drawer.** `expo-router` 58 already installs it, and the Expo Router drawer uses it. It supports a right drawer, the slide type, and the edge swipe. Rejected: a drawer built by hand (owner rule: reuse), the Expo Router drawer layout (it needs `@react-navigation/drawer` and a new route group), and the kit bottom sheet (it is not a side drawer).
- **D3. Icons drawn with `react-native-svg`.** The reference icons are simple line icons. The two-line History icon is in no icon package. Rejected: `expo-symbols` (a new native module, so every phone needs a new dev build), and `lucide-react-native` (a new package for 6 icons, and its menu icon has 3 lines).
- **D4. End chat moves to the "…" menu, and Sign out moves to the gear menu.** The composer then holds only the field and the send button, as the owner asked. Both functions stay (spec 04c R14).
- **D5. No "+" and no mic.** The app has no function for them. A button that does nothing misleads the user.
- **D6. During a turn, the send button is disabled.** Stop belongs to node 19. The "Thinking…" line already shows the turn.
- **D7. Drafts in memory only.** A draft can hold health data. Rejected: the device store, because it keeps text on the phone after the app closes.
- **D8. The composer stays mounted when a chat ends.** A hidden composer cannot save the draft of the chat that the user leaves. So the composer is disabled, not removed.
- **D9. No simulator run in this change.** The build Mac for this change has no Xcode. The owner runs the change on an iPhone. The checks are R25 to R27.
- **D10. A restored draft that ends in an open mention (for example "@vit") opens the pick list again.** The user was in the middle of a mention, so the list helps. A code review on 2026-10-04 found this, and we keep it.
