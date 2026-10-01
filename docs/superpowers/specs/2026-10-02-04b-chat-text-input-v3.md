# Spec v3 · 04b Chat text input · 2026-10-02

> Copy of the Notion page [Spec v3 · 04b Chat text input · 2026-10-02](https://app.notion.com/p/3ec0f33f442e81b189ddfff9b439a409), taken on 2026-10-02. The owner reviews the Notion page. Keep this copy in step with it.

> **Draft v3 for owner review.** Spec only. Written on 2026-10-02. It replaces [Spec v2](https://app.notion.com/p/3ec0f33f442e8162963ced74c5462b17).
>
> **Owner rules (2026-10-02):** build an MVP. Reuse, never reimplement. Look for what exists before you build. React Native only, with no web code to port. Choose what helps us move fast.
>
> **Owner decisions (2026-10-02):** the text field is `react-native-enriched-html`, and its nightly build is fine. The components around it come from HeroUI Native (node 04c). The owner knows that this editor is more minimal than TipTap and accepts that for speed.
>
> **Correction:** D1 of v1 and v2 (a hand-built editor on a plain `TextInput`, and "no new packages") was my choice. The owner did not approve it, and I did not ask. v3 removes it.

## Changes from v2

- The text field is `react-native-enriched-html`, a native editor with `@` mentions built in. The app has no editor code of its own.
- The pick list, the product sheet, and the composer controls use HeroUI Native (node 04c).
- The keyboard uses `react-native-keyboard-controller`. It replaces the React Native `KeyboardAvoidingView`.
- The sensitive-data check uses `cdigit` for the Luhn and Verhoeff checks.
- Removed: the custom mention model, the range math, the segment code, the custom editor, and the "no new packages" rule.
- A mention in the frame is `{ id, type, label }`. There are no ranges.
- Kept, because the owner approved them: the limits of 8,000 characters and 10 mentions, the sensitive-data warning, and the product sheet. The sheet has no buy button and no web link.
- Send, Stop, and the queue during a turn stay with node 19. The server part stays with node 06.
- The plan in PR #8 builds v2, so it is obsolete.

## 1. Purpose and scope

### 1.1 Purpose

Give the iOS chat box `@` product mentions with existing React Native packages, for the MVP (#74).

### 1.2 In scope

- The text field with `@` mentions, and the pick list.
- The mentions block in `user_msg`, mentions in sent messages, and the product sheet.
- The sensitive-data warning.
- The composer states of today, the keyboard, and the safe area.

### 1.3 Out of scope

- Send, Stop, and the queue during a turn (node 19).
- Server work. kyaloonAI must accept the mentions block and give the ids to the model (node 06).
- The web, and any port of web code.
- Rich text in messages. The field sends plain text.
- Agent and buying features.

## 2. What exists (survey, 2026-10-02)

### 2.1 How big React Native chat apps build the chat box

| App | Text field | Mentions | Keyboard |
|---|---|---|---|
| Bluesky `social-app` (MIT, React Native 0.86.3, Expo 57) | React Native `TextInput` with styled text children. TipTap runs on the web only. | Own helpers and an own `Autocomplete` list. | `react-native-keyboard-controller` 1.21.9 |
| Mattermost mobile (Apache-2.0) | `@mattermost/react-native-paste-input`, a native text field. | Own autocomplete. | `react-native-keyboard-controller` |
| Expensify App (MIT) | `@expensify/react-native-live-markdown` | Own suggestion lists. | Own code. |

Result: all three use a native text field. None uses a web view. Their mention code is app code, not a package.

### 2.2 Candidates

| Candidate | Evidence | Verdict |
|---|---|---|
| 1. `react-native-enriched-html` (MIT, Software Mansion) | A native editor. Mention API: `mentionIndicators`, `onStartMention`, `onChangeMention`, `onEndMention`, and `setMention(indicator, text, attributes)`. Its docs have a guide for a chat-box pick list. The docs call a mention one styled unit. The spike shows how backspace treats it (2.3). 1,380 stars, last push 2026-09-24. The stable 1.1.1 lists React Native up to 0.86. The nightly 1.2.0 lists up to 0.87. No issue mentions 0.88. Known gaps: no `maxLength` (open request), and `Keyboard.dismiss()` does not blur it. | **Use** the nightly (owner). Spike: 2.3. |
| 2. `react-native-controlled-mentions` 3.1.0 (MIT) | JavaScript only, on the normal `TextInput`. No native code, so the React Native version cannot break it. Last release 2025-06-02, 293 stars. | Fallback if R19 fails. |
| 3. RealDose TipTap editor in an Expo DOM component | Runs our web editor in a web view. | No. It ports web code (owner: React Native only). |
| 4. `@10play/tentap-editor` 1.0.1 (MIT) | TipTap in a web view. Mentions need a custom editor bundle. | No. It is a web view. |
| 5. `@expensify/react-native-live-markdown` 0.1.342 (MIT) | A markdown field. It has no pick list. Its main branch builds on React Native 0.85.3. | No. Mentions are the need, not markdown. |
| 6. `react-native-keyboard-controller` 1.22.4 (MIT) | On the SDK 58 list. The Expo keyboard guide suggests it. `KeyboardChatScrollView` and `KeyboardStickyView` are made for chat screens. It supports React Native 0.81 and later. It needs Reanimated, which the app has (4.7.0, through `expo-router`). | **Use.** It replaces `KeyboardAvoidingView`. |
| 7. `cdigit` 5.0.1 (MIT or Apache-2.0) | Typed Luhn and Verhoeff checks in one package. | **Use.** Rejected: `verhoeff` 0.0.5 (no types, last release 2017). |
| 8. RealDose API | `GET /autocomplete`, `GET /product/:id/chat-context`. Both are public. | **Use** as it is. |

### 2.3 Spike (2026-10-02)

Setup: a scratch copy of kyaloon-app at `5018827`, outside the repo. It runs Expo 58.0.0, React Native 0.88.0-rc.3, and strict TypeScript, built with Xcode 27.0 for an iPhone 17 simulator on iOS 26.2. A test screen had the field, a pick list, `getHTML()`, `EnrichedText`, and `react-native-keyboard-controller` 1.22.4.

| Check | Result |
|---|---|
| Stable 1.1.1, iOS build | Fails. `ZeroWidthSpaceUtils.mm` imports `"UIView+React.h"`. Our build uses the precompiled React Native core, where this header exists only as `<React/UIView+React.h>`. |
| Nightly 1.2.0, iOS build | Passes. Upstream changed the import on its main branch in September 2026. |
| Strict type check | 0 errors. |
| Type "@vit" | `onStartMention('@')` fires. `onChangeMention` fires for each letter: "v", "vi", "vit". A query can span two words. |
| Tap a pick-list row | `setMention` puts "@Vitamin D3 2000 IU" in the field as one styled mention. The keyboard stays open. The plain text gets a space after the mention. |
| `getHTML()` | Works. The mention format is in section 5. |
| `EnrichedText` | Shows the mention in the `htmlStyle` colors. `onMentionPress` gives `{ type: 'product', id: 'p1' }`, without the `data-` prefix. |
| Backspace at the end of a mention | It removes the mention tag and one letter. The rest of the label stays as plain text. TipTap deletes the whole mention. |
| `KeyboardController.dismiss()` | Closes the keyboard and blurs the field. |
| `KeyboardStickyView` | Keeps the composer on top of the keyboard. |
| Not tested on the simulator | Hindi and Japanese input, dictation, a long paste, and VoiceOver. R19 and R20 test them on iPhones. |

- iOS logs "UITextView … is switching to TextKit 1 compatibility mode" for the field. The field works. Some newer iOS text features can be off in that mode.
- The owner accepts the gaps against TipTap (2026-10-02), for speed.
- Owner test on the simulator (2026-10-02), after this page was published: Hindi (Devanagari) with a mention, the EN-HI transliteration keyboard, Japanese (Romaji) with a backspace before the text is confirmed, a backspace on emoji, and a paste of about 2,000 characters. All passed. Dictation and VoiceOver still need an iPhone (R19, R20).

## 3. Current state (verified at `f2ab428`)

- App composer: a plain `TextInput` (`src/components/chat/ChatScreen.tsx:267-275`). The screen keeps the draft (`:99`). The field locks while a turn streams or a question waits (`:110`).
- The screen uses the React Native `KeyboardAvoidingView` (`:143`) and a `ScrollView` (`:172`). The padding `insets.bottom + 12` leaves a gap above the keyboard (`:266`).
- App bubbles show plain text (`ChatScreen.tsx:196-203`). They use the app palette `src/components/chat/theme.ts`.
- The app drops mentions before the socket (`src/lib/chat/stream/worker-frames.ts:43-78`). The history decoder reads only text (`src/lib/chat/history-decode.ts:170-179`).
- `MentionData` exists (`src/lib/chat-types.ts:42-46`), and `ChatMessage.mentions` exists (`:185`).
- kyaloonAI stores all blocks of a user message and returns them in the history. It gives the model only the text (`llm/translator.ts:144-153`), so node 06 must add the ids.

## 4. Requirements

### 4.1 Text field

- R1. Use `EnrichedTextInput` from `react-native-enriched-html` `1.2.0-nightly-20260921-f2554cc76`. Install it with `--save-exact`. Move to the first stable 1.2.x release when it ships.
- R2. Field props: `mentionIndicators={['@']}`, `placeholder="Ask anything"`, `editable={!disabled}`, `submitBehavior="newline"`, `autoCorrect`, and `spellCheck`. The field grows to 5 lines, then it scrolls.
- R3. Mention look in the field: `htmlStyle.mention['@']` uses text #1B4332 (app `brand`) on #D8F3DC (RealDose `brand-lighter`, a gap in the app palette).
- R4. Pick list: `onStartMention` opens it. `onChangeMention` searches `GET {apiBase}/autocomplete?q=<text>&type=all` after a 200 ms pause. `onEndMention` closes it. The list shows above the field, with HeroUI Native rows, and is at most 240 pt high.
- R5. A product row shows the image, brand, name, and score. A category row shows the name. A tap on a row calls `setMention('@', '@' + label, { 'data-id': id, 'data-type': type })`.
- R6. Limits:
  - 8,000 characters. The field has no `maxLength`, so the composer shows a counter from 7,500 characters. Send above 8,000 shows "Messages can have 8,000 characters at most" and sends nothing.
  - 10 mentions. With 10 mentions in the field, `onStartMention` does not open the list. A toast shows "You can mention up to 10 products".
- R7. At send, the composer calls `getHTML()` and reads each `mention` tag (format in section 5). It makes the `mentions` list: one item per `data-id`, in text order. The label is the `text` attribute without the leading `@`.
- R8. Send keeps the rules of today. The Send button sends, Return adds a line break, the text is trimmed, and an empty message does not go. After a send, `setValue('')` clears the field. Node 19 owns Send during a turn.

### 4.2 Keyboard and states

- R9. Add `KeyboardProvider` in `app/_layout.tsx`, around `HeroUINativeProvider` (node 04c). Replace the message `ScrollView` with `KeyboardChatScrollView`. Wrap the composer in `KeyboardStickyView`. Remove the `KeyboardAvoidingView`.
- R10. With the keyboard hidden, the composer sits on the safe-area inset. With the keyboard shown, the gap above the keyboard is 8 pt.
- R11. A drag on the message list or a tap outside the field calls `KeyboardController.dismiss()`. `Keyboard.dismiss()` does not blur this field.
- R12. States as today. `disabled` is true while auth or history loads, while a turn streams, and while a question waits. An ended chat shows "Start a new chat". The "End" control stays.

### 4.3 Frame and history

- R13. `sendMessage(text, { mentions })` sends the mentions. The frame builder adds `{ type: 'mentions', v: 1, items }` after the text block when `mentions` is not empty. Node 06 owns the final schema.
- R14. The history decoder copies the `items` of a mentions block (`v` 1) to the user message as `mentions`. It drops an item that is not `{ id: string, type: 'product' | 'category', label: string }`, or that has a label over 300 characters.

### 4.4 Sent messages and the product sheet

- R15. A user bubble shows its text with `EnrichedText` from the same package. Each `@label` of the message mentions shows as a mention, with the R3 colors. `onMentionPress` gives the attributes without the `data-` prefix (`id`, `type`). A product mention opens the product sheet. A category mention has no action.
- R16. The product sheet is a HeroUI Native `BottomSheet`. It loads `GET {apiBase}/product/:id/chat-context`. It shows the image, the score (`v3` out of 10, other versions out of 5), the brand, the name, the badges, and the price. It has no buy button and no web link. A 404 shows "This product is no longer listed". Other errors show "Could not load this product" and "Try again".

### 4.5 Sensitive-data warning

- R17. Before a send, the composer checks the text for these kinds of data. It skips the `@label` text of each mention.
  - A card number: 13 to 19 digits that pass `luhn.validate` from `cdigit`. Single spaces or hyphens can separate the digits.
  - An Aadhaar number: 12 digits that start with 2 to 9 and pass `verhoeff.validate` from `cdigit`. No separators, or 4-4-4 groups.
  - A PAN: 5 letters, 4 digits, and 1 letter. The fourth letter is A, B, C, F, G, H, J, L, P, or T. The check ignores letter case.
  - A one-time code or PIN: "otp", "one time password", "verification code", "passcode", "cvv", "cvc", "upi pin", "mpin", or "pin", then 3 to 8 digits within 20 characters. "pin code" does not count.
- R18. On a hit, the app shows the iOS alert "Send this message?" with the text "It looks like it has" + the kinds + ". Kyaloon does not need this in the chat." "Edit" is the default and keeps the draft. "Send anyway" sends. The check runs on the phone only, and the app logs nothing about it.

### 4.6 Device checks

- R19. Test the field on two iPhones: one with iOS 17 and one with the latest iOS. The test covers English with autocorrect, dictation, Hindi (Devanagari), Hindi (Transliteration), Japanese (Romaji), emoji, and a paste of 2,000 characters. If the field fails, use `react-native-controlled-mentions` 3.1.0. Do not write a custom editor.
- R20. VoiceOver reads the field, the pick-list rows, and the mentions in sent messages.
- R21. In a chat with 50 messages, typing drops no frames. Use the S3 measure of node 28, or a release-build check until node 28 ships it.

## 5. Interfaces and shapes

```typescript
// src/components/chat/composer/ChatComposer.tsx
import type { MentionData } from '@/lib/chat-types' // exists: { id, type: 'product' | 'category', label }

export interface ChatComposerProps {
  disabled: boolean
  placeholder: string
  onSend: (text: string, opts: { mentions: MentionData[] }) => void
}

// Attributes that setMention stores on each mention in the field HTML.
export interface MentionAttributes {
  'data-id': string
  'data-type': 'product' | 'category'
}

// The new block in user_msg.content. Node 06 owns the final schema.
export interface MentionsBlock {
  type: 'mentions'
  v: 1
  items: MentionData[]
}
```

The field HTML for one mention, from the spike:

```html
<html>
<p>Hi <mention text="@Vitamin D3 2000 IU" indicator="@" data-id="p1" data-type="product">@Vitamin D3 2000 IU</mention> </p>
</html>
```

```json
{
  "type": "user_msg",
  "turn_id": "5b0d7c2e-6f1a-4c3e-9a51-2f4f0c6d8e11",
  "content": [
    { "type": "text", "text": "Is @MuscleBlaze Biozyme Performance Whey good for me?" },
    { "type": "mentions", "v": 1, "items": [
      { "id": "0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b", "type": "product", "label": "MuscleBlaze Biozyme Performance Whey" }
    ] }
  ]
}
```

- `ChatMessage.mentions` stays `MentionData[]`.
- `ChatProductContext` gets `rubric_version: string | null`. The server sends it today.
- The RealDose calls are public. The app sends no token to them.

## 6. Behavior

### 6.1 Normal flow

1. The user types "@whey". After 200 ms, the pick list shows products and categories above the field.
2. The user taps a product. The field shows "@MuscleBlaze Biozyme Performance Whey" as one mention.
3. The user taps Send. The composer reads the text and the mentions, and runs the sensitive-data check.
4. The check finds nothing. The app sends the frame and clears the field.
5. The bubble shows the mention. A tap on it opens the product sheet.
6. After a reload, the decoder restores the mentions, and the bubble shows them again.

### 6.2 Edge cases

- The 11th mention: the list does not open, and a toast explains the limit.
- 8,001 characters: Send shows the limit message and sends nothing.
- Backspace at the end of a mention removes the mention and one letter. The rest of the label stays as plain text, and the composer does not send it as a mention. This is a known gap of the package.
- "Deliver to pin code 560001": no warning.
- "The OTP is 482913": the warning shows "a one-time code or PIN".
- Return adds a line break. Only the Send button sends.

### 6.3 Failure modes

| Failure | Expected result |
|---|---|
| Autocomplete error | The list shows "No matching products". |
| Product sheet error or 404 | The R16 text. |
| The socket fails at send | The bubble shows "Failed to send", as today. |
| Node 06 has not shipped | Mentions show in bubbles. The model sees only the text, as today. |
| The field fails R19 | Use `react-native-controlled-mentions` 3.1.0. |
| A new nightly breaks the build | Stay on the pinned nightly of R1. |

## 7. Security and privacy

- The field is native. No web view loads.
- Search text goes to the RealDose API, as on the web.
- The app logs no draft text, query text, or mention data.
- The sensitive-data check runs on the phone only.

## 8. Acceptance criteria

- **AC1 (R4).** Given: the composer. When: the user types "@whey". Then: after 200 ms, the list shows products and categories.
- **AC2 (R5).** Given: the list. When: the user taps a product. Then: the field shows it as one mention.
- **AC3 (R7, R13).** Given: a draft with one mention. When: the user taps Send. Then: the frame has the text block and a mentions block with one item, and the field clears.
- **AC4 (R14, R15).** Given: a sent message with a mention. When: the app loads the history. Then: the bubble shows the mention.
- **AC5 (R15, R16).** Given: a mention of a `v3` product with the score 7.2. When: the user taps it. Then: the sheet shows 7.2 out of 10.
- **AC6 (R6).** Given: 10 mentions in the field. When: the user types "@". Then: the list does not open, and the toast shows.
- **AC7 (R17, R18).** Given: the draft "my card is 4111 1111 1111 1111". When: the user taps Send. Then: the alert shows "a card number". "Edit" keeps the draft. "Send anyway" sends.
- **AC8 (R17).** Given: the draft "Deliver to pin code 560001". When: the user taps Send. Then: no alert shows.
- **AC9 (R12).** Given: a turn streams. When: the user taps the field. Then: it takes no text, as today.
- **AC10 (R10).** Given: an iPhone with a home indicator. When: the keyboard shows. Then: the gap above the keyboard is 8 pt.
- **AC11 (R19).** The text test passes on both iPhones.
- **AC12 (R20).** VoiceOver reads the field, the rows, and the mentions.
- **AC13 (R21).** Typing in a chat with 50 messages drops no frames.

## 9. Dependencies

- Node 04 (done): the SDK 58 base.
- Node 04c: HeroUI Native, the Kyaloon palette, and the root providers.
- Node 06: the mentions block schema (`items`, no ranges), the server check, and the ids in the model input.
- Node 19: the composer behavior during a turn.
- Node 28: the S3 frame measure.
- Owner: two iPhones for R19.

## 10. Decisions and open questions

### Open questions

- None. The owner decided the field package, the nightly, and the kit on 2026-10-02.

### Decisions (mine, for owner review)

- **D1. A category row inserts a category mention.** Rejected: the RealDose drill-down into category products, because it adds a second list and slows the MVP.
- **D2. Return adds a line break, and only Send sends.** The app field does this today, and iPhone chat apps do the same. Rejected: "Enter sends" from the web.
- **D3. The sent message uses `EnrichedText` from the same package.** It shows mentions in the field colors and gives `onMentionPress`. Rejected: own chip code in bubbles.
- **D4. The product sheet is a HeroUI `BottomSheet`.** It keeps one kit. Fallback: the Expo Router form sheet, if node 04c R15 fails.
- **D5. The sensitive-data alert is the native iOS alert (`Alert.alert`).** Rejected: a HeroUI `Dialog`, because the native alert is less code.
- **D6. The 8,000-character limit is checked at send.** The field has no `maxLength`. Rejected: a wait for the upstream `maxLength` request.
- **D7. A mention in the frame is `MentionData`, as RealDose sends it.** Rejected: the ranges of v2.
