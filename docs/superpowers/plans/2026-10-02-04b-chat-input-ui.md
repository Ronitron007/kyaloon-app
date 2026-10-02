# 04b Chat Text Input UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the iOS composer `@` product mentions, a pick list, a product sheet, and a chat keyboard layout. Fix the 8 review findings of PR #10 first.

**Architecture:** The logic stays in `src/lib/mentions/` as pure functions with unit tests. PR #10 made most of it, and this plan adds a search controller and a draft check. The UI is 4 small components. `ChatComposer` holds the field and the send rules. `MentionPickList` shows the search results. `UserMessageText` shows a sent message. `ProductSheet` shows one product. `ChatScreen` puts them in a `KeyboardChatScrollView` and a `KeyboardStickyView`.

**Tech Stack:** `react-native-enriched-html` 1.2.0-nightly-20260921-f2554cc76, `react-native-keyboard-controller` 1.22.4, HeroUI Native 1.0.10 (plan 04c), `cdigit` 5.0.1 (PR #10), vitest 5.

**Spec:** `docs/superpowers/specs/2026-10-02-04b-chat-text-input-v3.md` (Notion: Spec v3 · 04b Chat text input).

## Look before you build

- The spec survey (spec section 2) chose the packages. The owner chose `react-native-enriched-html` and its nightly build on 2026-10-02. The fallback is `react-native-controlled-mentions` 3.1.0 (spec R19).
- PR #10 (`cbbe4ed`) has the logic already. This plan reuses it: `catalog-api.ts` (`fetchAutocomplete`, `fetchProductSheet`), `mentions/html.ts`, `mentions/items.ts`, `mentions/rules.ts`, `mentions/sensitive.ts`, `score-scale.ts`, the mentions block in `worker-frames.ts`, and the mentions in `history-decode.ts`.
- The new code is glue only: a search controller, a draft check, and 4 components. It has no editor code, no mention model, and no range math.
- The search controller is our code (about 70 lines, 5 tests). Checked on 2026-10-02:
  - `use-debounce` 10.1.1 gives the 200 ms pause only. It does not abort an old request, drop a late reply, or stop after 8 seconds.
  - `@tanstack/react-query` 5.104.0 aborts old requests. But it needs a provider, and it has no pause and no time limit.
- All code in this plan ran on a scratch copy of `cbbe4ed` with the 04c plan on 2026-10-02. `npx tsc --noEmit` gave 0 errors, `npx vitest run` passed 99 tests, and `npx expo export --platform ios` passed. The field and the keyboard parts passed the spike on an iOS 26.2 simulator (spec section 2.3).

## Global Constraints

- `react-native-enriched-html` is exactly `1.2.0-nightly-20260921-f2554cc76` (spec R1). `react-native-keyboard-controller` is exactly `1.22.4`.
- After a dependency change, run `rm -rf node_modules package-lock.json && npm install`. Then `grep -c '"node_modules/@rolldown/binding-' package-lock.json` must print 15.
- Never use `--force` or `--legacy-peer-deps`. Add no `overrides` entry.
- Never edit `ios/`. Git ignores it.
- Strict TypeScript. No `as any`, no `@ts-ignore`.
- UI code has no hex color. Colors come from theme classes or from `useCSSVariable` (spec 04c R12).
- Never use `BottomSheetTextInput` (spec 04c R18).
- The product sheet has no buy button and no web link (spec R16). The agent never places an order.
- The app logs no draft text, query text, or mention data (spec section 7). Add no `console.log`.
- The sensitive-data check runs on the phone only (spec R18).
- The RealDose calls send no token (spec section 5).
- `npm run typecheck` and `npm test` pass before each commit.
- Write commit messages, PR text, and code comments in ASD-STE100 Simplified Technical English. End each commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before each push, scan the diff for secrets.
- The agent never enters a password or signs in. The owner signs in on the simulator.

## Review Focus

1. A product label with quotes or `&`, for example `Optimum "Gold" & Whey`. Expected: the bubble shows it, and the send reads the same label back. Pinned by the test "reads back a label with quotes and an ampersand" (Task 1).
2. A stored mention whose label the user broke with backspace ("@Whe"). Expected: no row shows a mention for it. Pinned by the test "gives no row a mention whose label no text names" (Task 1).
3. A slow network: a search reply comes after the user picked a row or sent the message. Expected: the list stays closed. Pinned by the test "reports idle on cancel and drops the pending result" (Task 4). `commit` also calls `searcher.cancel()` (Task 6).
4. The user taps mention A, closes the sheet, and taps mention B. Expected: the sheet never shows A as B. Pinned by the keyed sheet state (Task 7) and a simulator step (Task 8).
5. A draft of exactly 8,000 characters. Expected: it sends, and a draft of 8,001 characters does not. Pinned by the test "blocks a draft over 8,000 characters" (Task 5).

## Branches and merge order

- Start after the 04c PR exists (plan `docs/superpowers/plans/2026-10-02-04c-heroui-kit.md`).
- Branch `rohan/04b-chat-ui` from `origin/rohan/04c-heroui-kit`. PR base: `rohan/04c-heroui-kit`. Merge order: PR #9, PR #10, the 04c PR, then this PR.
- Task 1 fixes the review findings of PR #10 on this branch. The owner's Cursor worktree has the PR #10 branch with files that are not committed. So this plan does not push to PR #10. No screen uses the mention logic before Task 8, so the order is safe.

## File structure

| File | Change | Job |
|---|---|---|
| `src/lib/mentions/items.ts`, `html.ts`, `sensitive.ts` (+ tests) | Modify | Review fixes 1, 2, 3, 5, and 8. |
| `src/lib/chat/history-decode.ts` (+ test) | Modify | Review fix 6. |
| `src/lib/chat/stream/worker-frames.ts`, `worker-frames.test.ts` | Modify, Create | Review fix 7. |
| `src/lib/score-scale.ts` (+ test) | Modify | `scoreTone` replaces the hex `scoreColor`. |
| `src/lib/profile-api.ts`, `src/components/chat/ToolCards.tsx` | Modify | Review fix 4: one product fetch. |
| `package.json`, `package-lock.json` | Modify | The field and keyboard packages. |
| `app/_layout.tsx` | Modify | `KeyboardProvider` (spec R9). |
| `src/lib/mentions/search.ts` (+ test) | Create | The 200 ms pause, abort, and time limit for `@` search. |
| `src/lib/mentions/draft.ts` (+ test) | Create | What Send does with a draft. |
| `src/components/chat/composer/MentionPickList.tsx` | Create | The pick list (spec R4, R5). |
| `src/components/chat/composer/ChatComposer.tsx` | Create | The field, Send, the counter, and the alerts. |
| `src/components/chat/UserMessageText.tsx` | Create | A sent message with mentions (spec R15). |
| `src/components/chat/ProductSheet.tsx` | Create | The product sheet (spec R16). |
| `src/components/chat/ChatScreen.tsx` | Modify | The keyboard layout and the new components. |
| `src/ui-guard.test.ts` | Modify | The 4 new UI files. |

---

### Task 1: Fix the PR #10 review findings

**Files:**
- Modify: `src/lib/mentions/items.ts`, `src/lib/mentions/items.test.ts`
- Modify: `src/lib/mentions/html.ts`, `src/lib/mentions/html.test.ts`
- Modify: `src/lib/mentions/sensitive.ts`, `src/lib/mentions/sensitive.test.ts`
- Modify: `src/lib/chat/history-decode.ts`, `src/lib/chat/history-decode.test.ts`
- Modify: `src/lib/chat/stream/worker-frames.ts`
- Create: `src/lib/chat/stream/worker-frames.test.ts`

**Interfaces:**
- Consumes: PR #10 code.
- Produces:
  - `uniqueMentions(items: MentionData[], max?: number): MentionData[]` in `items.ts`. It keeps one item per `type:id`, in first-seen order, and stops at `max`.
  - `validMentionItems` drops an item with an empty `id` or an empty `label`.
  - `mentionsFromHtml(html: string): MentionData[]` returns one item per product or category.
  - `htmlForMentions(text: string, mentions: MentionData[]): string` returns `<html>\n<p>line</p>\n</html>`. An empty line is `<br>`.

| Finding | Fix | Test |
|---|---|---|
| 1. The bubble HTML is not in the `<html><p>` form that `EnrichedText` reads. | `paragraphs()` in `html.ts`. | "puts each line in <p> and an empty line in <br>", "returns one empty paragraph for empty text" |
| 2. A product mentioned twice gives two items. | `uniqueMentions` in `mentionsFromHtml`. | "keeps one item per product when a product is mentioned twice" |
| 3. "pin-code 560001" shows the warning. | `^[\s-]*code` in `sensitive.ts`. | "flags a code keyword and ignores pin code" |
| 4. `fetchProductSheet` and `fetchProductContext` call the same route. | Task 2. | Type check |
| 5. A mention after punctuation, as in "(@Whey)", is not marked. | `findBounded` checks for a letter or digit before the `@`. | "marks a mention right after punctuation" |
| 6. History puts all mentions on the first text row. | Each row gets the mentions that its own text names. | "gives each text row the mentions that its own text names" |
| 7. The frame merges mentions with no dedupe and no limit. | `uniqueMentions(…, MAX_MENTIONS)` in `worker-frames.ts`. | "sends one item per product across the messages of a turn", "sends at most 10 items" |
| 8. An empty id or label passes. | `validMentionItems` drops it. | "keeps a product and a category and drops a bad row, an empty id, and an empty label" |

- [ ] **Step 1: Make the branch**

```bash
git fetch origin
git switch -c rohan/04b-chat-ui origin/rohan/04c-heroui-kit
npm ci
```

Expected: `npm ci` ends with no error.

- [ ] **Step 2: Write the tests**

```bash
git apply <<'PATCH'
--- a/src/lib/mentions/items.test.ts
+++ b/src/lib/mentions/items.test.ts
@@ -1,8 +1,8 @@
 import { describe, expect, it } from 'vitest'
-import { mentionItemsFromBlocks, validMentionItems } from './items'
+import { mentionItemsFromBlocks, uniqueMentions, validMentionItems } from './items'
 
 describe('validMentionItems', () => {
-  it('keeps a product and a category and drops a bad row', () => {
+  it('keeps a product and a category and drops a bad row, an empty id, and an empty label', () => {
     expect(validMentionItems([
       { id: 'p1', type: 'product', label: 'Whey' },
       { id: 'creatine', type: 'category', label: 'Creatine' },
@@ -10,13 +10,13 @@
       { type: 'product', label: 'No id' },
       { id: 'p3', type: 'product', label: 'A'.repeat(301) },
       { id: 'p4', type: 'product', label: 'A'.repeat(300) },
-      { id: '', type: 'product', label: '' },
+      { id: '', type: 'product', label: 'No id' },
+      { id: 'p5', type: 'product', label: '' },
       null,
     ])).toEqual([
       { id: 'p1', type: 'product', label: 'Whey' },
       { id: 'creatine', type: 'category', label: 'Creatine' },
       { id: 'p4', type: 'product', label: 'A'.repeat(300) },
-      { id: '', type: 'product', label: '' },
     ])
   })
 })
@@ -29,7 +29,6 @@
       { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }, { id: '', type: 'product', label: 'Blank' }] },
     ])).toEqual([
       { id: 'p1', type: 'product', label: 'Whey' },
-      { id: '', type: 'product', label: 'Blank' },
     ])
   })
 
@@ -38,3 +37,21 @@
     expect(mentionItemsFromBlocks(null)).toEqual([])
   })
 })
+
+describe('uniqueMentions', () => {
+  it('keeps the first item per type and id', () => {
+    expect(uniqueMentions([
+      { id: 'p1', type: 'product', label: 'Whey' },
+      { id: 'p1', type: 'product', label: 'Whey' },
+      { id: 'p1', type: 'category', label: 'Same id, other type' },
+    ])).toEqual([
+      { id: 'p1', type: 'product', label: 'Whey' },
+      { id: 'p1', type: 'category', label: 'Same id, other type' },
+    ])
+  })
+
+  it('stops at the limit', () => {
+    const items = Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, type: 'product' as const, label: `P${index}` }))
+    expect(uniqueMentions(items, 10)).toHaveLength(10)
+  })
+})
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/mentions/html.test.ts
+++ b/src/lib/mentions/html.test.ts
@@ -44,13 +44,13 @@
   })
 
   it('leaves an empty label as plain text', () => {
-    expect(htmlForMentions('hi @ there', [{ id: 'p1', type: 'product', label: '' }])).toBe('hi @ there')
+    expect(htmlForMentions('hi @ there', [{ id: 'p1', type: 'product', label: '' }])).toBe('<html>\n<p>hi @ there</p>\n</html>')
   })
 
   it('does not mark an @label that sits inside a word', () => {
     const mentions = [{ id: 'p1', type: 'product' as const, label: 'Whey' }]
     const html = htmlForMentions('a@Wheyprotein @Whey', mentions)
-    expect(html.startsWith('a@Wheyprotein ')).toBe(true)
+    expect(html.startsWith('<html>\n<p>a@Wheyprotein ')).toBe(true)
     expect(mentionsFromHtml(html)).toEqual(mentions)
   })
 
@@ -79,4 +79,46 @@
     const html = `<mention text="@${label}" data-id="p8" data-type="product"></mention>`
     expect(mentionsFromHtml(html)).toEqual([{ id: 'p8', type: 'product', label }])
   })
+
+  it('keeps one item per product when a product is mentioned twice', () => {
+    const tag = '<mention text="@Whey" indicator="@" data-id="p2" data-type="product">@Whey</mention>'
+    expect(mentionsFromHtml(`<html><p>${tag} or ${tag}</p></html>`)).toEqual([
+      { id: 'p2', type: 'product', label: 'Whey' },
+    ])
+  })
 })
+
+describe('htmlForMentions', () => {
+  const whey = { id: 'p2', type: 'product' as const, label: 'Whey' }
+  const creatine = { id: 'creatine', type: 'category' as const, label: 'Creatine' }
+
+  it('puts each line in <p> and an empty line in <br>', () => {
+    expect(htmlForMentions('Is @Whey good?\n\nAlso @Creatine', [whey, creatine])).toBe([
+      '<html>',
+      '<p>Is <mention text="@Whey" indicator="@" data-id="p2" data-type="product">@Whey</mention> good?</p>',
+      '<br>',
+      '<p>Also <mention text="@Creatine" indicator="@" data-id="creatine" data-type="category">@Creatine</mention></p>',
+      '</html>',
+    ].join('\n'))
+  })
+
+  it('returns one empty paragraph for empty text', () => {
+    expect(htmlForMentions('', [])).toBe('<html>\n<p></p>\n</html>')
+  })
+
+  it('marks a mention right after punctuation', () => {
+    expect(htmlForMentions('(@Whey)', [whey])).toContain('(<mention text="@Whey"')
+  })
+
+  it('escapes text outside the mentions', () => {
+    expect(htmlForMentions('a < b & @Whey', [whey])).toContain('<p>a &lt; b &amp; <mention')
+  })
+
+  it('reads back a label with quotes and an ampersand', () => {
+    const item = { id: 'p9', type: 'product' as const, label: 'Optimum "Gold" & Whey' }
+    const html = htmlForMentions(`Is @${item.label} good?`, [item])
+    expect(html).toContain('text="@Optimum &quot;Gold&quot; &amp; Whey"')
+    expect(mentionsFromHtml(html)).toEqual([item])
+  })
+})
+
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/mentions/sensitive.test.ts
+++ b/src/lib/mentions/sensitive.test.ts
@@ -39,6 +39,8 @@
     expect(findSensitive('otp 482913')).toEqual(['code'])
     expect(findSensitive('The OTP is 482913')).toEqual(['code'])
     expect(findSensitive('Deliver to pin code 560001')).toEqual([])
+    expect(findSensitive('Deliver to pin-code 560001')).toEqual([])
+    expect(findSensitive('PIN code: 560001')).toEqual([])
     expect(findSensitive('my card is 4111 1111 1111 1111')).toEqual(['card'])
     expect(findSensitive('one time password 123456')).toEqual(['code'])
     expect(findSensitive('one-time password 123456')).toEqual([])
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/chat/history-decode.test.ts
+++ b/src/lib/chat/history-decode.test.ts
@@ -38,4 +38,42 @@
     })
     expect(decoded.messages[0]?.mentions).toBeUndefined()
   })
+
+  it('gives each text row the mentions that its own text names', () => {
+    const decoded = decodeChatHistory({
+      version: 3,
+      messages: [{
+        role: 'user',
+        content: [
+          { type: 'text', text: 'Is @Whey good?' },
+          { type: 'text', text: 'And @Creatine?' },
+          {
+            type: 'mentions',
+            v: 1,
+            items: [
+              { id: 'p1', type: 'product', label: 'Whey' },
+              { id: 'creatine', type: 'category', label: 'Creatine' },
+            ],
+          },
+        ],
+      }],
+    })
+    expect(decoded.messages[0]?.mentions).toEqual([{ id: 'p1', type: 'product', label: 'Whey' }])
+    expect(decoded.messages[1]?.mentions).toEqual([{ id: 'creatine', type: 'category', label: 'Creatine' }])
+  })
+
+  it('gives no row a mention whose label no text names', () => {
+    const decoded = decodeChatHistory({
+      version: 3,
+      messages: [{
+        role: 'user',
+        content: [
+          { type: 'text', text: 'Is @Whe good?' },
+          { type: 'mentions', v: 1, items: [{ id: 'p1', type: 'product', label: 'Whey' }] },
+        ],
+      }],
+    })
+    expect(decoded.messages[0]?.content).toBe('Is @Whe good?')
+    expect(decoded.messages[0]?.mentions).toBeUndefined()
+  })
 })
PATCH
```

Create `src/lib/chat/stream/worker-frames.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../chat-types'
import { buildWorkerTurnFrame } from './worker-frames'

function user(content: string, mentions: ChatMessage['mentions']): ChatMessage {
  return { role: 'user', content, mentions, status: 'sending', created_at: '2026-10-02T00:00:00.000Z' }
}

describe('buildWorkerTurnFrame mentions', () => {
  it('sends one item per product across the messages of a turn', () => {
    const whey = { id: 'p1', type: 'product' as const, label: 'Whey' }
    const frame = buildWorkerTurnFrame({ turnId: 't1', messages: [user('@Whey', [whey]), user('@Whey again', [whey])] })
    expect(frame.content.at(-1)).toEqual({ type: 'mentions', v: 1, items: [whey] })
  })

  it('sends at most 10 items', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, type: 'product' as const, label: `P${index}` }))
    const frame = buildWorkerTurnFrame({ turnId: 't1', messages: [user('many', items)] })
    const block = frame.content.at(-1)
    expect(block?.type === 'mentions' ? block.items : []).toHaveLength(10)
  })
})
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run src/lib`
Expected: FAIL, 16 tests:
- `items.test.ts`: 4 tests, for the empty id and label, and `uniqueMentions` (not defined yet).
- `html.test.ts`: 7 tests, for the `<html><p>` form, the dedupe, and the punctuation.
- `sensitive.test.ts`: "flags a code keyword and ignores pin code".
- `history-decode.test.ts`: the 2 row tests.
- `worker-frames.test.ts`: the 2 tests.

The test "reads back a label with quotes and an ampersand" passes already. It pins Review Focus 1.

- [ ] **Step 4: Fix the code**

```bash
git apply <<'PATCH'
--- a/src/lib/mentions/items.ts
+++ b/src/lib/mentions/items.ts
@@ -6,21 +6,35 @@
   return value === 'product' || value === 'category'
 }
 
-/** Keep items the history and the send frame can both trust. */
+/** Keep items the history and the send frame can both trust. An empty id or an empty label is not an item. */
 export function validMentionItems(items: unknown): MentionData[] {
   if (!Array.isArray(items)) return []
   const out: MentionData[] = []
   for (const item of items) {
     if (!item || typeof item !== 'object') continue
     const row = item as Record<string, unknown>
-    if (typeof row.id !== 'string') continue
+    if (typeof row.id !== 'string' || row.id.length === 0) continue
     if (!isMentionType(row.type)) continue
-    if (typeof row.label !== 'string' || row.label.length > MAX_LABEL) continue
+    if (typeof row.label !== 'string' || row.label.length === 0 || row.label.length > MAX_LABEL) continue
     out.push({ id: row.id, type: row.type, label: row.label })
   }
   return out
 }
 
+/** One item per type and id, in first-seen order (spec 04b R7). Stops at max items. */
+export function uniqueMentions(items: MentionData[], max: number = Number.POSITIVE_INFINITY): MentionData[] {
+  const seen = new Set<string>()
+  const out: MentionData[] = []
+  for (const item of items) {
+    if (out.length >= max) break
+    const key = `${item.type}:${item.id}`
+    if (seen.has(key)) continue
+    seen.add(key)
+    out.push(item)
+  }
+  return out
+}
+
 /** Read the first mentions block with v equal to 1. */
 export function mentionItemsFromBlocks(content: unknown): MentionData[] {
   if (!Array.isArray(content)) return []
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/mentions/html.ts
+++ b/src/lib/mentions/html.ts
@@ -1,5 +1,5 @@
 import type { MentionData } from '../chat-types'
-import { validMentionItems } from './items'
+import { uniqueMentions, validMentionItems } from './items'
 
 const MENTION_TAG = /<mention\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
 const ATTR = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
@@ -36,7 +36,7 @@
 
 /**
  * Read mention tags from the editor HTML.
- * One item per tag, in text order. The label is the text attribute without the leading @.
+ * One item per product or category, in text order (spec 04b R7). The label is the text attribute without the leading @.
  */
 export function mentionsFromHtml(html: string): MentionData[] {
   const raw: MentionData[] = []
@@ -49,7 +49,7 @@
     const label = text.startsWith('@') ? text.slice(1) : text
     raw.push({ id, type, label })
   }
-  return validMentionItems(raw)
+  return uniqueMentions(validMentionItems(raw))
 }
 
 function escapeText(value: string): string {
@@ -70,7 +70,7 @@
 function findBounded(text: string, token: string, from: number): number {
   let index = text.indexOf(token, from)
   while (index >= 0) {
-    const before = index === 0 || /\s/.test(text[index - 1] ?? '')
+    const before = !isWordChar(text[index - 1])
     const after = index + token.length
     if (before && !isWordChar(text[after])) return index
     index = text.indexOf(token, index + 1)
@@ -84,9 +84,19 @@
 }
 
 /**
- * Build the HTML a sent bubble can give to EnrichedText.
- * Mentions are applied in list order. Each @label must stand on its own.
+ * EnrichedText reads the form <html><p>line</p><br></html>. Its parser drops whitespace outside text tags,
+ * so each line goes in a <p>, and an empty line becomes <br>.
  */
+function paragraphs(inline: string): string {
+  if (inline.length === 0) return '<html>\n<p></p>\n</html>'
+  const lines = inline.split('\n').map(line => (line.length > 0 ? `<p>${line}</p>` : '<br>'))
+  return `<html>\n${lines.join('\n')}\n</html>`
+}
+
+/**
+ * Build the HTML a sent bubble gives to EnrichedText.
+ * Mentions are applied in list order. Each @label must stand on its own: no letter or digit just before or after it.
+ */
 export function htmlForMentions(text: string, mentions: MentionData[]): string {
   let html = ''
   let cursor = 0
@@ -99,5 +109,5 @@
     cursor = at + mention.label.length + 1
   }
   html += escapeText(text.slice(cursor))
-  return html
+  return paragraphs(html)
 }
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/mentions/sensitive.ts
+++ b/src/lib/mentions/sensitive.ts
@@ -141,7 +141,7 @@
   for (const match of text.matchAll(KEYWORD)) {
     const word = match[0].toLowerCase()
     const after = text.slice((match.index ?? 0) + match[0].length)
-    if (word === 'pin' && /^\s+code\b/i.test(after)) continue
+    if (word === 'pin' && /^[\s-]*code\b/i.test(after)) continue
     CODE_DIGITS.lastIndex = 0
     for (const digits of after.matchAll(CODE_DIGITS)) {
       if ((digits.index ?? 0) >= 20) break
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/chat/history-decode.ts
+++ b/src/lib/chat/history-decode.ts
@@ -153,7 +153,6 @@
     const decodedForMessage: ChatMessage[] = []
     let steps: AgentStep[] = []
     const storedMentions = msg.role === 'user' ? mentionItemsFromBlocks(msg.content) : []
-    let mentionsAttached = false
     const pairedErrorIds = collectErrorToolResults(msg.content, historyMessages[msgIndex + 1]?.content)
 
     for (const block of msg.content) {
@@ -178,10 +177,10 @@
           status: 'sent',
           created_at: new Date().toISOString(),
         }
-        if (storedMentions.length > 0 && !mentionsAttached) {
-          row.mentions = storedMentions
-          mentionsAttached = true
-        }
+        // A row gets the mentions whose @label is in its own text.
+        const rowText = block.text
+        const own = storedMentions.filter(mention => rowText.includes(`@${mention.label}`))
+        if (own.length > 0) row.mentions = own
         decodedForMessage.push(row)
         continue
       }
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/chat/stream/worker-frames.ts
+++ b/src/lib/chat/stream/worker-frames.ts
@@ -1,5 +1,6 @@
 import type { ChatMessage, MentionData, ToolUseContent } from '../../chat-types'
-import { validMentionItems } from '../../mentions/items'
+import { uniqueMentions, validMentionItems } from '../../mentions/items'
+import { MAX_MENTIONS } from '../../mentions/rules'
 import { isRenderTool } from '../history-decode'
 import type { ChatStreamEvent } from './events'
 
@@ -71,10 +72,11 @@
     if (message.role !== 'user' || typeof message.content !== 'string') return []
     return [{ type: 'text' as const, text: message.content }]
   })
-  const items = params.messages.flatMap(message => {
+  // One item per product or category, and at most 10 (spec 04b R6, R7).
+  const items = uniqueMentions(params.messages.flatMap(message => {
     if (message.role !== 'user') return []
     return validMentionItems(message.mentions)
-  })
+  }), MAX_MENTIONS)
 
   return {
     type: 'user_msg',
PATCH
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run src/lib`
Expected: PASS.

- [ ] **Step 6: Run the checks and commit**

```bash
npm run typecheck
npm test
git add src/lib/mentions src/lib/chat
git commit -m "Fix the PR #10 review findings in the mention logic.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 83 tests pass.

### Task 2: One product fetch and score tones

**Files:**
- Modify: `src/lib/score-scale.ts`, `src/lib/score-scale.test.ts`
- Modify: `src/components/chat/ToolCards.tsx`
- Modify: `src/lib/profile-api.ts`

**Interfaces:**
- Consumes: `fetchProductSheet(id: string, signal: AbortSignal): Promise<FetchResult<ChatProductContext>>` from PR #10.
- Produces: `type ScoreTone = 'green' | 'gold' | 'orange' | 'red'` and `scoreTone(score: number, rubricVersion: string | null | undefined): ScoreTone`. This task removes `scoreColor`. The theme holds the score colors (spec 04c R8), and no code uses `scoreColor`.

- [ ] **Step 1: Write the test**

```bash
git apply <<'PATCH'
--- a/src/lib/score-scale.test.ts
+++ b/src/lib/score-scale.test.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest'
-import { scaleFor, scoreColor, scoreOutOf } from './score-scale'
+import { scaleFor, scoreOutOf, scoreTone } from './score-scale'
 
 describe('score scale', () => {
   it('uses 10 for rubric v3 and 5 for every other rubric', () => {
@@ -10,11 +10,14 @@
     expect(scoreOutOf(4, null)).toBe('4.0 out of 5')
   })
 
-  it('colors a score by its fraction of the scale', () => {
-    expect(scoreColor(7, 'v3')).toBe('#769B37')
-    expect(scoreColor(6, 'v3')).toBe('#d4a843')
-    expect(scoreColor(5, 'v3')).toBe('#EA7A0D')
-    expect(scoreColor(4, 'v3')).toBe('#B42625')
-    expect(scoreColor(3.5, null)).toBe('#769B37')
+  it('names the tone of a score by its fraction of the scale', () => {
+    expect(scoreTone(7, 'v3')).toBe('green')
+    expect(scoreTone(6, 'v3')).toBe('gold')
+    expect(scoreTone(5, 'v3')).toBe('orange')
+    expect(scoreTone(4, 'v3')).toBe('red')
+    expect(scoreTone(3.5, null)).toBe('green')
+    expect(scoreTone(3.4, 'v2')).toBe('gold')
+    expect(scoreTone(2.4, null)).toBe('red')
   })
 })
+
PATCH
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/score-scale.test.ts`
Expected: FAIL. `scoreTone` is not a function.

- [ ] **Step 3: Write the code**

```bash
git apply <<'PATCH'
--- a/src/lib/score-scale.ts
+++ b/src/lib/score-scale.ts
@@ -7,11 +7,16 @@
   return `${score.toFixed(1)} out of ${scaleFor(rubricVersion)}`
 }
 
-/** Badge color from the score as a fraction of its scale. */
-export function scoreColor(score: number, rubricVersion: string | null | undefined): string {
+export type ScoreTone = 'green' | 'gold' | 'orange' | 'red'
+
+/**
+ * Color band from the score as a fraction of its scale. Same bands as RealDose.
+ * The theme classes score-<tone> and score-<tone>-ink hold the colors (spec 04c R8).
+ */
+export function scoreTone(score: number, rubricVersion: string | null | undefined): ScoreTone {
   const fraction = score / scaleFor(rubricVersion)
-  if (fraction >= 0.7) return '#769B37'
-  if (fraction >= 0.6) return '#d4a843'
-  if (fraction >= 0.5) return '#EA7A0D'
-  return '#B42625'
+  if (fraction >= 0.7) return 'green'
+  if (fraction >= 0.6) return 'gold'
+  if (fraction >= 0.5) return 'orange'
+  return 'red'
 }
PATCH
```

Run: `npx vitest run src/lib/score-scale.test.ts`
Expected: PASS.

- [ ] **Step 4: Use one product fetch**

`RemoteProduct` now uses `fetchProductSheet` and aborts the request when the card goes away.

```bash
git apply <<'PATCH'
--- a/src/components/chat/ToolCards.tsx
+++ b/src/components/chat/ToolCards.tsx
@@ -18,7 +18,7 @@
   UserProfileFormContent,
 } from '../../lib/chat-types'
 import { apiBase } from '../../lib/api-base'
-import { fetchProductContext } from '../../lib/profile-api'
+import { fetchProductSheet } from '../../lib/catalog-api'
 
 function Shell({ title, children }: { title?: string; children: ReactNode }) {
   return (
@@ -67,15 +67,15 @@
   const [product, setProduct] = useState<ChatProductContext | null>(null)
   const [failed, setFailed] = useState(false)
   useEffect(() => {
-    let cancelled = false
+    const controller = new AbortController()
     setFailed(false)
     setProduct(null)
-    fetchProductContext(id).then(next => {
-      if (cancelled) return
-      if (!next) setFailed(true)
-      else setProduct(next)
-    }).catch(() => { if (!cancelled) setFailed(true) })
-    return () => { cancelled = true }
+    void fetchProductSheet(id, controller.signal).then(result => {
+      if (controller.signal.aborted) return
+      if (result.ok) setProduct(result.data)
+      else setFailed(true)
+    })
+    return () => controller.abort()
   }, [id])
   if (failed) return <Text className="text-field-placeholder">Couldn't load this product.</Text>
   if (!product) return <Skeleton className="h-[72px] rounded-lg" />
PATCH
```

```bash
git apply <<'PATCH'
--- a/src/lib/profile-api.ts
+++ b/src/lib/profile-api.ts
@@ -12,9 +12,3 @@
   })
   if (!res.ok) throw Object.assign(new Error(`putProfile failed: ${res.status}`), { status: res.status })
 }
-
-export async function fetchProductContext(id: string) {
-  const res = await fetch(`${apiBase()}/product/${encodeURIComponent(id)}/chat-context`)
-  if (!res.ok) return null
-  return res.json() as Promise<import('./chat-types').ChatProductContext>
-}
PATCH
```

Run: `grep -rn "fetchProductContext\|scoreColor" src app`
Expected: no output.

- [ ] **Step 5: Run the checks and commit**

```bash
npm run typecheck
npm test
git add src/lib/score-scale.ts src/lib/score-scale.test.ts src/components/chat/ToolCards.tsx src/lib/profile-api.ts
git commit -m "Use one product fetch, and give scores a theme tone.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 83 tests pass.

### Task 3: Install the field and keyboard packages

**Files:**
- Modify: `package.json`, `package-lock.json`
- Modify: `app/_layout.tsx`

**Interfaces:**
- Consumes: the 04c provider tree.
- Produces: `KeyboardProvider` between `SafeAreaProvider` and `HeroUINativeProvider` (spec R9, spec 04c section 5.2).

- [ ] **Step 1: Record the native config before the change**

```bash
CI=1 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 npx expo prebuild --clean --no-install --platform ios
mkdir -p /tmp/04b-native
cp ios/Kyaloon/Info.plist /tmp/04b-native/Info.before.plist
cp ios/Kyaloon/Kyaloon.entitlements /tmp/04b-native/before.entitlements
```

Expected: prebuild ends with no error.

- [ ] **Step 2: Add the packages**

The versions are exact, as `--save-exact` writes them (spec R1).

```bash
git apply <<'PATCH'
--- a/package.json
+++ b/package.json
@@ -35,7 +35,9 @@
     "react": "19.3.0",
     "react-dom": "19.3.0",
     "react-native": "0.88.0-rc.3",
+    "react-native-enriched-html": "1.2.0-nightly-20260921-f2554cc76",
     "react-native-gesture-handler": "~3.2.1",
+    "react-native-keyboard-controller": "1.22.4",
     "react-native-reanimated": "4.7.0",
     "react-native-safe-area-context": "~5.9.1",
     "react-native-screens": "~4.28.0",
PATCH
```

- [ ] **Step 3: Make the lockfile again**

```bash
rm -rf node_modules package-lock.json
npm install
grep -c '"node_modules/@rolldown/binding-' package-lock.json
npx expo install --check
```

Expected: `npm install` ends with no error. `grep` prints `15`. `npx expo install --check` prints "Dependencies are up to date".

- [ ] **Step 4: Check the native config after the change**

```bash
CI=1 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 npx expo prebuild --clean --no-install --platform ios
diff /tmp/04b-native/Info.before.plist ios/Kyaloon/Info.plist
diff /tmp/04b-native/before.entitlements ios/Kyaloon/Kyaloon.entitlements
```

Expected: the two `diff` commands print nothing. If a diff shows a new permission, a background mode, or an entitlement, stop and tell the owner.

- [ ] **Step 5: Add the keyboard provider**

```bash
git apply <<'PATCH'
--- a/app/_layout.tsx
+++ b/app/_layout.tsx
@@ -4,6 +4,7 @@
 import { StatusBar } from 'expo-status-bar'
 import { HeroUINativeProvider } from 'heroui-native'
 import { GestureHandlerRootView } from 'react-native-gesture-handler'
+import { KeyboardProvider } from 'react-native-keyboard-controller'
 import { SafeAreaProvider } from 'react-native-safe-area-context'
 import { Uniwind, useCSSVariable } from 'uniwind'
 import { ChatProvider } from '../src/components/chat/ChatProvider'
@@ -18,14 +19,16 @@
   return (
     <GestureHandlerRootView style={{ flex: 1 }}>
       <SafeAreaProvider>
-        <HeroUINativeProvider>
-          <AuthProvider>
-            <ChatProvider>
-              <StatusBar style="dark" />
-              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: background } }} />
-            </ChatProvider>
-          </AuthProvider>
-        </HeroUINativeProvider>
+        <KeyboardProvider>
+          <HeroUINativeProvider>
+            <AuthProvider>
+              <ChatProvider>
+                <StatusBar style="dark" />
+                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: background } }} />
+              </ChatProvider>
+            </AuthProvider>
+          </HeroUINativeProvider>
+        </KeyboardProvider>
       </SafeAreaProvider>
     </GestureHandlerRootView>
   )
PATCH
```

- [ ] **Step 6: Run the checks and commit**

```bash
npm run typecheck
npm test
CI=1 npx expo export --platform ios --output-dir /tmp/04b-export
git add package.json package-lock.json app/_layout.tsx
git commit -m "Install the enriched-html field and keyboard-controller (spec 04b R1, R9).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 83 tests pass. The export passes.

### Task 4: Mention search controller

**Files:**
- Create: `src/lib/mentions/search.ts`
- Create: `src/lib/mentions/search.test.ts`

**Interfaces:**
- Consumes: `fetchAutocomplete(query: string, signal: AbortSignal): Promise<FetchResult<AutocompleteResult>>` (PR #10). `SEARCH_DELAY_MS` (200) and `SEARCH_TIMEOUT_MS` (8000) from `rules.ts`.
- Produces:
  - `type MentionSearchState = { status: 'idle' } | { status: 'loading'; query: string } | { status: 'done'; query: string; result: AutocompleteResult } | { status: 'error'; query: string }`
  - `interface MentionSearchDeps { fetch: (query: string, signal: AbortSignal) => Promise<FetchResult<AutocompleteResult>>; onState: (state: MentionSearchState) => void; delayMs?: number; timeoutMs?: number }`
  - `interface MentionSearch { query: (text: string) => void; cancel: () => void }`
  - `createMentionSearch(deps: MentionSearchDeps): MentionSearch`
  - A newer `query` aborts the older request and drops its reply. `cancel` stops all work and reports `idle`.

- [ ] **Step 1: Write the test**

Create `src/lib/mentions/search.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AutocompleteResult, FetchResult } from '../catalog-api'
import { createMentionSearch, type MentionSearchState } from './search'

const RESULT: AutocompleteResult = { products: [], categories: [{ slug: 'whey', name: 'Whey', productCount: 3 }] }

function harness() {
  const states: MentionSearchState[] = []
  const calls: Array<{ query: string; signal: AbortSignal; resolve: (value: FetchResult<AutocompleteResult>) => void }> = []
  const search = createMentionSearch({
    fetch: (query, signal) => new Promise(resolve => { calls.push({ query, signal, resolve }) }),
    onState: state => { states.push(state) },
  })
  return { search, states, calls }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('createMentionSearch', () => {
  it('waits 200 ms after the last keystroke and fetches once', () => {
    const { search, calls } = harness()
    search.query('w')
    search.query('wh')
    search.query('whey')
    vi.advanceTimersByTime(199)
    expect(calls).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(calls.map(call => call.query)).toEqual(['whey'])
  })

  it('reports loading and then the result', async () => {
    const { search, states, calls } = harness()
    search.query('whey')
    vi.advanceTimersByTime(200)
    calls[0]?.resolve({ ok: true, data: RESULT })
    await vi.runAllTimersAsync()
    expect(states).toEqual([
      { status: 'loading', query: 'whey' },
      { status: 'done', query: 'whey', result: RESULT },
    ])
  })

  it('aborts an older request and ignores its late result', async () => {
    const { search, states, calls } = harness()
    search.query('wh')
    vi.advanceTimersByTime(200)
    search.query('whey')
    expect(calls[0]?.signal.aborted).toBe(true)
    vi.advanceTimersByTime(200)
    calls[0]?.resolve({ ok: true, data: RESULT })
    calls[1]?.resolve({ ok: false, status: 500 })
    await vi.runAllTimersAsync()
    expect(states.at(-1)).toEqual({ status: 'error', query: 'whey' })
    expect(states.some(state => state.status === 'done')).toBe(false)
  })

  it('aborts after 8 seconds', () => {
    const { search, calls } = harness()
    search.query('whey')
    vi.advanceTimersByTime(200 + 8000)
    expect(calls[0]?.signal.aborted).toBe(true)
  })

  it('reports idle on cancel and drops the pending result', async () => {
    const { search, states, calls } = harness()
    search.query('whey')
    vi.advanceTimersByTime(200)
    search.cancel()
    calls[0]?.resolve({ ok: true, data: RESULT })
    await vi.runAllTimersAsync()
    expect(states.at(-1)).toEqual({ status: 'idle' })
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/search.test.ts`
Expected: FAIL. Vite cannot resolve `./search`.

- [ ] **Step 3: Write the code**

Create `src/lib/mentions/search.ts`:

```ts
import type { AutocompleteResult, FetchResult } from '../catalog-api'
import { SEARCH_DELAY_MS, SEARCH_TIMEOUT_MS } from './rules'

export type MentionSearchState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'done'; query: string; result: AutocompleteResult }
  | { status: 'error'; query: string }

export interface MentionSearchDeps {
  fetch: (query: string, signal: AbortSignal) => Promise<FetchResult<AutocompleteResult>>
  onState: (state: MentionSearchState) => void
  delayMs?: number
  timeoutMs?: number
}

export interface MentionSearch {
  /** Search for the text after @. A newer call replaces an older one (spec 04b R4). */
  query: (text: string) => void
  /** Stop all work and report idle. */
  cancel: () => void
}

export function createMentionSearch(deps: MentionSearchDeps): MentionSearch {
  const delayMs = deps.delayMs ?? SEARCH_DELAY_MS
  const timeoutMs = deps.timeoutMs ?? SEARCH_TIMEOUT_MS
  let delay: ReturnType<typeof setTimeout> | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null
  let controller: AbortController | null = null
  let generation = 0

  function stop(): void {
    if (delay) clearTimeout(delay)
    if (timeout) clearTimeout(timeout)
    delay = null
    timeout = null
    controller?.abort()
    controller = null
  }

  function run(text: string, id: number): void {
    const current = new AbortController()
    controller = current
    timeout = setTimeout(() => current.abort(), timeoutMs)
    deps.onState({ status: 'loading', query: text })
    void deps.fetch(text, current.signal).then(result => {
      if (id !== generation) return
      if (timeout) clearTimeout(timeout)
      timeout = null
      controller = null
      deps.onState(result.ok ? { status: 'done', query: text, result: result.data } : { status: 'error', query: text })
    })
  }

  return {
    query(text: string) {
      stop()
      generation += 1
      const id = generation
      delay = setTimeout(() => {
        delay = null
        run(text, id)
      }, delayMs)
    },
    cancel() {
      stop()
      generation += 1
      deps.onState({ status: 'idle' })
    },
  }
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/search.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
npm run typecheck
npm test
git add src/lib/mentions/search.ts src/lib/mentions/search.test.ts
git commit -m "Add the @ search controller: 200 ms pause, abort, and 8 s limit (spec 04b R4).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 88 tests pass.

### Task 5: Draft check

**Files:**
- Create: `src/lib/mentions/draft.ts`
- Create: `src/lib/mentions/draft.test.ts`

**Interfaces:**
- Consumes: `mentionsFromHtml` (Task 1). `findSensitive`, `sensitiveAlert`, and `SENSITIVE_ALERT_TITLE` from `sensitive.ts` (PR #10). `MAX_MENTIONS`, `MAX_MESSAGE_CHARS`, `MESSAGE_COUNTER_FROM`, and `MESSAGE_TOO_LONG` from `rules.ts`.
- Produces:
  - `type DraftCheck = { kind: 'empty' } | { kind: 'too_long'; message: string } | { kind: 'confirm'; title: string; body: string; text: string; mentions: MentionData[] } | { kind: 'send'; text: string; mentions: MentionData[] }`
  - `checkDraft(text: string, html: string): DraftCheck`
  - `canStartMention(html: string): boolean`. It is false with 10 mentions in the field.
  - `counterLabel(length: number): string | null`, for example `"7,500 / 8,000"`.

- [ ] **Step 1: Write the test**

Create `src/lib/mentions/draft.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { canStartMention, checkDraft, counterLabel } from './draft'

const WHEY = '<mention text="@Whey" indicator="@" data-id="p2" data-type="product">@Whey</mention>'
const html = (body: string) => `<html>\n<p>${body}</p>\n</html>`

describe('checkDraft', () => {
  it('does nothing for an empty or blank draft', () => {
    expect(checkDraft('   ', html(''))).toEqual({ kind: 'empty' })
  })

  it('blocks a draft over 8,000 characters', () => {
    expect(checkDraft('a'.repeat(8001), html(''))).toEqual({ kind: 'too_long', message: 'Messages can have 8,000 characters at most' })
    expect(checkDraft('a'.repeat(8000), html('')).kind).toBe('send')
  })

  it('sends the trimmed text and the mentions', () => {
    expect(checkDraft('  Is @Whey good?  ', html(`Is ${WHEY} good?`))).toEqual({
      kind: 'send',
      text: 'Is @Whey good?',
      mentions: [{ id: 'p2', type: 'product', label: 'Whey' }],
    })
  })

  it('asks before it sends a card number', () => {
    expect(checkDraft('my card is 4111 1111 1111 1111', html('my card is 4111 1111 1111 1111'))).toEqual({
      kind: 'confirm',
      title: 'Send this message?',
      body: 'It looks like it has a card number. Kyaloon does not need this in the chat.',
      text: 'my card is 4111 1111 1111 1111',
      mentions: [],
    })
  })
})

describe('canStartMention', () => {
  it('allows up to 9 mentions in the field and stops at 10', () => {
    const tags = (count: number) => Array.from({ length: count }, (_, index) =>
      `<mention text="@P${index}" indicator="@" data-id="p${index}" data-type="product">@P${index}</mention>`).join(' ')
    expect(canStartMention(html(tags(9)))).toBe(true)
    expect(canStartMention(html(tags(10)))).toBe(false)
  })
})

describe('counterLabel', () => {
  it('shows nothing below 7,500 characters', () => {
    expect(counterLabel(7499)).toBeNull()
  })

  it('shows the count from 7,500 on', () => {
    expect(counterLabel(7500)).toBe('7,500 / 8,000')
    expect(counterLabel(8123)).toBe('8,123 / 8,000')
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/draft.test.ts`
Expected: FAIL. Vite cannot resolve `./draft`.

- [ ] **Step 3: Write the code**

Create `src/lib/mentions/draft.ts`:

```ts
import type { MentionData } from '../chat-types'
import { mentionsFromHtml } from './html'
import { MAX_MENTIONS, MAX_MESSAGE_CHARS, MESSAGE_COUNTER_FROM, MESSAGE_TOO_LONG } from './rules'
import { findSensitive, SENSITIVE_ALERT_TITLE, sensitiveAlert } from './sensitive'

export type DraftCheck =
  | { kind: 'empty' }
  | { kind: 'too_long'; message: string }
  | { kind: 'confirm'; title: string; body: string; text: string; mentions: MentionData[] }
  | { kind: 'send'; text: string; mentions: MentionData[] }

/** What Send does with the draft (spec 04b R6, R7, R8, R17, R18). Length is in UTF-16 units, as String.length counts. */
export function checkDraft(text: string, html: string): DraftCheck {
  const trimmed = text.trim()
  if (trimmed.length === 0) return { kind: 'empty' }
  if (trimmed.length > MAX_MESSAGE_CHARS) return { kind: 'too_long', message: MESSAGE_TOO_LONG }
  const mentions = mentionsFromHtml(html)
  const kinds = findSensitive(trimmed, mentions)
  if (kinds.length > 0) {
    return { kind: 'confirm', title: SENSITIVE_ALERT_TITLE, body: sensitiveAlert(kinds), text: trimmed, mentions }
  }
  return { kind: 'send', text: trimmed, mentions }
}

/** False when the field already holds 10 mentions (spec 04b R6). */
export function canStartMention(html: string): boolean {
  return mentionsFromHtml(html).length < MAX_MENTIONS
}

function grouped(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** The counter from 7,500 characters on, for example "7,600 / 8,000". Null below that. */
export function counterLabel(length: number): string | null {
  if (length < MESSAGE_COUNTER_FROM) return null
  return `${grouped(length)} / ${grouped(MAX_MESSAGE_CHARS)}`
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/draft.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
npm run typecheck
npm test
git add src/lib/mentions/draft.ts src/lib/mentions/draft.test.ts
git commit -m "Add the draft check for Send: limits, mentions, and the data warning.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 95 tests pass.

### Task 6: Pick list and composer

**Files:**
- Create: `src/components/chat/composer/MentionPickList.tsx`
- Create: `src/components/chat/composer/ChatComposer.tsx`
- Modify: `src/ui-guard.test.ts`

**Interfaces:**
- Consumes: `createMentionSearch` (Task 4), `checkDraft`, `canStartMention`, `counterLabel` (Task 5), `fetchAutocomplete` (PR #10), `cssColor` (plan 04c), and `SendMessageOpts` from `src/lib/chat-types.ts`.
- Produces:
  - `MentionPickList({ state: MentionSearchState; onPick: (item: MentionData) => void })`
  - `ChatComposer({ disabled: boolean; placeholder: string; onSend: (text: string, opts: SendMessageOpts) => void; trailing?: ReactNode })`. `trailing` shows after the Send button. The chat screen puts the End button there.

How the composer works:
1. `onStartMention` opens the search. If the field has 10 mentions, it closes the search. Then the toast "You can mention up to 10 products" shows (spec R6).
2. `onChangeMention` searches for the text after `@`. `onEndMention` closes the list.
3. A tap on a row calls `setMention('@', '@' + label, { 'data-id', 'data-type' })` (spec R5).
4. Send reads `getHTML()` and runs `checkDraft`. A draft over 8,000 characters shows a toast. A hit of the data check shows the iOS alert, with "Edit" as the default (spec R18).
5. After a send, `setValue('')` clears the field (spec R8).

- [ ] **Step 1: Add the two files to the guard test**

```bash
git apply <<'PATCH'
--- a/src/ui-guard.test.ts
+++ b/src/ui-guard.test.ts
@@ -4,11 +4,14 @@
 import signIn from '../app/sign-in.tsx?raw'
 import chatMarkdown from './components/chat/ChatMarkdown.tsx?raw'
 import chatScreen from './components/chat/ChatScreen.tsx?raw'
+import chatComposer from './components/chat/composer/ChatComposer.tsx?raw'
+import mentionPickList from './components/chat/composer/MentionPickList.tsx?raw'
 import toolCards from './components/chat/ToolCards.tsx?raw'
 
 /**
  * Spec 04c R11 and R12: these files use kit components and theme classes only.
- * styles = how many style={{ … }} blocks the file may keep. Each one holds a safe-area inset or flex: 1 only.
+ * styles = how many style={{ … }} blocks the file may keep. Each one holds a safe-area inset or flex: 1,
+ * or styles an enriched-html view, which takes no className. Colors in a style come from CSS variables.
  */
 const MIGRATED: Array<{ file: string; source: string; styles: number }> = [
   { file: 'app/_layout.tsx', source: layout, styles: 1 },
@@ -17,6 +20,8 @@
   { file: 'src/components/chat/ChatScreen.tsx', source: chatScreen, styles: 2 },
   { file: 'src/components/chat/ToolCards.tsx', source: toolCards, styles: 0 },
   { file: 'src/components/chat/ChatMarkdown.tsx', source: chatMarkdown, styles: 0 },
+  { file: 'src/components/chat/composer/ChatComposer.tsx', source: chatComposer, styles: 1 },
+  { file: 'src/components/chat/composer/MentionPickList.tsx', source: mentionPickList, styles: 0 },
 ]
 
 describe('04c UI guard', () => {
PATCH
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/ui-guard.test.ts`
Expected: FAIL. Vite cannot resolve the two `?raw` imports.

- [ ] **Step 3: Write the pick list**

Create `src/components/chat/composer/MentionPickList.tsx`:

```tsx
import { Image, ScrollView, Text, View } from 'react-native'
import { ListGroup, Spinner } from 'heroui-native'
import type { MentionData } from '../../../lib/chat-types'
import { NO_MATCHING_PRODUCTS } from '../../../lib/mentions/rules'
import type { MentionSearchState } from '../../../lib/mentions/search'
import { scoreOutOf } from '../../../lib/score-scale'

/** The @ pick list above the field (spec 04b R4, R5). */
export function MentionPickList({ state, onPick }: { state: MentionSearchState; onPick: (item: MentionData) => void }) {
  if (state.status === 'idle') return null
  if (state.status === 'loading') {
    return (
      <View className="max-h-60 border-t border-border bg-surface p-4 items-center">
        <Spinner size="sm" />
      </View>
    )
  }
  if (state.status === 'error' || (state.result.products.length === 0 && state.result.categories.length === 0)) {
    return (
      <View className="max-h-60 border-t border-border bg-surface p-4">
        <Text className="text-field-placeholder">{NO_MATCHING_PRODUCTS}</Text>
      </View>
    )
  }
  const { products, categories } = state.result
  return (
    <View className="max-h-60 border-t border-border bg-surface">
      <ScrollView keyboardShouldPersistTaps="always">
        <ListGroup>
          {products.map(product => (
            <ListGroup.Item key={product.id} onPress={() => onPick({ id: product.id, type: 'product', label: product.name })}>
              <ListGroup.ItemPrefix>
                {product.imageUrl ? (
                  <Image source={{ uri: product.imageUrl }} className="w-9 h-9 rounded-md bg-background" />
                ) : (
                  <View className="w-9 h-9 rounded-md bg-background" />
                )}
              </ListGroup.ItemPrefix>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle>{product.name}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription>
                  {[product.brand, product.score != null ? scoreOutOf(product.score, product.rubricVersion) : null].filter(Boolean).join(' · ')}
                </ListGroup.ItemDescription>
              </ListGroup.ItemContent>
            </ListGroup.Item>
          ))}
          {categories.map(category => (
            <ListGroup.Item key={category.slug} onPress={() => onPick({ id: category.slug, type: 'category', label: category.name })}>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle>{category.name}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription>Category</ListGroup.ItemDescription>
              </ListGroup.ItemContent>
            </ListGroup.Item>
          ))}
        </ListGroup>
      </ScrollView>
    </View>
  )
}
```

- [ ] **Step 4: Write the composer**

Create `src/components/chat/composer/ChatComposer.tsx`. The field has one `style` block, because an enriched-html view takes no `className`. Its colors come from `useCSSVariable`.

```tsx
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Text, View } from 'react-native'
import { Button, useToast } from 'heroui-native'
import { EnrichedTextInput, type EnrichedTextInputInstance, type OnChangeMentionEvent } from 'react-native-enriched-html'
import { useCSSVariable } from 'uniwind'
import { fetchAutocomplete } from '../../../lib/catalog-api'
import type { MentionData, SendMessageOpts } from '../../../lib/chat-types'
import { cssColor } from '../../../lib/css-color'
import { canStartMention, checkDraft, counterLabel } from '../../../lib/mentions/draft'
import { TOO_MANY_MENTIONS } from '../../../lib/mentions/rules'
import { createMentionSearch, type MentionSearchState } from '../../../lib/mentions/search'
import { MentionPickList } from './MentionPickList'

// About 5 lines of 16 pt text (spec 04b R2).
const FIELD_MAX_HEIGHT = 120

export interface ChatComposerProps {
  disabled: boolean
  placeholder: string
  onSend: (text: string, opts: SendMessageOpts) => void
  /** Shown after the Send button, for example the End button. */
  trailing?: ReactNode
}

export function ChatComposer({ disabled, placeholder, onSend, trailing }: ChatComposerProps) {
  const ref = useRef<EnrichedTextInputInstance>(null)
  const mentionAllowed = useRef(true)
  const { toast } = useToast()
  const [text, setText] = useState('')
  const [search, setSearch] = useState<MentionSearchState>({ status: 'idle' })
  const searcher = useMemo(() => createMentionSearch({ fetch: fetchAutocomplete, onState: setSearch }), [])
  useEffect(() => () => searcher.cancel(), [searcher])
  const [placeholderColor, foreground, surface, border, accent, mention] = useCSSVariable([
    '--color-field-placeholder',
    '--color-foreground',
    '--color-surface',
    '--color-border',
    '--color-accent',
    '--color-mention',
  ]).map(cssColor)
  const counter = counterLabel(text.length)

  const pick = (item: MentionData) => {
    ref.current?.setMention('@', `@${item.label}`, { 'data-id': item.id, 'data-type': item.type })
    searcher.cancel()
  }

  const send = async () => {
    const html = (await ref.current?.getHTML()) ?? ''
    const check = checkDraft(text, html)
    if (check.kind === 'empty') return
    if (check.kind === 'too_long') {
      toast.show({ label: check.message, variant: 'danger' })
      return
    }
    const commit = () => {
      searcher.cancel()
      onSend(check.text, { mentions: check.mentions })
      ref.current?.setValue('')
      setText('')
    }
    if (check.kind === 'send') {
      commit()
      return
    }
    Alert.alert(check.title, check.body, [
      { text: 'Edit', style: 'cancel', isPreferred: true },
      { text: 'Send anyway', onPress: commit },
    ])
  }

  return (
    <View>
      <MentionPickList state={search} onPick={pick} />
      <View className="flex-row gap-2 px-3 pt-3 items-end">
        <EnrichedTextInput
          ref={ref}
          editable={!disabled}
          placeholder={placeholder}
          placeholderTextColor={placeholderColor}
          mentionIndicators={['@']}
          autoCorrect
          spellCheck
          submitBehavior="newline"
          scrollEnabled
          htmlStyle={{ mention: { '@': { color: accent, backgroundColor: mention } } }}
          onChangeText={event => setText(event.nativeEvent.value)}
          onStartMention={() => {
            mentionAllowed.current = true
            searcher.query('')
            void ref.current?.getHTML().then(html => {
              if (canStartMention(html)) return
              mentionAllowed.current = false
              searcher.cancel()
              toast.show({ label: TOO_MANY_MENTIONS })
            })
          }}
          onChangeMention={(event: OnChangeMentionEvent) => {
            if (mentionAllowed.current) searcher.query(event.text)
          }}
          onEndMention={() => searcher.cancel()}
          style={{
            flex: 1,
            minHeight: 44,
            maxHeight: FIELD_MAX_HEIGHT,
            fontSize: 16,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: border,
            backgroundColor: surface,
            color: foreground,
          }}
        />
        <Button onPress={() => { void send() }} isDisabled={disabled || text.trim().length === 0}>
          <Button.Label>Send</Button.Label>
        </Button>
        {trailing}
      </View>
      {counter ? <Text className="px-4 pt-1 text-xs text-field-placeholder">{counter}</Text> : null}
    </View>
  )
}
```

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run src/ui-guard.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 6: Run the checks and commit**

```bash
npm run typecheck
npm test
git add src/ui-guard.test.ts src/components/chat/composer
git commit -m "Add the composer with @ mentions and the pick list (spec 04b R2 to R8, R17, R18).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 97 tests pass.

### Task 7: Sent message text and product sheet

**Files:**
- Create: `src/components/chat/UserMessageText.tsx`
- Create: `src/components/chat/ProductSheet.tsx`
- Modify: `src/ui-guard.test.ts`

**Interfaces:**
- Consumes: `htmlForMentions` (Task 1), `fetchProductSheet` (PR #10), `scoreOutOf`, `scoreTone` (Task 2), and the score ink classes of plan 04c (`text-score-green-ink` and the others).
- Produces:
  - `UserMessageText({ text: string; mentions: MentionData[] | undefined; onOpenProduct: (id: string) => void })`
  - `ProductSheet({ productId: string | null; onClose: () => void })`. The sheet is open while `productId` is not null.

- [ ] **Step 1: Add the two files to the guard test**

```bash
git apply <<'PATCH'
--- a/src/ui-guard.test.ts
+++ b/src/ui-guard.test.ts
@@ -6,7 +6,9 @@
 import chatScreen from './components/chat/ChatScreen.tsx?raw'
 import chatComposer from './components/chat/composer/ChatComposer.tsx?raw'
 import mentionPickList from './components/chat/composer/MentionPickList.tsx?raw'
+import productSheet from './components/chat/ProductSheet.tsx?raw'
 import toolCards from './components/chat/ToolCards.tsx?raw'
+import userMessageText from './components/chat/UserMessageText.tsx?raw'
 
 /**
  * Spec 04c R11 and R12: these files use kit components and theme classes only.
@@ -22,6 +24,8 @@
   { file: 'src/components/chat/ChatMarkdown.tsx', source: chatMarkdown, styles: 0 },
   { file: 'src/components/chat/composer/ChatComposer.tsx', source: chatComposer, styles: 1 },
   { file: 'src/components/chat/composer/MentionPickList.tsx', source: mentionPickList, styles: 0 },
+  { file: 'src/components/chat/UserMessageText.tsx', source: userMessageText, styles: 1 },
+  { file: 'src/components/chat/ProductSheet.tsx', source: productSheet, styles: 0 },
 ]
 
 describe('04c UI guard', () => {
PATCH
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/ui-guard.test.ts`
Expected: FAIL. Vite cannot resolve the two `?raw` imports.

- [ ] **Step 3: Write the sent message text**

Create `src/components/chat/UserMessageText.tsx`. A message with no mentions keeps the plain `Text` of today.

```tsx
import { Text } from 'react-native'
import { EnrichedText, type OnMentionPressEvent } from 'react-native-enriched-html'
import { useCSSVariable } from 'uniwind'
import type { MentionData } from '../../lib/chat-types'
import { cssColor } from '../../lib/css-color'
import { htmlForMentions } from '../../lib/mentions/html'

/** A sent user message. Mentions show in the field colors, and a product mention opens the sheet (spec 04b R15). */
export function UserMessageText({ text, mentions, onOpenProduct }: {
  text: string
  mentions: MentionData[] | undefined
  onOpenProduct: (id: string) => void
}) {
  const [foreground, accent, mention] = useCSSVariable(['--color-foreground', '--color-accent', '--color-mention']).map(cssColor)
  if (!mentions || mentions.length === 0) return <Text className="text-foreground">{text}</Text>
  return (
    <EnrichedText
      style={{ color: foreground, fontSize: 14 }}
      htmlStyle={{ mention: { '@': { color: accent, backgroundColor: mention } } }}
      onMentionPress={(event: OnMentionPressEvent) => {
        // The package gives the attributes without the data- prefix.
        const id = event.attributes.id
        if (event.attributes.type === 'product' && id) onOpenProduct(id)
      }}
    >
      {htmlForMentions(text, mentions)}
    </EnrichedText>
  )
}
```

- [ ] **Step 4: Write the product sheet**

Create `src/components/chat/ProductSheet.tsx`. The state has a key of the product id and the attempt number. A new product shows the spinner, not the last product. While the sheet closes, it keeps its last content.

```tsx
import { useEffect, useState } from 'react'
import { Image, Text, View } from 'react-native'
import { BottomSheet, Button, Chip, Spinner } from 'heroui-native'
import { fetchProductSheet } from '../../lib/catalog-api'
import type { ChatProductContext } from '../../lib/chat-types'
import { PRODUCT_LOAD_FAILED, PRODUCT_MISSING, TRY_AGAIN } from '../../lib/mentions/rules'
import { scoreOutOf, scoreTone, type ScoreTone } from '../../lib/score-scale'

// Text colors for a score on a light surface. Full class names, so Tailwind finds them.
const SCORE_INK: Record<ScoreTone, string> = {
  green: 'text-score-green-ink',
  gold: 'text-score-gold-ink',
  orange: 'text-score-orange-ink',
  red: 'text-score-red-ink',
}

type SheetState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed' }
  | { status: 'ready'; product: ChatProductContext }

/** The product sheet (spec 04b R16). No buy button and no web link. */
export function ProductSheet({ productId, onClose }: { productId: string | null; onClose: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; state: SheetState } | null>(null)
  const key = productId ? `${productId}:${attempt}` : null

  useEffect(() => {
    if (!productId || !key) return
    const controller = new AbortController()
    void fetchProductSheet(productId, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.ok) setLoaded({ key, state: { status: 'ready', product: result.data } })
      else setLoaded({ key, state: result.status === 404 ? { status: 'missing' } : { status: 'failed' } })
    })
    return () => controller.abort()
  }, [productId, key])

  // While the sheet closes, productId is null. Keep the last content, so the sheet does not go blank.
  const state: SheetState = loaded && (key === null || loaded.key === key) ? loaded.state : { status: 'loading' }

  return (
    <BottomSheet isOpen={productId !== null} onOpenChange={open => { if (!open) onClose() }}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content>
          {state.status === 'loading' ? (
            <View className="p-6 items-center">
              <Spinner />
            </View>
          ) : null}
          {state.status === 'missing' ? <Text className="p-6 text-muted">{PRODUCT_MISSING}</Text> : null}
          {state.status === 'failed' ? (
            <View className="p-6 gap-3">
              <Text className="text-muted">{PRODUCT_LOAD_FAILED}</Text>
              <Button variant="outline" onPress={() => setAttempt(count => count + 1)}>
                <Button.Label>{TRY_AGAIN}</Button.Label>
              </Button>
            </View>
          ) : null}
          {state.status === 'ready' ? <ProductDetails product={state.product} /> : null}
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  )
}

function ProductDetails({ product }: { product: ChatProductContext }) {
  const price = product.primary_buy_link?.price_inr
  const badges = [product.safety_status, product.quality_verification_status].filter((value): value is string => Boolean(value))
  return (
    <View className="p-5 gap-3">
      <View className="flex-row gap-4">
        {product.image_url ? <Image source={{ uri: product.image_url }} className="w-20 h-20 rounded-lg bg-background" /> : null}
        <View className="flex-1 gap-1">
          <Text className="text-xs text-field-placeholder">{product.brand}</Text>
          <BottomSheet.Title>{product.product_name}</BottomSheet.Title>
          {price != null ? <Text className="text-foreground">₹{price}</Text> : null}
        </View>
      </View>
      {product.final_score != null ? (
        <Text className={`text-xl font-bold ${SCORE_INK[scoreTone(product.final_score, product.rubric_version)]}`}>
          {scoreOutOf(product.final_score, product.rubric_version)}
        </Text>
      ) : null}
      {badges.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {badges.map(badge => (
            <Chip key={badge} variant="soft" size="sm">
              <Chip.Label>{badge}</Chip.Label>
            </Chip>
          ))}
        </View>
      ) : null}
    </View>
  )
}
```

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run src/ui-guard.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 6: Run the checks and commit**

```bash
npm run typecheck
npm test
git add src/ui-guard.test.ts src/components/chat/UserMessageText.tsx src/components/chat/ProductSheet.tsx
git commit -m "Show mentions in sent messages, and add the product sheet (spec 04b R15, R16).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: 0 type errors. 99 tests pass.

### Task 8: Connect the chat screen

**Files:**
- Modify: `src/components/chat/ChatScreen.tsx`

**Interfaces:**
- Consumes: `ChatComposer` (Task 6), `UserMessageText` and `ProductSheet` (Task 7), `KeyboardChatScrollView`, `KeyboardStickyView`, and `KeyboardController` from `react-native-keyboard-controller`.
- Produces: the finished chat screen.

The changes:
- The root is a `View`. The `KeyboardAvoidingView`, the `Keyboard` listener, the draft state, and the `TextInput` go away (spec R9).
- `KeyboardChatScrollView` replaces the `ScrollView`. A drag on the list closes the keyboard (`keyboardDismissMode="interactive"`). A tap on the list calls `KeyboardController.dismiss()`, which also blurs the field (spec R11).
- `KeyboardStickyView` holds the question card, "Start a new chat", and the composer. The offset `insets.bottom - 8` gives an 8 pt gap above the keyboard (spec R10). With the keyboard hidden, the composer sits on the safe-area inset.
- A user bubble shows `UserMessageText`. A tap on a product mention opens `ProductSheet`.
- The guard count for this file stays 2: the two `style` blocks hold the safe-area insets.

- [ ] **Step 1: Write the screen**

Replace the contents of `src/components/chat/ChatScreen.tsx` with:

```tsx
import { useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Redirect } from 'expo-router'
import { Button, ListGroup, Spinner } from 'heroui-native'
import {
  KeyboardChatScrollView,
  KeyboardController,
  KeyboardStickyView,
  type KeyboardChatScrollViewRef,
} from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../../lib/auth-context'
import type { AgentStep } from '../../lib/chat/agent-steps'
import type { ChatMessage, ToolUseContent, UserProfile } from '../../lib/chat-types'
import { ChatMarkdown } from './ChatMarkdown'
import { useChatContext } from './ChatProvider'
import { ChatComposer } from './composer/ChatComposer'
import { ProductSheet } from './ProductSheet'
import {
  ConversationStartersCard,
  MultipleChoiceCard,
  ProductComparisonCard,
  ProductDetailCard,
  ProductRecommendationsCard,
  ProductRenderCard,
  ProfileFormCard,
  SafetyVerdictCard,
  SupplementSuggestionsCard,
} from './ToolCards'
import { UserMessageText } from './UserMessageText'

// Spec 04b R10: the gap between the composer and the keyboard.
const KEYBOARD_GAP = 8

function toolContent(message: ChatMessage): ToolUseContent | null {
  if (message.role !== 'tool_use' || typeof message.content === 'string' || !('tool_type' in message.content)) return null
  return message.content
}

function ChatTool({ message, pendingId, onSend }: { message: ChatMessage; pendingId: string | null; onSend: (text: string) => void }) {
  const { submitToolUse } = useChatContext()
  const content = toolContent(message)
  if (!content) return null
  if (content.tool_type === 'user_profile_form_submission' || content.tool_type === 'multiple_choice_answers') return null
  if (content.tool_type === 'multiple_choice_questions' && content.tool_use_id === pendingId && !content.submitted) return null
  switch (content.tool_type) {
    case 'product_render':
      return <ProductRenderCard content={content} />
    case 'product_recommendations':
      return <ProductRecommendationsCard content={content} />
    case 'product_detail_inline':
      return <ProductDetailCard content={content} />
    case 'product_comparison_inline':
      return <ProductComparisonCard products={content.products} verdict={content.verdict} />
    case 'supplement_suggestions':
      return <SupplementSuggestionsCard content={content} />
    case 'multiple_choice_questions':
      return <MultipleChoiceCard content={content} />
    case 'safety_verdict':
      return <SafetyVerdictCard content={content} />
    case 'conversation_starters':
      return <ConversationStartersCard content={content} onPick={onSend} />
    case 'user_profile_form':
      return (
        <ProfileFormCard
          content={content}
          onSubmit={(profile: UserProfile) => {
            void submitToolUse({ tool_type: 'user_profile_form_submission', data: profile })
          }}
        />
      )
    default:
      return <Text className="text-field-placeholder">Unsupported content type.</Text>
  }
}

function stepsFrom(messages: ChatMessage[]): AgentStep[] {
  return messages.flatMap(message => {
    if (message.role !== 'agent_steps' || typeof message.content === 'string' || !('steps' in message.content)) return []
    return message.content.steps
  })
}

export function ChatScreen() {
  const insets = useSafeAreaInsets()
  const { user, loading, signOut } = useAuth()
  const {
    activeEntry,
    conversations,
    isInitialized,
    isHistoryOpen,
    toggleHistory,
    sendMessage,
    submitMcqAnswers,
    switchConversation,
    createConversation,
    endActiveChat,
  } = useChatContext()
  const [sheetProductId, setSheetProductId] = useState<string | null>(null)
  const scroller = useRef<KeyboardChatScrollViewRef>(null)
  const pinned = useRef(true)
  const messages = activeEntry.messages
  const pending = messages.find(message => {
    const content = toolContent(message)
    return content?.tool_type === 'multiple_choice_questions'
      && content.tool_use_id === activeEntry.pendingToolUseId
      && !content.submitted
  })
  const pendingContent = pending ? toolContent(pending) : null
  const composerDisabled = !isInitialized || loading || activeEntry.isStreaming || activeEntry.chatEnded || Boolean(activeEntry.pendingToolUseId)
  const lastUserFailed = [...messages].reverse().find(message => message.role === 'user')?.status === 'error'
  const lastMessage = messages[messages.length - 1]
  const awaitingResponse = activeEntry.isStreaming && (() => {
    if (!lastMessage) return true
    if (lastMessage.status === 'error') return false
    if (lastMessage.role === 'user') return true
    if (lastMessage.role === 'tool_use' && typeof lastMessage.content !== 'string' && 'tool_type' in lastMessage.content) {
      const toolType = lastMessage.content.tool_type
      return toolType === 'multiple_choice_answers' || toolType === 'user_profile_form_submission'
    }
    return false
  })()
  const pendingTurnId = lastMessage?.turn_id
  const pendingSteps = pendingTurnId ? activeEntry.agentSteps[pendingTurnId] ?? [] : []

  if (!loading && !user) return <Redirect href="/sign-in" />

  // KeyboardController.dismiss() blurs the enriched field. Keyboard.dismiss() does not (spec 04b R11).
  const dismissKeyboard = () => { void KeyboardController.dismiss() }
  // The composer moves up by the keyboard height less this value, so the gap above the keyboard is KEYBOARD_GAP.
  const keyboardOffset = insets.bottom - KEYBOARD_GAP

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-[22px] font-semibold text-accent">Kyaloon</Text>
        <View className="flex-row gap-1">
          <Button variant="ghost" size="sm" onPress={createConversation}>
            <Button.Label>New</Button.Label>
          </Button>
          <Button variant="ghost" size="sm" onPress={toggleHistory}>
            <Button.Label>History</Button.Label>
          </Button>
          <Button variant="ghost" size="sm" onPress={() => { void signOut() }}>
            <Button.Label>Sign out</Button.Label>
          </Button>
        </View>
      </View>

      {isHistoryOpen ? (
        conversations.length === 0 ? (
          <View className="mx-4 mb-2 p-3 rounded-xl bg-surface border border-border">
            <Text className="text-field-placeholder">No saved conversations yet.</Text>
          </View>
        ) : (
          <ListGroup className="mx-4 mb-2">
            {conversations.map(conversation => (
              <ListGroup.Item key={conversation.chat_id} onPress={() => { void switchConversation(conversation.chat_id) }}>
                <ListGroup.ItemContent>
                  <ListGroup.ItemTitle>{conversation.title || 'Untitled chat'}</ListGroup.ItemTitle>
                </ListGroup.ItemContent>
              </ListGroup.Item>
            ))}
          </ListGroup>
        )
      ) : null}

      {!isInitialized || loading ? (
        <View className="flex-1 items-center justify-center">
          <Spinner />
        </View>
      ) : (
        <KeyboardChatScrollView
          ref={scroller}
          className="flex-1"
          contentContainerClassName="p-4 pb-6 grow"
          offset={keyboardOffset}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onScroll={event => {
            const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent
            pinned.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 80
          }}
          scrollEventThrottle={16}
          onContentSizeChange={() => {
            if (pinned.current) scroller.current?.scrollToEnd({ animated: true })
          }}
        >
          <Pressable accessible={false} className="grow" onPress={dismissKeyboard}>
            {activeEntry.loadError ? (
              <Text className="text-danger">
                {activeEntry.loadError === 'forbidden' ? 'You don’t have access to this conversation.' : 'This conversation could not be found.'}
              </Text>
            ) : null}
            {messages.length === 0 && !activeEntry.isStreaming && !activeEntry.loadError ? (
              <View className="flex-1 justify-center py-12">
                <Text className="text-[28px] text-foreground">What can we help with?</Text>
              </View>
            ) : null}
            {messages.map((message, index) => {
              if (message.role === 'user' && typeof message.content === 'string') {
                return (
                  <View key={message.id ?? index} className="self-end max-w-[82%] mb-3 bg-surface rounded-2xl p-3 border border-border">
                    <UserMessageText text={message.content} mentions={message.mentions} onOpenProduct={setSheetProductId} />
                    {message.status === 'error' ? <Text className="text-danger mt-1">Failed to send</Text> : null}
                  </View>
                )
              }
              if (message.role === 'user') return null
              const group = [message]
              let cursor = index + 1
              while (cursor < messages.length && messages[cursor].role !== 'user' && messages[cursor].turn_id === message.turn_id) {
                group.push(messages[cursor])
                cursor++
              }
              if (index > 0 && messages[index - 1].role !== 'user' && messages[index - 1].turn_id === message.turn_id) return null
              const steps = stepsFrom(group)
              const liveSteps = message.turn_id ? activeEntry.agentSteps[message.turn_id] ?? [] : []
              const shownSteps = steps.length > 0 ? steps : liveSteps
              return (
                <View key={message.id ?? index} className="mb-4 gap-1.5">
                  <Text className="text-[11px] tracking-[1px] text-accent">KYALOON</Text>
                  {shownSteps.length > 0 ? (
                    <View className="gap-0.5">
                      {shownSteps.map(step => (
                        <Text key={step.tool_use_id} className="text-field-placeholder">{step.label} · {step.status}</Text>
                      ))}
                    </View>
                  ) : null}
                  {group.map((part, partIndex) => {
                    if (typeof part.content === 'string' && part.role === 'assistant') {
                      if (part.kind === 'reasoning') return null
                      return <ChatMarkdown key={part.id ?? partIndex} content={part.content} />
                    }
                    return <ChatTool key={part.id ?? partIndex} message={part} pendingId={activeEntry.pendingToolUseId} onSend={text => { void sendMessage(text) }} />
                  })}
                </View>
              )
            })}
            {awaitingResponse ? (
              <View className="mb-4 gap-1.5">
                <Text className="text-[11px] tracking-[1px] text-accent">KYALOON</Text>
                {pendingSteps.map(step => (
                  <Text key={step.tool_use_id} className="text-field-placeholder">{step.label} · {step.status}</Text>
                ))}
                {pendingSteps.length === 0 ? <Text className="text-field-placeholder">Thinking…</Text> : <Spinner />}
              </View>
            ) : null}
            {lastUserFailed ? (
              <Text className="text-danger">Couldn't reach the advisor. Check your connection and try again.</Text>
            ) : null}
          </Pressable>
        </KeyboardChatScrollView>
      )}

      <KeyboardStickyView offset={{ closed: 0, opened: keyboardOffset }}>
        <View style={{ paddingBottom: insets.bottom }}>
          {pendingContent && pendingContent.tool_type === 'multiple_choice_questions' ? (
            <View className="px-4">
              <MultipleChoiceCard
                content={pendingContent}
                onSubmit={answers => { void submitMcqAnswers(pendingContent.tool_use_id, answers) }}
              />
            </View>
          ) : null}

          {activeEntry.chatEnded ? (
            <Button variant="ghost" className="m-4" onPress={createConversation}>
              <Button.Label>Start a new chat</Button.Label>
            </Button>
          ) : (
            <ChatComposer
              disabled={composerDisabled}
              placeholder="Ask anything"
              onSend={(text, opts) => { void sendMessage(text, opts) }}
              trailing={messages.length > 0 && !activeEntry.isStreaming ? (
                <Button variant="ghost" size="sm" onPress={endActiveChat}>
                  <Button.Label>End</Button.Label>
                </Button>
              ) : null}
            />
          )}
        </View>
      </KeyboardStickyView>

      <ProductSheet productId={sheetProductId} onClose={() => setSheetProductId(null)} />
    </View>
  )
}
```

- [ ] **Step 2: Run the checks**

```bash
npm run typecheck
npm test
CI=1 npx expo export --platform ios --output-dir /tmp/04b-export
```

Expected: 0 type errors. 99 tests pass. The export passes.

- [ ] **Step 3: Build and open the app on a simulator**

If `.env` is missing, copy it from the main checkout: `cp /Users/rohanmalik/Projects/kyaloon-app/.env .env`. Never copy the `.env` of `midl-journal`.

```bash
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 npx expo run:ios
```

Expected: the app opens. The owner signs in. The agent does not enter credentials.

- [ ] **Step 4: Check the flow on the simulator**

Do these actions in a new chat:

1. Type "@whey". After a short pause, the list shows products and categories above the field (AC1).
2. Tap a product. The field shows "@" and the product name as one mention, in dark green on light green (AC2).
3. Tap Send. The bubble shows the mention, and the field clears (AC3).
4. Close the app and open it again. Open the same chat. The bubble still shows the mention (AC4).
5. Tap the mention. The sheet shows the product. A `v3` product shows its score "out of 10" (AC5). The sheet has no buy button and no web link.
6. Close the sheet. Tap a mention of another product. The sheet shows the spinner and then the new product, never the old product (Review Focus 4).
7. Put 10 mentions in the field. Type "@". The list does not open, and the toast "You can mention up to 10 products" shows (AC6).
8. Type "my card is 4111 1111 1111 1111" and tap Send. The alert "Send this message?" names "a card number". "Edit" keeps the draft. Tap Send again, then "Send anyway". The message goes (AC7).
9. Type "Deliver to pin code 560001" and tap Send. No alert shows (AC8).
10. While a reply streams, tap the field. It takes no text (AC9).
11. Tap the field. The gap between the composer and the keyboard is 8 pt (AC10).
12. Drag the message list down. The keyboard closes, and the field has no cursor. Tap the field, and then tap an empty part of the list. The keyboard closes (R11).
13. Run `python3 -c "print('a' * 8001, end='')" | xcrun simctl pbcopy booted`. Paste in the field. The counter shows "8,001 / 8,000". Tap Send. The toast "Messages can have 8,000 characters at most" shows, and nothing goes (R6).

Expected: each step gives the result above. If a step fails, fix the cause before the commit.

- [ ] **Step 5: Commit**

```bash
git add src/components/chat/ChatScreen.tsx
git commit -m "Use the composer, mention bubbles, product sheet, and chat keyboard layout (spec 04b R9 to R12).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: Open the PR and hand the device checks to the owner

**Files:** none.

**Interfaces:**
- Consumes: Tasks 1 to 8.
- Produces: the 04b PR with the owner checklist for R19 to R21.

- [ ] **Step 1: Push and open the PR**

```bash
git diff origin/rohan/04c-heroui-kit...HEAD | grep -inE "service_role|secret|BEGIN (RSA|EC) PRIVATE KEY|sk-[a-z0-9]" || echo "no secrets found"
git push -u origin rohan/04b-chat-ui
cat > /tmp/04b-pr.md <<'BODY'
## Summary

- Fixes the 8 review findings of PR #10.
- Adds the composer with `@` mentions: `react-native-enriched-html` (nightly), a HeroUI pick list, a counter, and the data warning (spec 04b R1 to R8, R17, R18).
- Shows mentions in sent messages and opens the product sheet (spec R15, R16).
- Uses `react-native-keyboard-controller` for the chat layout (spec R9 to R12).

## Checks

- `npm run typecheck`: 0 errors.
- `npm test`: all tests pass.
- Simulator: AC1 to AC10, and the 8,001-character paste.

## Owner checks on iPhones (R19 to R21)

- [ ] iPhone with iOS 17 and iPhone with the latest iOS: English with autocorrect, dictation, Hindi (Devanagari), Hindi (Transliteration), Japanese (Romaji), emoji, and a paste of 2,000 characters (AC11).
- [ ] VoiceOver reads the field, the pick-list rows, and the mentions in sent messages (AC12).
- [ ] Release build, chat with 50 messages: typing drops no frames (AC13).

If the field fails R19, the fallback is `react-native-controlled-mentions` 3.1.0 (spec section 6.3).

Merge this PR after the 04c PR. Spec: `docs/superpowers/specs/2026-10-02-04b-chat-text-input-v3.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
BODY
gh pr create --base rohan/04c-heroui-kit --head rohan/04b-chat-ui --title "04b: chat text input with @ mentions" --body-file /tmp/04b-pr.md
gh pr list --state open
```

Expected: the secret scan prints "no secrets found". If it prints lines, read each one, and stop if a line holds a key or a token. `gh pr create` prints the PR URL. Tell the owner the URL and the number of open PRs.

- [ ] **Step 2: Give the owner the phone build command**

The owner connects the iPhone, turns on Developer Mode, and runs:

```bash
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 npx expo run:ios --device --configuration Release
```

Expected: the app installs on the iPhone. The owner then does the 3 checks in the PR.

---

## Plan decisions

- **P1. The PR #10 fixes go on this branch, not on PR #10.** The owner's Cursor worktree holds the PR #10 branch with files that are not committed. No screen uses the mention logic before Task 8.
- **P2. `scoreColor` goes away.** It held hex values that `global.css` now holds. `scoreTone` names the band, and theme classes give the color (spec 04c R8).
- **P3. `fetchProductContext` goes away.** `RemoteProduct` uses `fetchProductSheet`, which aborts on unmount. One route has one fetch function.
- **P4. A drag on the list uses the native iOS `keyboardDismissMode="interactive"`.** iOS blurs the field when the keyboard closes. A tap on the list calls `KeyboardController.dismiss()` (spec R11).
- **P5. The field and the sent-message text keep one `style` block each.** An enriched-html view takes no `className`. Their colors come from `useCSSVariable`, so the code has no hex color.
- **P6. The question card and "Start a new chat" go into the `KeyboardStickyView` with the composer.** All bottom controls then move together.
- **P7. The search controller is our code.** `use-debounce` gives only the pause. `@tanstack/react-query` needs a provider and has no pause and no time limit.
- **P8. The sheet state has a key of the product id and the attempt.** This prevents a flash of the last product.
- **P9. `ChatComposer` takes `onSend(text, opts: SendMessageOpts)` and a `trailing` slot.** `SendMessageOpts` is the type that `sendMessage` takes. The composer always sends `{ mentions }`, as spec section 5 shows. The End button goes in `trailing`.

## Unresolved questions

- PR #10 fixes on the 04b branch, not on PR #10: OK?
- R11 drag: native interactive dismiss OK?
- R19 phones (iOS 17 + latest): when?
