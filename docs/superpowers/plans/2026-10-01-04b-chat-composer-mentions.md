# 04b Chat Composer with Mentions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the plain chat `TextInput` with a composer that tags products with `@`, sends their ids in a `mentions` block, shows chips in sent messages, and warns before a send with sensitive data.

**Architecture:** Pure TypeScript modules in `src/lib/mentions/` hold all the behavior: the mention model, the sensitive-data check, the search controller, and the draft store. Vitest tests them in the node environment. Thin React Native components in `src/components/chat/composer/` render this logic. The frame builder and the history decoder carry the `mentions` block.

**Tech Stack:** Expo SDK 58, React Native 0.88.0-rc.3 (New Architecture), Expo Router 58, TypeScript strict, vitest (node environment). No new packages.

**Spec:** Notion "Spec v2 · 04b Chat text input · 2026-10-01": https://app.notion.com/p/3ec0f33f442e8162963ced74c5462b17. R = requirement, AC = acceptance criterion, E = edge case, X = failure mode, D = decision. Read the spec before you start a task.

## Global Constraints

- iOS only (iPhone). Minimum iOS 17.0.
- No new npm packages. The field stays a core React Native `TextInput` (D1).
- TypeScript strict. No `as any`, no `@ts-ignore`.
- Use relative imports. `vitest.config.mts` has no `@/` alias.
- Tests: vitest, node environment, files `src/**/*.test.ts`. A tested module must not import `react-native`.
- Run `npm test` and `npm run typecheck` before each commit. Both must pass.
- Limits: 8,000 characters per message, a counter from 7,000 characters, 10 mentions per message, 100 characters per query.
- Search: a 200 ms debounce and an 8 s timeout.
- Frame: `user_msg.content` is one text block. A `{ type: 'mentions', v: 1, refs }` block follows it only when refs exist. Ranges are UTF-16 indexes.
- Exact copy: placeholder "Ask anything". Hint row "Type @ to tag a product". Question placeholder "Answer the questions above". Empty result "No matching products". Search error "Search is not available" and "Try again". Cap note "You can tag up to 10 products in one message." Alert title "Send this message?", buttons "Edit" and "Send anyway". Sheet errors "Could not load this product" and "This product is no longer listed".
- Out of scope: Send and Stop during a turn, and the message queue (node 19). Server work (node 06). The web. RealDose API changes.
- Never log draft text, query text, labels, ids, or tokens.
- Work on the current `rohan/...` branch. Never commit to `main`. Open one PR at the end (Task 18).
- Write docs and code comments in ASD-STE100 style (CLAUDE.md).

## Review Focus

1. **Backspace right after a chip, with the iOS event order unknown.** If `onSelectionChange` arrives after `onChangeText`, the selection hint is stale. Expected: the text never corrupts, and the chip stays when the edit is ambiguous. Test: Task 5, "keeps the text intact when the event order hides the deleted position".
2. **A pick when text follows the query.** The user moves the cursor into the middle of a message and types a query. Expected: the pick replaces only `@query` and keeps the text after it. Test: Task 4, "replaces only up to the query end".
3. **Phone numbers with a country code.** "+91 98765 43210" and "919876543210" have 12 digits. Expected: no Aadhaar warning when the shape or the Verhoeff check fails. Test: Task 7, "does not flag phone numbers".
4. **A stored message with CR LF line breaks or emoji before a chip.** Expected: UTF-16 ranges match, and a bad ref drops with no crash. Test: Task 9, "matches ranges after emoji and CR LF".
5. **Autocomplete rows with missing fields.** A row can have no brand, no score, or no category. Expected: the parser fills `null` and skips rows with no id or name. Test: Task 10, "fills missing fields with null and skips rows with no id".

---

## File Structure

Create:

- `src/lib/score-scale.ts`: score scale and ink color (port of the web rule).
- `src/lib/text-format.ts`: `stripBrandPrefix` and `formatPrice` (port).
- `src/lib/catalog-api.ts`: typed fetchers for autocomplete, category products, and product context.
- `src/lib/mentions/types.ts`: shared types and limits.
- `src/lib/mentions/refs.ts`: `validRefs` (spec 4.1 rules).
- `src/lib/mentions/query.ts`: `findActiveQuery` (R7).
- `src/lib/mentions/edit.ts`: `applyPick`, `normalizeForSend`, `removedRefs`, `locateEdit`, `applyTextChange`.
- `src/lib/mentions/segment.ts`: `segment`.
- `src/lib/mentions/labels.ts`: VoiceOver labels and the result count.
- `src/lib/mentions/drill.ts`: drill-down filter rules.
- `src/lib/mentions/sensitive.ts`: Luhn, Verhoeff, `findSensitive`, alert text.
- `src/lib/mentions/search.ts`: `createMentionSearch`.
- `src/lib/mentions/drafts.ts`: drafts per chat, in memory.
- `src/components/chat/composer/composer-state.ts`: `composerStateFor`.
- `src/components/chat/composer/flags.ts`: `INLINE_CHIP_SPANS`.
- `src/components/chat/composer/ChipSpans.tsx`: chip spans as nested `Text`.
- `src/components/chat/composer/PickList.tsx`: the pick list and the drill-down.
- `src/components/chat/composer/ChatComposer.tsx`: the composer.
- `src/components/chat/UserBubble.tsx`: a user message with chips.
- `src/components/chat/ProductSheet.tsx`: the product sheet content.
- `src/components/chat/use-reduce-motion.ts`: the Reduce Motion hook.
- `app/product/[id].tsx`: the product sheet route.
- A `*.test.ts` file next to each pure module.

Modify:

- `src/lib/chat-types.ts`: `ChatMessage.mentions`, `SendMessageOpts.mentions`, `ChatProductContext.rubric_version`.
- `src/lib/chat/stream/worker-frames.ts`: the `mentions` block in `user_msg`.
- `src/lib/chat/history-decode.ts`: attach refs to user messages.
- `src/protocol.test.ts`: one new `describe`.
- `src/components/chat/ChatScreen.tsx`: the composer, the bubbles, and the scroll props.
- `app/_layout.tsx`: the sheet screen.

---

### Task 1: Port the score scale and the text helpers

**Files:**
- Create: `src/lib/score-scale.ts`
- Create: `src/lib/text-format.ts`
- Test: `src/lib/score-scale.test.ts`
- Test: `src/lib/text-format.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `scaleFor(version: string | null | undefined): 5 | 10`, `scoreFraction(score: number | null | undefined, version: string | null | undefined): number | null`, `scoreInk(score: number | null | undefined, version: string | null | undefined): string`, `scoreOutOf(score: number, version: string | null | undefined): string`, `stripBrandPrefix(name: string, brand: string | null | undefined): string`, `formatPrice(n: number | null | undefined): string`.

- [ ] **Step 1: Write the failing tests**

`src/lib/score-scale.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { scaleFor, scoreFraction, scoreInk, scoreOutOf } from './score-scale'

describe('score scale', () => {
  it('reads v3 as out of 10 and every other version as out of 5', () => {
    expect(scaleFor('v3')).toBe(10)
    expect(scaleFor('v2')).toBe(5)
    expect(scaleFor('quick-v1')).toBe(5)
    expect(scaleFor(null)).toBe(5)
  })

  it('colors a v3 4.0 red and a v2 4.0 green', () => {
    expect(scoreInk(4, 'v3')).toBe('#B42625')
    expect(scoreInk(4, 'v2')).toBe('#5B772A')
  })

  it('uses grey for a missing score', () => {
    expect(scoreFraction(null, 'v3')).toBeNull()
    expect(scoreInk(null, 'v3')).toBe('#6B7280')
  })

  it('writes the scale in labels', () => {
    expect(scoreOutOf(7.2, 'v3')).toBe('7.2 out of 10')
    expect(scoreOutOf(4, null)).toBe('4.0 out of 5')
  })
})
```

`src/lib/text-format.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { formatPrice, stripBrandPrefix } from './text-format'

describe('text format', () => {
  it('strips the brand from the start of the name and ignores letter case', () => {
    expect(stripBrandPrefix('MuscleBlaze Biozyme Whey', 'muscleblaze')).toBe('Biozyme Whey')
    expect(stripBrandPrefix('Biozyme Whey', 'MuscleBlaze')).toBe('Biozyme Whey')
    expect(stripBrandPrefix('Whey', null)).toBe('Whey')
  })

  it('formats prices in Indian digit groups', () => {
    expect(formatPrice(129999)).toBe('1,29,999')
    expect(formatPrice(null)).toBe('')
  })
})
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/score-scale.test.ts src/lib/text-format.test.ts`
Expected: FAIL, because `./score-scale` and `./text-format` do not exist.

- [ ] **Step 3: Write the modules**

`src/lib/score-scale.ts`:

```typescript
/** Rubric scale. A 'v3' score is out of 10. All other versions, and no version, are out of 5. */
export function scaleFor(version: string | null | undefined): 5 | 10 {
  return version === 'v3' ? 10 : 5
}

export function scoreFraction(score: number | null | undefined, version: string | null | undefined): number | null {
  return score == null ? null : score / scaleFor(version)
}

/** Text color for a score, from the fraction of its own scale. Port of RealDose web/src/lib/score-color.ts. */
export function scoreInk(score: number | null | undefined, version: string | null | undefined): string {
  const fraction = scoreFraction(score, version)
  if (fraction == null) return '#6B7280'
  if (fraction >= 0.7) return '#5B772A'
  if (fraction >= 0.6) return '#88681F'
  if (fraction >= 0.5) return '#A95809'
  return '#B42625'
}

/** For example "8.4 out of 10". */
export function scoreOutOf(score: number, version: string | null | undefined): string {
  return `${score.toFixed(1)} out of ${scaleFor(version)}`
}
```

`src/lib/text-format.ts`:

```typescript
/** Removes the brand name from the start of a product name. Port of RealDose web/src/lib/text-helpers.ts. */
export function stripBrandPrefix(name: string, brand: string | null | undefined): string {
  if (!brand) return name
  if (!name.toLowerCase().startsWith(brand.toLowerCase())) return name
  return name.slice(brand.length).replace(/^\s+/, '')
}

/** Indian digit groups, for example 1,29,999. Port of RealDose web/src/lib/utils.ts. */
export function formatPrice(n: number | null | undefined): string {
  if (n == null) return ''
  return n.toLocaleString('en-IN')
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/score-scale.test.ts src/lib/text-format.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all tests pass, and `tsc` prints no error.

```bash
git add src/lib/score-scale.ts src/lib/score-scale.test.ts src/lib/text-format.ts src/lib/text-format.test.ts
git commit -m "feat(04b): port the score scale and the text helpers"
```

---

### Task 2: Mention types and ref checks

**Files:**
- Create: `src/lib/mentions/types.ts`
- Create: `src/lib/mentions/refs.ts`
- Test: `src/lib/mentions/refs.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: the types `MentionType`, `MentionTarget`, `MentionRef`, `MentionsBlock`, `Draft`, `ActiveQuery`, `TextSelection`, `SensitiveKind`, `SensitiveHit`. The constants `MAX_MENTIONS`, `MAX_MESSAGE_CHARS`, `COUNTER_FROM_CHARS`, `MAX_QUERY_CHARS`, `MAX_LABEL_CHARS`, `EMPTY_DRAFT`. The function `validRefs(text: string, refs: unknown): MentionRef[]`.

- [ ] **Step 1: Write the types**

`src/lib/mentions/types.ts`:

```typescript
export type MentionType = 'product' | 'category'

/** What the pick list gives: one product or category to tag. */
export interface MentionTarget {
  type: MentionType
  id: string
  label: string
}

/** One mention in a draft and in the frame. start and end are UTF-16 indexes. end is exclusive. */
export interface MentionRef extends MentionTarget {
  start: number
  end: number
}

/** The block after the text block in user_msg.content (spec 4.2). */
export interface MentionsBlock {
  type: 'mentions'
  v: 1
  refs: MentionRef[]
}

export interface Draft {
  text: string
  refs: MentionRef[]
}

export interface ActiveQuery {
  /** The index of the '@'. */
  at: number
  /** The text from at + 1 to the cursor. */
  query: string
}

export interface TextSelection {
  start: number
  end: number
}

export type SensitiveKind = 'card' | 'aadhaar' | 'pan' | 'code'

export interface SensitiveHit {
  kind: SensitiveKind
  start: number
  end: number
}

export const MAX_MENTIONS = 10
export const MAX_MESSAGE_CHARS = 8000
export const COUNTER_FROM_CHARS = 7000
export const MAX_QUERY_CHARS = 100
export const MAX_LABEL_CHARS = 300
export const EMPTY_DRAFT: Draft = { text: '', refs: [] }
```

- [ ] **Step 2: Write the failing test**

`src/lib/mentions/refs.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { validRefs } from './refs'
import type { MentionRef } from './types'

const P1 = '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b'
const P2 = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d'
const whey: MentionRef = { type: 'product', id: P1, label: 'Whey', start: 3, end: 8 }

describe('validRefs', () => {
  const text = 'Is @Whey ok?'

  it('keeps a ref whose range holds @label', () => {
    expect(validRefs(text, [whey])).toEqual([whey])
  })

  it('drops a ref whose range does not hold @label', () => {
    expect(validRefs(text, [{ ...whey, start: 2, end: 7 }])).toEqual([])
  })

  it('drops a product ref with an id that is not a UUID', () => {
    expect(validRefs(text, [{ ...whey, id: 'whey' }])).toEqual([])
  })

  it('accepts a category ref with a slug id and drops a bad slug', () => {
    const t = 'Try @Creatine now'
    const creatine: MentionRef = { type: 'category', id: 'creatine', label: 'Creatine', start: 4, end: 13 }
    expect(validRefs(t, [creatine])).toEqual([creatine])
    expect(validRefs(t, [{ ...creatine, id: 'Creatine' }])).toEqual([])
  })

  it('drops a label with < or a line break', () => {
    expect(validRefs('a @x<y b', [{ type: 'product', id: P1, label: 'x<y', start: 2, end: 6 }])).toEqual([])
  })

  it('sorts the refs and drops an overlap', () => {
    const t = '@Whey @Oats'
    const a: MentionRef = { type: 'product', id: P1, label: 'Whey', start: 0, end: 5 }
    const b: MentionRef = { type: 'product', id: P2, label: 'Oats', start: 6, end: 11 }
    expect(validRefs(t, [b, a])).toEqual([a, b])
    expect(validRefs(t, [a, { ...a, id: P2 }])).toEqual([a])
  })

  it('keeps at most 10 refs', () => {
    const t = Array.from({ length: 11 }, () => '@W').join(' ')
    const refs = Array.from({ length: 11 }, (_, i): MentionRef => (
      { type: 'product', id: P1, label: 'W', start: i * 3, end: i * 3 + 2 }
    ))
    expect(validRefs(t, refs)).toHaveLength(10)
  })

  it('returns no refs for a value that is not an array', () => {
    expect(validRefs(text, undefined)).toEqual([])
    expect(validRefs(text, { refs: [] })).toEqual([])
  })
})
```

- [ ] **Step 3: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/refs.test.ts`
Expected: FAIL, because `./refs` does not exist.

- [ ] **Step 4: Write `validRefs`**

`src/lib/mentions/refs.ts`:

```typescript
import { MAX_LABEL_CHARS, MAX_MENTIONS, type MentionRef } from './types'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const BAD_LABEL = /[<>\r\n]/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asRef(value: unknown): MentionRef | null {
  if (!isRecord(value)) return null
  const { type, id, label, start, end } = value
  const kind = type === 'product' || type === 'category' ? type : null
  if (!kind || typeof id !== 'string' || typeof label !== 'string') return null
  if (typeof start !== 'number' || typeof end !== 'number') return null
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null
  if (kind === 'product' && !UUID.test(id)) return null
  if (kind === 'category' && (id.length > 64 || !SLUG.test(id))) return null
  if (label.length < 1 || label.length > MAX_LABEL_CHARS || BAD_LABEL.test(label)) return null
  if (start < 0 || end !== start + 1 + label.length) return null
  return { type: kind, id, label, start, end }
}

/**
 * Spec 4.1. Keeps each ref whose range holds '@' + label.
 * The result is sorted by start, has no overlap, and has at most 10 refs.
 */
export function validRefs(text: string, refs: unknown): MentionRef[] {
  if (!Array.isArray(refs)) return []
  const candidates = refs
    .map(asRef)
    .filter((ref): ref is MentionRef => ref !== null && ref.end <= text.length && text.slice(ref.start, ref.end) === `@${ref.label}`)
    .sort((a, b) => a.start - b.start)
  const out: MentionRef[] = []
  for (const ref of candidates) {
    const previous = out[out.length - 1]
    if (previous && ref.start < previous.end) continue
    out.push(ref)
    if (out.length === MAX_MENTIONS) break
  }
  return out
}
```

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/refs.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 6: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/types.ts src/lib/mentions/refs.ts src/lib/mentions/refs.test.ts
git commit -m "feat(04b): add mention types and the ref check"
```

---

### Task 3: The mention query

**Files:**
- Create: `src/lib/mentions/query.ts`
- Test: `src/lib/mentions/query.test.ts`

**Interfaces:**
- Consumes: `Draft`, `ActiveQuery`, `MentionRef`, `MAX_QUERY_CHARS` (Task 2).
- Produces: `findActiveQuery(draft: Draft, cursor: number): ActiveQuery | null`.

- [ ] **Step 1: Write the failing test**

`src/lib/mentions/query.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { findActiveQuery } from './query'
import type { Draft, MentionRef } from './types'

const ID = '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b'
const d = (text: string, refs: MentionRef[] = []): Draft => ({ text, refs })

describe('findActiveQuery', () => {
  it('starts an empty query right after @', () => {
    expect(findActiveQuery(d('@'), 1)).toEqual({ at: 0, query: '' })
  })

  it('reads the query after a space', () => {
    expect(findActiveQuery(d('Is @bio'), 7)).toEqual({ at: 3, query: 'bio' })
  })

  it('allows spaces inside the query', () => {
    expect(findActiveQuery(d('@whey protein'), 13)).toEqual({ at: 0, query: 'whey protein' })
  })

  it('ignores an @ inside a word (E1)', () => {
    expect(findActiveQuery(d('mail a@b.com'), 8)).toBeNull()
  })

  it('ends the query when a space follows the @ (E2)', () => {
    expect(findActiveQuery(d('@ '), 2)).toBeNull()
    expect(findActiveQuery(d('@ whey'), 6)).toBeNull()
  })

  it('uses the last @ that agrees with R7 (E3)', () => {
    expect(findActiveQuery(d('@a @b'), 5)).toEqual({ at: 3, query: 'b' })
    expect(findActiveQuery(d('@whey a@b'), 9)).toEqual({ at: 0, query: 'whey a@b' })
  })

  it('ends at a line break and starts after one (E5)', () => {
    expect(findActiveQuery(d('@whey\nmore'), 10)).toBeNull()
    expect(findActiveQuery(d('hi\n@wh'), 6)).toEqual({ at: 3, query: 'wh' })
  })

  it('allows 100 query characters and ends at 101 (E4)', () => {
    const q100 = 'a'.repeat(100)
    expect(findActiveQuery(d(`@${q100}`), 101)).toEqual({ at: 0, query: q100 })
    expect(findActiveQuery(d(`@${q100}a`), 102)).toBeNull()
  })

  it('does not reach back across a chip', () => {
    const chip: MentionRef = { type: 'product', id: ID, label: 'Label', start: 0, end: 6 }
    expect(findActiveQuery(d('@Label', [chip]), 6)).toBeNull()
    expect(findActiveQuery(d('@Label x @wh', [chip]), 12)).toEqual({ at: 9, query: 'wh' })
  })

  it('returns null for a cursor out of range', () => {
    expect(findActiveQuery(d('@x'), 0)).toBeNull()
    expect(findActiveQuery(d('@x'), 3)).toBeNull()
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/query.test.ts`
Expected: FAIL, because `./query` does not exist.

- [ ] **Step 3: Write `findActiveQuery`**

`src/lib/mentions/query.ts`:

```typescript
import { MAX_QUERY_CHARS, type ActiveQuery, type Draft, type MentionRef } from './types'

function inChip(refs: MentionRef[], index: number): boolean {
  return refs.some(ref => index >= ref.start && index < ref.end)
}

/**
 * R7. Finds the mention query that ends at the cursor.
 * The query starts at the last '@' that is at the start of the text or after white space.
 * A line break, a chip, or a space right after that '@' ends the search.
 */
export function findActiveQuery(draft: Draft, cursor: number): ActiveQuery | null {
  const { text, refs } = draft
  if (cursor < 1 || cursor > text.length) return null
  const lowest = Math.max(0, cursor - 1 - MAX_QUERY_CHARS)
  for (let i = cursor - 1; i >= lowest; i--) {
    if (inChip(refs, i)) return null
    const ch = text[i]
    if (ch === '\n') return null
    if (ch !== '@') continue
    if (i > 0 && !/\s/.test(text[i - 1])) continue
    const query = text.slice(i + 1, cursor)
    if (query.startsWith(' ')) return null
    return { at: i, query }
  }
  return null
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/query.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/query.ts src/lib/mentions/query.test.ts
git commit -m "feat(04b): find the active mention query"
```

---

### Task 4: Pick, send normalization, and removed refs

**Files:**
- Create: `src/lib/mentions/edit.ts`
- Test: `src/lib/mentions/edit.test.ts`

**Interfaces:**
- Consumes: `validRefs` (Task 2). The types and constants of Task 2.
- Produces: `applyPick(draft: Draft, q: ActiveQuery, target: MentionTarget): { draft: Draft; cursor: number }`, `normalizeForSend(draft: Draft): { text: string; refs: MentionRef[] }`, `removedRefs(previous: MentionRef[], next: MentionRef[]): MentionRef[]`. Task 5 adds more functions to this file.

- [ ] **Step 1: Write the failing test**

`src/lib/mentions/edit.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { applyPick, normalizeForSend, removedRefs } from './edit'
import type { Draft, MentionRef, MentionTarget } from './types'

const P = '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b'
const Q = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d'
const biozyme: MentionTarget = { type: 'product', id: P, label: 'MuscleBlaze Biozyme Performance Whey' }
const short: MentionTarget = { type: 'product', id: P, label: 'Whey' }

describe('applyPick', () => {
  it('replaces @query with @label and one space (AC8)', () => {
    const { draft, cursor } = applyPick({ text: 'Is @bio', refs: [] }, { at: 3, query: 'bio' }, biozyme)
    expect(draft.text).toBe('Is @MuscleBlaze Biozyme Performance Whey ')
    expect(draft.refs).toEqual([{ ...biozyme, start: 3, end: 40 }])
    expect(cursor).toBe(41)
  })

  it('replaces only up to the query end, also when text follows (Review Focus 2)', () => {
    const { draft } = applyPick({ text: 'Is @bio good', refs: [] }, { at: 3, query: 'bio' }, short)
    expect(draft.text).toBe('Is @Whey  good')
    expect(draft.refs).toEqual([{ ...short, start: 3, end: 8 }])
  })

  it('moves a later chip by the change in length', () => {
    const oats: MentionRef = { type: 'product', id: Q, label: 'Oats', start: 5, end: 10 }
    const { draft } = applyPick({ text: '@w x @Oats', refs: [oats] }, { at: 0, query: 'w' }, short)
    expect(draft.text).toBe('@Whey  x @Oats')
    expect(draft.refs[1]).toEqual({ ...oats, start: 9, end: 14 })
  })

  it('changes nothing when the draft has 10 mentions (E15)', () => {
    const refs = Array.from({ length: 10 }, (_, i): MentionRef => ({ type: 'product', id: P, label: 'W', start: i * 3, end: i * 3 + 2 }))
    const text = `${refs.map(() => '@W').join(' ')} @x`
    const before: Draft = { text, refs }
    const { draft } = applyPick(before, { at: text.length - 2, query: 'x' }, biozyme)
    expect(draft).toBe(before)
  })
})

describe('normalizeForSend', () => {
  it('trims the text and moves the ranges (AC13, E13)', () => {
    const draft: Draft = { text: '  @Label hi  ', refs: [{ type: 'product', id: P, label: 'Label', start: 2, end: 8 }] }
    expect(normalizeForSend(draft)).toEqual({
      text: '@Label hi',
      refs: [{ type: 'product', id: P, label: 'Label', start: 0, end: 6 }],
    })
  })

  it('drops a ref whose range no longer holds @label', () => {
    const draft: Draft = { text: '@Lab hi', refs: [{ type: 'product', id: P, label: 'Label', start: 0, end: 6 }] }
    expect(normalizeForSend(draft).refs).toEqual([])
  })
})

describe('removedRefs', () => {
  it('finds the refs that the next list lost, one per copy', () => {
    const a: MentionRef = { type: 'product', id: P, label: 'Whey', start: 0, end: 5 }
    const b: MentionRef = { ...a, start: 6, end: 11 }
    expect(removedRefs([a, b], [{ ...a, start: 3, end: 8 }])).toEqual([b])
    expect(removedRefs([a], [a])).toEqual([])
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/edit.test.ts`
Expected: FAIL, because `./edit` does not exist.

- [ ] **Step 3: Write the functions**

`src/lib/mentions/edit.ts`:

```typescript
import { validRefs } from './refs'
import {
  MAX_MENTIONS,
  MAX_MESSAGE_CHARS,
  type ActiveQuery,
  type Draft,
  type MentionRef,
  type MentionTarget,
} from './types'

export function shiftRef(ref: MentionRef, by: number): MentionRef {
  return { ...ref, start: ref.start + by, end: ref.end + by }
}

/**
 * R13. Replaces '@' + query with '@' + label and one space, and records the mention.
 * The replaced range ends at the query end, not at the live cursor.
 * It changes nothing when the draft has 10 mentions or the text would pass 8,000 characters.
 */
export function applyPick(draft: Draft, q: ActiveQuery, target: MentionTarget): { draft: Draft; cursor: number } {
  const queryEnd = q.at + 1 + q.query.length
  const insert = `@${target.label} `
  const text = draft.text.slice(0, q.at) + insert + draft.text.slice(queryEnd)
  if (draft.refs.length >= MAX_MENTIONS || text.length > MAX_MESSAGE_CHARS) {
    return { draft, cursor: queryEnd }
  }
  const delta = insert.length - (queryEnd - q.at)
  const added: MentionRef = { type: target.type, id: target.id, label: target.label, start: q.at, end: q.at + 1 + target.label.length }
  const refs = [
    ...draft.refs.filter(ref => ref.end <= q.at),
    added,
    ...draft.refs.filter(ref => ref.start >= queryEnd).map(ref => shiftRef(ref, delta)),
  ]
  return { draft: { text, refs }, cursor: q.at + insert.length }
}

/** R25. Trims the text, moves the ranges by the removed leading characters, and keeps only valid refs. */
export function normalizeForSend(draft: Draft): { text: string; refs: MentionRef[] } {
  const lead = draft.text.length - draft.text.trimStart().length
  const text = draft.text.trim()
  return { text, refs: validRefs(text, draft.refs.map(ref => shiftRef(ref, -lead))) }
}

/** The refs of previous that next does not keep. It matches by type, id, and label, one per copy. */
export function removedRefs(previous: MentionRef[], next: MentionRef[]): MentionRef[] {
  const left = [...next]
  const removed: MentionRef[] = []
  for (const ref of previous) {
    const index = left.findIndex(n => n.type === ref.type && n.id === ref.id && n.label === ref.label)
    if (index === -1) removed.push(ref)
    else left.splice(index, 1)
  }
  return removed
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/edit.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/edit.ts src/lib/mentions/edit.test.ts
git commit -m "feat(04b): pick a product and normalize a draft for send"
```

---

### Task 5: Text edits around chips

**Files:**
- Modify: `src/lib/mentions/edit.ts` (append)
- Test: `src/lib/mentions/edit-text.test.ts`

**Interfaces:**
- Consumes: `shiftRef` (Task 4), `TextSelection`, `Draft`, `MentionRef` (Task 2).
- Produces: `interface TextEdit { start: number; removedEnd: number; insertedEnd: number }`, `locateEdit(previous: string, next: string, before?: TextSelection): TextEdit`, `interface TextChangeResult { draft: Draft; rewrite: { text: string; cursor: number } | null }`, `applyTextChange(previous: Draft, nextText: string, before?: TextSelection): TextChangeResult`.

`before` is the selection before the edit. Spec 4.5 has no such argument. The plan adds it because a prefix-and-suffix diff can not place a Backspace inside a run of equal letters.

- [ ] **Step 1: Write the failing test**

`src/lib/mentions/edit-text.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { applyTextChange, locateEdit } from './edit'
import type { Draft, MentionRef } from './types'

const P = '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b'
const chip = (start: number, label = 'Label'): MentionRef => ({ type: 'product', id: P, label, start, end: start + 1 + label.length })

describe('locateEdit', () => {
  it('places a typed character at the cursor', () => {
    expect(locateEdit('ab', 'abc', { start: 2, end: 2 })).toEqual({ start: 2, removedEnd: 2, insertedEnd: 3 })
  })

  it('places a Backspace before the cursor', () => {
    expect(locateEdit('abc', 'ab', { start: 3, end: 3 })).toEqual({ start: 2, removedEnd: 3, insertedEnd: 2 })
  })

  it('uses the prefix and the suffix for an autocorrect change', () => {
    expect(locateEdit('teh', 'the ', { start: 3, end: 3 })).toEqual({ start: 1, removedEnd: 3, insertedEnd: 4 })
  })
})

describe('applyTextChange', () => {
  it('changes a chip back into @ on Backspace right after it (R19, AC10)', () => {
    const result = applyTextChange({ text: '@Label', refs: [chip(0)] }, '@Labe', { start: 6, end: 6 })
    expect(result.draft).toEqual({ text: '@', refs: [] })
    expect(result.rewrite).toEqual({ text: '@', cursor: 1 })
  })

  it('deletes the space first and keeps the chip (E11)', () => {
    const result = applyTextChange({ text: '@Label ', refs: [chip(0)] }, '@Label', { start: 7, end: 7 })
    expect(result.draft).toEqual({ text: '@Label', refs: [chip(0)] })
    expect(result.rewrite).toBeNull()
  })

  it('removes the mention when the user types inside the chip (R20, AC11)', () => {
    const result = applyTextChange({ text: '@Label', refs: [chip(0)] }, '@Laxbel', { start: 3, end: 3 })
    expect(result.draft).toEqual({ text: '@Laxbel', refs: [] })
  })

  it('moves a chip when the edit is before it (R21, AC12)', () => {
    const result = applyTextChange({ text: 'ab @Label', refs: [chip(3)] }, '👍🏽ab @Label', { start: 0, end: 0 })
    expect(result.draft.refs).toEqual([chip(7)])
  })

  it('keeps a chip when autocorrect changes the word after it (E18)', () => {
    const result = applyTextChange({ text: '@Label teh', refs: [chip(0)] }, '@Label the ', { start: 10, end: 10 })
    expect(result.draft.refs).toEqual([chip(0)])
  })

  it('drops all mentions on select all and delete (E10)', () => {
    const result = applyTextChange({ text: '@Label x', refs: [chip(0)] }, '', { start: 0, end: 8 })
    expect(result.draft).toEqual({ text: '', refs: [] })
  })

  it('keeps the text intact when the event order hides the deleted position (Review Focus 1)', () => {
    const previous: Draft = { text: '@Labell', refs: [chip(0)] }
    const result = applyTextChange(previous, '@Label')
    expect(result.draft).toEqual({ text: '@Label', refs: [chip(0)] })
    expect(result.rewrite).toBeNull()
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/edit-text.test.ts`
Expected: FAIL, because `applyTextChange` and `locateEdit` are not exported.

- [ ] **Step 3: Append the functions to `src/lib/mentions/edit.ts`**

Add `type TextSelection` to the import from `./types`, then append:

```typescript
export interface TextEdit {
  /** The first changed index in the old text. */
  start: number
  /** The end of the removed range in the old text (exclusive). */
  removedEnd: number
  /** The end of the inserted range in the new text (exclusive). */
  insertedEnd: number
}

function fits(previous: string, next: string, start: number, removedEnd: number): TextEdit | null {
  const insertedLength = next.length - (previous.length - (removedEnd - start))
  if (insertedLength < 0) return null
  if (previous.slice(0, start) !== next.slice(0, start)) return null
  if (previous.slice(removedEnd) !== next.slice(start + insertedLength)) return null
  return { start, removedEnd, insertedEnd: start + insertedLength }
}

/**
 * Finds the edit between two texts. The selection before the edit, when known,
 * puts the edit where the user typed. Without it, the common prefix and suffix decide.
 */
export function locateEdit(previous: string, next: string, before?: TextSelection): TextEdit {
  if (before) {
    if (before.start !== before.end) {
      const replaced = fits(previous, next, before.start, before.end)
      if (replaced) return replaced
    } else {
      const inserted = fits(previous, next, before.start, before.start)
      if (inserted) return inserted
      if (before.start > 0) {
        const backspace = fits(previous, next, before.start - 1, before.start)
        if (backspace) return backspace
      }
    }
  }
  let start = 0
  const max = Math.min(previous.length, next.length)
  while (start < max && previous.charCodeAt(start) === next.charCodeAt(start)) start++
  let previousEnd = previous.length
  let nextEnd = next.length
  while (previousEnd > start && nextEnd > start && previous.charCodeAt(previousEnd - 1) === next.charCodeAt(nextEnd - 1)) {
    previousEnd--
    nextEnd--
  }
  return { start, removedEnd: previousEnd, insertedEnd: nextEnd }
}

export interface TextChangeResult {
  draft: Draft
  /** Set only for R19. The caller writes this text and cursor to the field. */
  rewrite: { text: string; cursor: number } | null
}

/** R19 to R21. Updates the refs after a text change from the iOS text system. */
export function applyTextChange(previous: Draft, nextText: string, before?: TextSelection): TextChangeResult {
  if (nextText === previous.text) return { draft: previous, rewrite: null }
  const edit = locateEdit(previous.text, nextText, before)
  const backspaced = previous.refs.find(ref =>
    edit.start === ref.end - 1 && edit.removedEnd === ref.end && edit.insertedEnd === edit.start)
  if (backspaced) {
    const text = previous.text.slice(0, backspaced.start) + '@' + previous.text.slice(backspaced.end)
    const by = 1 - (backspaced.end - backspaced.start)
    const refs = previous.refs
      .filter(ref => ref !== backspaced)
      .map(ref => (ref.start >= backspaced.end ? shiftRef(ref, by) : ref))
    return { draft: { text, refs }, rewrite: { text, cursor: backspaced.start + 1 } }
  }
  const delta = (edit.insertedEnd - edit.start) - (edit.removedEnd - edit.start)
  const refs: MentionRef[] = []
  for (const ref of previous.refs) {
    if (edit.removedEnd <= ref.start) refs.push(shiftRef(ref, delta))
    else if (edit.start >= ref.end) refs.push(ref)
  }
  return { draft: { text: nextText, refs }, rewrite: null }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/mentions/edit-text.test.ts src/lib/mentions/edit.test.ts`
Expected: PASS (17 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/edit.ts src/lib/mentions/edit-text.test.ts
git commit -m "feat(04b): keep chips correct through text edits"
```

---

### Task 6: Segments, row labels, and drill-down rules

**Files:**
- Create: `src/lib/mentions/segment.ts`
- Create: `src/lib/mentions/labels.ts`
- Create: `src/lib/mentions/drill.ts`
- Test: `src/lib/mentions/segment.test.ts`
- Test: `src/lib/mentions/labels.test.ts`
- Test: `src/lib/mentions/drill.test.ts`

**Interfaces:**
- Consumes: `validRefs` (Task 2), `scoreOutOf` (Task 1).
- Produces: `type Segment = { kind: 'text'; text: string } | { kind: 'mention'; ref: MentionRef }`, `segment(text: string, refs: MentionRef[]): Segment[]`, `interface ProductRowInfo { name: string; score: number | null; rubricVersion: string | null; categoryName: string | null; safetyStatus: string | null }`, `productRowLabel(row: ProductRowInfo): string`, `categoryRowLabel(name: string, productCount: number): string`, `resultCountLabel(products: number, categories: number): string`, `interface DrillRow { name: string; brand: string | null }`, `drillFilter(query: string, baseQuery: string): string`, `filterDrillRows<T extends DrillRow>(rows: T[], filter: string): T[]`, `drillEnds(query: string, baseQuery: string): boolean`.

- [ ] **Step 1: Write the failing tests**

`src/lib/mentions/segment.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { segment } from './segment'
import type { MentionRef } from './types'

const P = '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b'

describe('segment', () => {
  it('splits text into text parts and mention parts', () => {
    const ref: MentionRef = { type: 'product', id: P, label: 'Whey', start: 3, end: 8 }
    expect(segment('Is @Whey ok?', [ref])).toEqual([
      { kind: 'text', text: 'Is ' },
      { kind: 'mention', ref },
      { kind: 'text', text: ' ok?' },
    ])
  })

  it('shows a bad ref as plain text (X8)', () => {
    const bad: MentionRef = { type: 'product', id: P, label: 'Oats', start: 3, end: 8 }
    expect(segment('Is @Whey ok?', [bad])).toEqual([{ kind: 'text', text: 'Is @Whey ok?' }])
  })

  it('returns no parts for empty text', () => {
    expect(segment('', [])).toEqual([])
  })
})
```

`src/lib/mentions/labels.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { categoryRowLabel, productRowLabel, resultCountLabel } from './labels'

describe('labels', () => {
  it('builds the full product row label (R51)', () => {
    expect(productRowLabel({ name: 'Example Whey', score: 8.4, rubricVersion: 'v3', categoryName: 'Whey Protein', safetyStatus: 'PASS' }))
      .toBe('Example Whey, score 8.4 out of 10, Whey Protein, safety cleared')
  })

  it('leaves out the parts that are missing', () => {
    expect(productRowLabel({ name: 'Example Whey', score: null, rubricVersion: null, categoryName: null, safetyStatus: null }))
      .toBe('Example Whey')
  })

  it('builds the category row label (R51)', () => {
    expect(categoryRowLabel('Creatine', 24)).toBe('Creatine, 24 products, shows its products')
  })

  it('counts the results (R52)', () => {
    expect(resultCountLabel(5, 3)).toBe('5 products, 3 categories')
    expect(resultCountLabel(1, 1)).toBe('1 product, 1 category')
  })
})
```

`src/lib/mentions/drill.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { drillEnds, drillFilter, filterDrillRows } from './drill'

const rows = [
  { name: 'MB Creatine', brand: 'MuscleBlaze' },
  { name: 'ON Creatine', brand: 'Optimum Nutrition' },
  { name: 'Plain Creatine', brand: null },
]

describe('drill-down rules', () => {
  it('reads the text typed after the drill as the filter (AC9)', () => {
    expect(drillFilter('creaMB ', 'crea')).toBe('mb')
    expect(drillFilter('crea', 'crea')).toBe('')
  })

  it('filters by name or brand and ignores letter case (R14)', () => {
    expect(filterDrillRows(rows, 'mb')).toEqual([rows[0]])
    expect(filterDrillRows(rows, 'optimum')).toEqual([rows[1]])
    expect(filterDrillRows(rows, '')).toEqual(rows)
  })

  it('ends the drill-down when the query gets shorter than at the drill (R15)', () => {
    expect(drillEnds('cre', 'crea')).toBe(true)
    expect(drillEnds('crea', 'crea')).toBe(false)
  })
})
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/mentions/segment.test.ts src/lib/mentions/labels.test.ts src/lib/mentions/drill.test.ts`
Expected: FAIL, because the three modules do not exist.

- [ ] **Step 3: Write the modules**

`src/lib/mentions/segment.ts`:

```typescript
import { validRefs } from './refs'
import type { MentionRef } from './types'

export type Segment = { kind: 'text'; text: string } | { kind: 'mention'; ref: MentionRef }

/** R30. Splits the text into plain parts and chip parts. A bad ref stays plain text. */
export function segment(text: string, refs: MentionRef[]): Segment[] {
  const out: Segment[] = []
  let cursor = 0
  for (const ref of validRefs(text, refs)) {
    if (ref.start > cursor) out.push({ kind: 'text', text: text.slice(cursor, ref.start) })
    out.push({ kind: 'mention', ref })
    cursor = ref.end
  }
  if (cursor < text.length) out.push({ kind: 'text', text: text.slice(cursor) })
  return out
}
```

`src/lib/mentions/labels.ts`:

```typescript
import { scoreOutOf } from '../score-scale'

export interface ProductRowInfo {
  name: string
  score: number | null
  rubricVersion: string | null
  categoryName: string | null
  safetyStatus: string | null
}

/** R51. The VoiceOver label of a product row. */
export function productRowLabel(row: ProductRowInfo): string {
  const parts = [row.name]
  if (row.score != null) parts.push(`score ${scoreOutOf(row.score, row.rubricVersion)}`)
  if (row.categoryName) parts.push(row.categoryName)
  if (row.safetyStatus === 'PASS') parts.push('safety cleared')
  return parts.join(', ')
}

/** R51. The VoiceOver label of a category row. */
export function categoryRowLabel(name: string, productCount: number): string {
  return `${name}, ${productCount} products, shows its products`
}

/** R52. The count that VoiceOver reads after a search. */
export function resultCountLabel(products: number, categories: number): string {
  const p = products === 1 ? '1 product' : `${products} products`
  const c = categories === 1 ? '1 category' : `${categories} categories`
  return `${p}, ${c}`
}
```

`src/lib/mentions/drill.ts`:

```typescript
export interface DrillRow {
  name: string
  brand: string | null
}

/** R14. The text typed after the drill is the filter. The filter ignores letter case. */
export function drillFilter(query: string, baseQuery: string): string {
  return query.slice(baseQuery.length).trim().toLowerCase()
}

export function filterDrillRows<T extends DrillRow>(rows: T[], filter: string): T[] {
  if (!filter) return rows
  return rows.filter(row => row.name.toLowerCase().includes(filter) || (row.brand ?? '').toLowerCase().includes(filter))
}

/** R15. The drill-down ends when the query gets shorter than it was at the drill. */
export function drillEnds(query: string, baseQuery: string): boolean {
  return query.length < baseQuery.length
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/mentions/segment.test.ts src/lib/mentions/labels.test.ts src/lib/mentions/drill.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/segment.ts src/lib/mentions/segment.test.ts src/lib/mentions/labels.ts src/lib/mentions/labels.test.ts src/lib/mentions/drill.ts src/lib/mentions/drill.test.ts
git commit -m "feat(04b): add segments, row labels, and drill-down rules"
```

---

### Task 7: The sensitive-data check

**Files:**
- Create: `src/lib/mentions/sensitive.ts`
- Test: `src/lib/mentions/sensitive.test.ts`

**Interfaces:**
- Consumes: `validRefs` (Task 2), `SensitiveHit`, `SensitiveKind`, `MentionRef` (Task 2).
- Produces: `luhnValid(digits: string): boolean`, `verhoeffValid(digits: string): boolean`, `findSensitive(text: string, refs: MentionRef[]): SensitiveHit[]`, `describeKinds(hits: SensitiveHit[]): string`, `sensitiveAlertMessage(hits: SensitiveHit[]): string`.

- [ ] **Step 1: Write the failing test**

The Aadhaar tests compute the check digit at run time. Thus no real-looking Aadhaar number goes into the repo.

`src/lib/mentions/sensitive.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { describeKinds, findSensitive, luhnValid, sensitiveAlertMessage, verhoeffValid } from './sensitive'
import type { MentionRef, SensitiveHit } from './types'

function withCheckDigit(base11: string): string {
  for (let digit = 0; digit <= 9; digit++) {
    if (verhoeffValid(`${base11}${digit}`)) return `${base11}${digit}`
  }
  throw new Error('no Verhoeff digit')
}

const grouped = (digits: string) => `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`
const kinds = (text: string, refs: MentionRef[] = []) => findSensitive(text, refs).map(hit => hit.kind)

describe('checksums', () => {
  it('checks Luhn', () => {
    expect(luhnValid('4111111111111111')).toBe(true)
    expect(luhnValid('4111111111111112')).toBe(false)
    expect(luhnValid('41a1')).toBe(false)
  })

  it('checks Verhoeff with exactly one valid last digit', () => {
    const valid = withCheckDigit('23456789012')
    const others = Array.from({ length: 10 }, (_, d) => `23456789012${d}`).filter(s => s !== valid)
    expect(others.every(s => !verhoeffValid(s))).toBe(true)
  })
})

describe('findSensitive', () => {
  it('finds a card number with spaces (AC18)', () => {
    expect(findSensitive('my card is 4111 1111 1111 1111', [])).toEqual([{ kind: 'card', start: 11, end: 30 }])
  })

  it('finds a card number with hyphens (E26)', () => {
    expect(kinds('4111-1111-1111-1111')).toEqual(['card'])
  })

  it('ignores a number that fails Luhn (AC19)', () => {
    expect(kinds('order 4111 1111 1111 1112')).toEqual([])
  })

  it('finds a 4-4-4 Aadhaar number and ignores one with a changed last digit (AC20)', () => {
    const valid = withCheckDigit('23456789012')
    const changed = valid.slice(0, 11) + String((Number(valid[11]) + 1) % 10)
    expect(kinds(`aadhaar ${grouped(valid)}`)).toEqual(['aadhaar'])
    expect(kinds(`aadhaar ${grouped(changed)}`)).toEqual([])
  })

  it('does not flag phone numbers (Review Focus 3)', () => {
    expect(kinds('call +91 98765 43210')).toEqual([])
    expect(kinds('call 919876543210')).toEqual([])
  })

  it('finds a PAN in lowercase and ignores a bad fourth letter (AC21, E25)', () => {
    expect(kinds('my pan is abcpe1234f')).toEqual(['pan'])
    expect(kinds('code ABCDE1234F')).toEqual([])
  })

  it('finds a one-time code after a keyword (E24)', () => {
    expect(findSensitive('The OTP is 482913', [])).toEqual([{ kind: 'code', start: 11, end: 17 }])
    expect(kinds('my upi pin is 1234')).toEqual(['code'])
    expect(kinds('cvv 123')).toEqual(['code'])
  })

  it('ignores a postal pin code and a price (E22, E23)', () => {
    expect(kinds('Deliver to pin code 560001')).toEqual([])
    expect(kinds('Is ₹1299 a good price?')).toEqual([])
  })

  it('skips the text inside chips (E27)', () => {
    const chip: MentionRef = { type: 'product', id: '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b', label: 'ABCPE1234F Pro', start: 0, end: 15 }
    expect(kinds('@ABCPE1234F Pro x', [chip])).toEqual([])
  })
})

describe('alert text', () => {
  const hit = (kind: SensitiveHit['kind']): SensitiveHit => ({ kind, start: 0, end: 1 })

  it('lists the kinds in a fixed order (R32)', () => {
    expect(describeKinds([hit('pan'), hit('card')])).toBe('a card number and a PAN')
    expect(describeKinds([hit('code'), hit('card'), hit('aadhaar')])).toBe('a card number, an Aadhaar number, and a one-time code or PIN')
  })

  it('builds the alert message', () => {
    expect(sensitiveAlertMessage([hit('card'), hit('pan')]))
      .toBe('It looks like it has a card number and a PAN. Kyaloon does not need this in the chat.')
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/sensitive.test.ts`
Expected: FAIL, because `./sensitive` does not exist.

- [ ] **Step 3: Write the check**

`src/lib/mentions/sensitive.ts`:

```typescript
import { validRefs } from './refs'
import type { MentionRef, SensitiveHit, SensitiveKind } from './types'

// Verhoeff tables (dihedral group D5). Aadhaar numbers use this check digit.
const D: number[][] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
]
const P: number[][] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
]

export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let digit = digits.charCodeAt(digits.length - 1 - i) - 48
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false
  let check = 0
  for (let i = 0; i < digits.length; i++) {
    const digit = digits.charCodeAt(digits.length - 1 - i) - 48
    check = D[check][P[i % 8][digit]]
  }
  return check === 0
}

const DIGIT_RUN = /\d(?:[ -]?\d)+/g
const AADHAAR_SHAPE = /^(?:\d{12}|\d{4}([ -])\d{4}\1\d{4})$/
const PAN = /\b[a-z]{3}[abcfghjlpt][a-z]\d{4}[a-z]\b/gi
const CODE_KEYWORD = /\b(?:otp|one[ -]time password|verification code|passcode|cvv|cvc|upi pin|mpin|pin)\b/gi
const CODE_DIGITS = /(^|\D)(\d{3,8})(?!\d)/
const KEYWORD_WINDOW = 20

function maskChips(text: string, refs: MentionRef[]): string {
  let masked = text
  for (const ref of validRefs(text, refs)) {
    masked = masked.slice(0, ref.start) + ' '.repeat(ref.end - ref.start) + masked.slice(ref.end)
  }
  return masked
}

/** R31. Finds card numbers, Aadhaar numbers, PANs, and one-time codes or PINs outside the chips. */
export function findSensitive(text: string, refs: MentionRef[]): SensitiveHit[] {
  const masked = maskChips(text, refs)
  const hits: SensitiveHit[] = []
  for (const match of masked.matchAll(DIGIT_RUN)) {
    const start = match.index ?? 0
    const run = match[0]
    const digits = run.replace(/[ -]/g, '')
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      hits.push({ kind: 'card', start, end: start + run.length })
    } else if (digits.length === 12 && /^[2-9]/.test(digits) && AADHAAR_SHAPE.test(run) && verhoeffValid(digits)) {
      hits.push({ kind: 'aadhaar', start, end: start + run.length })
    }
  }
  for (const match of masked.matchAll(PAN)) {
    const start = match.index ?? 0
    hits.push({ kind: 'pan', start, end: start + match[0].length })
  }
  for (const match of masked.matchAll(CODE_KEYWORD)) {
    const keywordEnd = (match.index ?? 0) + match[0].length
    if (/^pin$/i.test(match[0]) && /^[ -]?code\b/i.test(masked.slice(keywordEnd))) continue
    const window = masked.slice(keywordEnd, keywordEnd + KEYWORD_WINDOW + 8)
    const found = CODE_DIGITS.exec(window)
    if (!found) continue
    const offset = found.index + found[1].length
    if (offset > KEYWORD_WINDOW) continue
    const start = keywordEnd + offset
    hits.push({ kind: 'code', start, end: start + found[2].length })
  }
  return hits.sort((a, b) => a.start - b.start)
}

const KIND_TEXT: Record<SensitiveKind, string> = {
  card: 'a card number',
  aadhaar: 'an Aadhaar number',
  pan: 'a PAN',
  code: 'a one-time code or PIN',
}
const KIND_ORDER: SensitiveKind[] = ['card', 'aadhaar', 'pan', 'code']

export function describeKinds(hits: SensitiveHit[]): string {
  const names = KIND_ORDER.filter(kind => hits.some(hit => hit.kind === kind)).map(kind => KIND_TEXT[kind])
  if (names.length <= 1) return names.join('')
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

/** R32. The alert text. */
export function sensitiveAlertMessage(hits: SensitiveHit[]): string {
  return `It looks like it has ${describeKinds(hits)}. Kyaloon does not need this in the chat.`
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/sensitive.test.ts`
Expected: PASS (13 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/sensitive.ts src/lib/mentions/sensitive.test.ts
git commit -m "feat(04b): add the sensitive-data check"
```

---

### Task 8: Send the mentions block

**Files:**
- Modify: `src/lib/chat-types.ts:1, 185, 216, 237-247`
- Modify: `src/lib/chat/stream/worker-frames.ts:1-84`
- Test: `src/protocol.test.ts` (append one `describe`)

**Interfaces:**
- Consumes: `MentionRef`, `MentionsBlock` (Task 2), `validRefs` (Task 2).
- Produces: `ChatMessage.mentions?: MentionRef[]`, `SendMessageOpts.mentions?: MentionRef[]`, `ChatProductContext.rubric_version: string | null`. `buildWorkerTurnFrame` adds `{ type: 'mentions', v: 1, refs }` after the text block when the message has valid refs.

R58 asks for the node 06 golden fixtures. Node 06 has not shipped them yet. The test below uses the frame shape of spec 4.2. Change it to the node 06 fixture when node 06 ships.

- [ ] **Step 1: Write the failing test**

Append to `src/protocol.test.ts`. Add `import type { ChatStreamEvent } from './lib/chat/stream/events'` and `import type { MentionRef } from './lib/mentions/types'` to the imports at the top.

```typescript
describe('mentions block in user_msg (R27, AC14, AC15)', () => {
  const ref: MentionRef = { type: 'product', id: '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b', label: 'Whey', start: 3, end: 8 }

  it('sends the mentions block after the text block and ignores its echo', async () => {
    const session = makeSession()
    const events: ChatStreamEvent[] = []
    const done = session.send(
      { messages: [{ role: 'user', content: 'Is @Whey ok?', mentions: [ref] }], lastSeq: 0 },
      event => events.push(event),
    )
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.emit({ type: 'turn_end', seq: 0 })
    expect(frames(socket)[1]).toEqual({
      type: 'user_msg',
      turn_id: 'turn-1',
      content: [
        { type: 'text', text: 'Is @Whey ok?' },
        { type: 'mentions', v: 1, refs: [ref] },
      ],
    })
    socket.emit({ type: 'block_end', seq: 1, block: { type: 'text', text: 'Is @Whey ok?' } })
    socket.emit({ type: 'block_end', seq: 1, block: { type: 'mentions', v: 1, refs: [ref] } })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done
    expect(events.filter(event => event.type === 'text' || event.type === 'render')).toEqual([])
  })

  it('sends only the text block when the message has no valid refs', async () => {
    const session = makeSession()
    const done = session.send(
      { messages: [{ role: 'user', content: 'Is @Whey ok?', mentions: [{ ...ref, start: 2, end: 7 }] }], lastSeq: 0 },
      () => {},
    )
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.emit({ type: 'turn_end', seq: 0 })
    expect(frames(socket)[1]).toEqual({
      type: 'user_msg',
      turn_id: 'turn-1',
      content: [{ type: 'text', text: 'Is @Whey ok?' }],
    })
    socket.emit({ type: 'turn_end', turn_id: 'turn-1', seq: 1 })
    await done
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/protocol.test.ts`
Expected: FAIL. The first new test gets a frame with only the text block. `tsc` also reports `start` as an unknown property on `MentionData` until Step 3.

- [ ] **Step 3: Change the types**

In `src/lib/chat-types.ts`:

1. Add at line 1: `import type { MentionRef } from './mentions/types'`
2. In `ChatMessage`, change `mentions?: MentionData[]` to `mentions?: MentionRef[]`.
3. In `SendMessageOpts`, change `mentions?: MentionData[]` to `mentions?: MentionRef[]`.
4. In `ChatProductContext`, add `rubric_version: string | null` after `final_score: number | null`. The server sends this field today (`api/src/db/queries.ts:1043`).

`MentionData` stays. Nothing else changes in this file.

- [ ] **Step 4: Change the frame builder**

In `src/lib/chat/stream/worker-frames.ts`, add these imports after line 1:

```typescript
import { validRefs } from '../../mentions/refs'
import type { MentionsBlock } from '../../mentions/types'
```

Add `| MentionsBlock` as the last member of `WorkerContentBlock`.

Replace the doc comment and the end of `buildWorkerTurnFrame` (the `textBlocks` code at lines 74-83) with:

```typescript
  // R27: one text block per user message, then a mentions block when the message has valid refs.
  const content: WorkerContentBlock[] = []
  for (const message of params.messages) {
    if (message.role !== 'user' || typeof message.content !== 'string') continue
    content.push({ type: 'text', text: message.content })
    const refs = validRefs(message.content, message.mentions)
    if (refs.length > 0) content.push({ type: 'mentions', v: 1, refs })
  }

  return {
    type: 'user_msg',
    turn_id: params.turnId,
    content,
  }
```

In the doc comment above `buildWorkerTurnFrame`, add one line: `The frame carries mentions as a { type: 'mentions', v: 1, refs } block after the text block (spec 04b 4.2).`

`ChatSession` counts only text blocks for the echo filter (`ChatSession.ts:177-183`). The server echo of the mentions block makes no event, because `workerFrameToEvent` returns `null` for an unknown block type (`worker-frames.ts:102-121`). Do not change `ChatSession.ts`.

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run src/protocol.test.ts`
Expected: PASS, with the two new tests and all old tests.

- [ ] **Step 6: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass. `ChatProvider.tsx:347, 362` already passes `opts.mentions` through, so it needs no change.

```bash
git add src/lib/chat-types.ts src/lib/chat/stream/worker-frames.ts src/protocol.test.ts
git commit -m "feat(04b): send the mentions block in user_msg"
```

---

### Task 9: Restore chips from history

**Files:**
- Modify: `src/lib/chat/history-decode.ts:1-3, 21-28, 146-179`
- Test: `src/lib/chat/history-decode.test.ts`

**Interfaces:**
- Consumes: `validRefs` (Task 2), `ChatMessage.mentions` (Task 8).
- Produces: `decodeChatHistory` sets `mentions` on a user message when the same stored message has a valid mentions block.

- [ ] **Step 1: Write the failing test**

`src/lib/chat/history-decode.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { decodeChatHistory } from './history-decode'

const ID = '0f8b3c1e-2a4d-4e5f-9a6b-7c8d9e0f1a2b'

describe('decodeChatHistory mentions (R30)', () => {
  it('attaches valid refs from the mentions block to the user message (AC16)', () => {
    const ref = { type: 'product', id: ID, label: 'Whey', start: 3, end: 8 }
    const { messages } = decodeChatHistory({
      version: 1,
      messages: [{ role: 'user', seq: 1, content: [
        { type: 'text', text: 'Is @Whey ok?' },
        { type: 'mentions', v: 1, refs: [ref] },
      ] }],
    })
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ role: 'user', content: 'Is @Whey ok?', mentions: [ref] })
  })

  it('drops a ref whose range does not hold @label (AC17)', () => {
    const { messages } = decodeChatHistory({
      version: 1,
      messages: [{ role: 'user', seq: 1, content: [
        { type: 'text', text: 'Is @Whey ok?' },
        { type: 'mentions', v: 1, refs: [{ type: 'product', id: ID, label: 'Oats', start: 3, end: 8 }] },
      ] }],
    })
    expect(messages[0].mentions).toBeUndefined()
  })

  it('keeps an old message with no mentions block as plain text', () => {
    const { messages } = decodeChatHistory({
      version: 1,
      messages: [{ role: 'user', seq: 1, content: [{ type: 'text', text: 'hello' }] }],
    })
    expect(messages[0]).toMatchObject({ role: 'user', content: 'hello' })
    expect(messages[0].mentions).toBeUndefined()
  })

  it('ignores a mentions block with an unknown version', () => {
    const { messages } = decodeChatHistory({
      version: 1,
      messages: [{ role: 'user', seq: 1, content: [
        { type: 'text', text: 'Is @Whey ok?' },
        { type: 'mentions', v: 2, refs: [{ type: 'product', id: ID, label: 'Whey', start: 3, end: 8 }] },
      ] }],
    })
    expect(messages[0].mentions).toBeUndefined()
  })

  it('matches ranges after emoji and CR LF (Review Focus 4)', () => {
    const text = 'Hi 👍🏽\r\n@Whey ok'
    const ref = { type: 'product', id: ID, label: 'Whey', start: 9, end: 14 }
    const { messages } = decodeChatHistory({
      version: 1,
      messages: [{ role: 'user', seq: 1, content: [{ type: 'text', text }, { type: 'mentions', v: 1, refs: [ref] }] }],
    })
    expect(messages[0].mentions).toEqual([ref])
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/chat/history-decode.test.ts`
Expected: FAIL. The first and the last tests get no `mentions`.

- [ ] **Step 3: Change the decoder**

In `src/lib/chat/history-decode.ts`:

1. Add after line 3: `import { validRefs } from '../mentions/refs'`
2. Add this member to `ChatHistoryContentBlock`, before the index-signature member: `| { type: 'mentions'; v: number; refs: unknown }`
3. Add this function before `decodeChatHistory`:

```typescript
/** The refs of the first mentions block (v 1) in a stored message. */
function storedRefs(content: ChatHistoryContentBlock[]): unknown {
  for (const block of content) {
    if (block && typeof block === 'object' && block.type === 'mentions' && block.v === 1) return block.refs
  }
  return undefined
}
```

4. In pass 2, after `const pairedErrorIds = ...` (line 154), add:

```typescript
    const refs = msg.role === 'user' ? storedRefs(msg.content) : undefined
```

5. Replace the text-block branch (lines 170-179) with:

```typescript
      if (block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
        const mentions = msg.role === 'user' ? validRefs(block.text, refs) : []
        decodedForMessage.push({
          id: decodedId(),
          role: msg.role,
          content: block.text,
          status: 'sent',
          created_at: new Date().toISOString(),
          ...(mentions.length > 0 ? { mentions } : {}),
        })
        continue
      }
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/chat/history-decode.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/chat/history-decode.ts src/lib/chat/history-decode.test.ts
git commit -m "feat(04b): restore chips from chat history"
```

---

### Task 10: Catalog API client

**Files:**
- Create: `src/lib/catalog-api.ts`
- Test: `src/lib/catalog-api.test.ts`

**Interfaces:**
- Consumes: `apiBase()` (`src/lib/api-base.ts`), `ChatProductContext` (Task 8).
- Produces: `type FetchResult<T> = { ok: true; data: T } | { ok: false; status: number | null }`, `interface AutocompleteProduct { id; name; brand; score; rubricVersion; safetyStatus; categoryName }`, `interface AutocompleteCategory { slug; name; productCount }`, `interface AutocompleteResult { products; categories }`, `interface CategoryProduct { id; name; brand; score; rubricVersion; safetyStatus; priceInr }`, `parseAutocomplete(json: unknown): AutocompleteResult`, `parseCategoryProducts(json: unknown): CategoryProduct[]`, `parseProductContext(json: unknown): ChatProductContext | null`, `fetchAutocomplete(query: string, signal: AbortSignal): Promise<FetchResult<AutocompleteResult>>`, `fetchCategoryProducts(slug: string, signal: AbortSignal): Promise<FetchResult<CategoryProduct[]>>`, `fetchProductSheet(id: string, signal: AbortSignal): Promise<FetchResult<ChatProductContext>>`.

The three routes are public. The client sends no auth header (spec section 6).

- [ ] **Step 1: Write the failing test**

`src/lib/catalog-api.test.ts`:

```typescript
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fetchAutocomplete,
  fetchProductSheet,
  parseAutocomplete,
  parseCategoryProducts,
} from './catalog-api'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('fetchAutocomplete', () => {
  it('calls the route with type=all and parses the rows', async () => {
    const fn = stubFetch(200, {
      products: [{ id: 'p1', product_name: 'Whey', brand_name: 'MB', final_score: 8.4, rubric_version: 'v3', safety_status: 'PASS', category_slug: 'whey', category_name: 'Whey Protein', image_url: null }],
      categories: [{ slug: 'creatine', name: 'Creatine', product_count: 24 }],
      brands: [],
      corrected_query: null,
      corrections: [],
    })
    const result = await fetchAutocomplete('whey', new AbortController().signal)
    expect(fn.mock.calls[0][0]).toContain('/autocomplete?q=whey&type=all')
    expect(result).toEqual({
      ok: true,
      data: {
        products: [{ id: 'p1', name: 'Whey', brand: 'MB', score: 8.4, rubricVersion: 'v3', safetyStatus: 'PASS', categoryName: 'Whey Protein' }],
        categories: [{ slug: 'creatine', name: 'Creatine', productCount: 24 }],
      },
    })
  })

  it('cuts the query to 100 characters', async () => {
    const fn = stubFetch(200, { products: [], categories: [] })
    await fetchAutocomplete('a'.repeat(150), new AbortController().signal)
    expect(fn.mock.calls[0][0]).toContain(`q=${'a'.repeat(100)}&`)
  })

  it('returns the status of a failed response', async () => {
    stubFetch(500, {})
    expect(await fetchAutocomplete('whey', new AbortController().signal)).toEqual({ ok: false, status: 500 })
  })

  it('returns status null for a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Network request failed') }))
    expect(await fetchAutocomplete('whey', new AbortController().signal)).toEqual({ ok: false, status: null })
  })
})

describe('parsers', () => {
  it('fills missing fields with null and skips rows with no id (Review Focus 5)', () => {
    expect(parseAutocomplete({ products: [{ id: 'p1', product_name: 'Whey' }, { product_name: 'No id' }], categories: [{ slug: 'x' }] }))
      .toEqual({ products: [{ id: 'p1', name: 'Whey', brand: null, score: null, rubricVersion: null, safetyStatus: null, categoryName: null }], categories: [] })
    expect(parseAutocomplete('not json')).toEqual({ products: [], categories: [] })
  })

  it('reads category products with brand and price', () => {
    expect(parseCategoryProducts({ products: [{ id: 'p1', product_name: 'MB Creatine', brands: { name: 'MuscleBlaze' }, final_score: 4.1, rubric_version: null, safety_status: 'PASS', price_inr: 899 }] }))
      .toEqual([{ id: 'p1', name: 'MB Creatine', brand: 'MuscleBlaze', score: 4.1, rubricVersion: null, safetyStatus: 'PASS', priceInr: 899 }])
  })
})

describe('fetchProductSheet', () => {
  it('returns 404 for a product that is no longer listed (X4)', async () => {
    stubFetch(404, { error: 'Product not found' })
    expect(await fetchProductSheet('p1', new AbortController().signal)).toEqual({ ok: false, status: 404 })
  })

  it('reads the rubric version', async () => {
    stubFetch(200, { id: 'p1', product_name: 'Whey', brand: 'MB', final_score: 7.2, rubric_version: 'v3', safety_status: 'PASS', quality_verification_status: 'verified', category_slug: 'whey', image_url: null, primary_buy_link: { retailer_key: 'amazon_in', asin: 'B0', price_inr: 2499, url: 'https://example.com' } })
    const result = await fetchProductSheet('p1', new AbortController().signal)
    expect(result.ok && result.data.rubric_version).toBe('v3')
    expect(result.ok && result.data.primary_buy_link?.price_inr).toBe(2499)
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/catalog-api.test.ts`
Expected: FAIL, because `./catalog-api` does not exist.

- [ ] **Step 3: Write the client**

`src/lib/catalog-api.ts`:

```typescript
import { apiBase } from './api-base'
import type { ChatProductContext } from './chat-types'

export type FetchResult<T> = { ok: true; data: T } | { ok: false; status: number | null }

export interface AutocompleteProduct {
  id: string
  name: string
  brand: string | null
  score: number | null
  rubricVersion: string | null
  safetyStatus: string | null
  categoryName: string | null
}

export interface AutocompleteCategory {
  slug: string
  name: string
  productCount: number
}

export interface AutocompleteResult {
  products: AutocompleteProduct[]
  categories: AutocompleteCategory[]
}

export interface CategoryProduct {
  id: string
  name: string
  brand: string | null
  score: number | null
  rubricVersion: string | null
  safetyStatus: string | null
  priceInr: number | null
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function parseAutocomplete(json: unknown): AutocompleteResult {
  const body = record(json)
  const products: AutocompleteProduct[] = []
  for (const item of list(body?.products)) {
    const row = record(item)
    const id = text(row?.id)
    const name = text(row?.product_name)
    if (!row || !id || !name) continue
    products.push({
      id,
      name,
      brand: text(row.brand_name),
      score: number(row.final_score),
      rubricVersion: text(row.rubric_version),
      safetyStatus: text(row.safety_status),
      categoryName: text(row.category_name),
    })
  }
  const categories: AutocompleteCategory[] = []
  for (const item of list(body?.categories)) {
    const row = record(item)
    const slug = text(row?.slug)
    const name = text(row?.name)
    if (!row || !slug || !name) continue
    categories.push({ slug, name, productCount: number(row.product_count) ?? 0 })
  }
  return { products, categories }
}

export function parseCategoryProducts(json: unknown): CategoryProduct[] {
  const out: CategoryProduct[] = []
  for (const item of list(record(json)?.products)) {
    const row = record(item)
    const id = text(row?.id)
    const name = text(row?.product_name)
    if (!row || !id || !name) continue
    out.push({
      id,
      name,
      brand: text(record(row.brands)?.name),
      score: number(row.final_score),
      rubricVersion: text(row.rubric_version),
      safetyStatus: text(row.safety_status),
      priceInr: number(row.price_inr),
    })
  }
  return out
}

export function parseProductContext(json: unknown): ChatProductContext | null {
  const row = record(json)
  const id = text(row?.id)
  const name = text(row?.product_name)
  if (!row || !id || !name) return null
  const link = record(row.primary_buy_link)
  const url = text(link?.url)
  return {
    id,
    product_name: name,
    brand: text(row.brand) ?? '',
    final_score: number(row.final_score),
    rubric_version: text(row.rubric_version),
    safety_status: text(row.safety_status),
    quality_verification_status: text(row.quality_verification_status),
    category_slug: text(row.category_slug) ?? '',
    image_url: text(row.image_url),
    primary_buy_link: link && url
      ? { retailer_key: text(link.retailer_key), asin: text(link.asin), price_inr: number(link.price_inr), url }
      : null,
  }
}

async function getJson(path: string, signal: AbortSignal): Promise<FetchResult<unknown>> {
  try {
    const res = await fetch(`${apiBase()}${path}`, { signal })
    if (!res.ok) return { ok: false, status: res.status }
    const data: unknown = await res.json()
    return { ok: true, data }
  } catch {
    return { ok: false, status: null }
  }
}

/** R9. GET /autocomplete with the query cut to 100 characters. */
export async function fetchAutocomplete(query: string, signal: AbortSignal): Promise<FetchResult<AutocompleteResult>> {
  const result = await getJson(`/autocomplete?q=${encodeURIComponent(query.slice(0, 100))}&type=all`, signal)
  return result.ok ? { ok: true, data: parseAutocomplete(result.data) } : result
}

/** R14. GET /category/:slug for the drill-down. */
export async function fetchCategoryProducts(slug: string, signal: AbortSignal): Promise<FetchResult<CategoryProduct[]>> {
  const result = await getJson(`/category/${encodeURIComponent(slug)}`, signal)
  return result.ok ? { ok: true, data: parseCategoryProducts(result.data) } : result
}

/** R38. GET /product/:id/chat-context for the product sheet. */
export async function fetchProductSheet(id: string, signal: AbortSignal): Promise<FetchResult<ChatProductContext>> {
  const result = await getJson(`/product/${encodeURIComponent(id)}/chat-context`, signal)
  if (!result.ok) return result
  const data = parseProductContext(result.data)
  return data ? { ok: true, data } : { ok: false, status: null }
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/catalog-api.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/catalog-api.ts src/lib/catalog-api.test.ts
git commit -m "feat(04b): add the catalog API client"
```

---

### Task 11: Search controller

**Files:**
- Create: `src/lib/mentions/search.ts`
- Test: `src/lib/mentions/search.test.ts`

**Interfaces:**
- Consumes: `AutocompleteResult`, `FetchResult` (Task 10).
- Produces: `type SearchState = { phase: 'idle' } | { phase: 'loading'; rows: AutocompleteResult | null } | { phase: 'ready'; rows: AutocompleteResult } | { phase: 'error' }`, `interface MentionSearch { setQuery(query: string | null): void; retry(): void; dispose(): void }`, `createMentionSearch(options: { fetcher; onState; delayMs?; timeoutMs? }): MentionSearch`, `SEARCH_DELAY_MS = 200`, `SEARCH_TIMEOUT_MS = 8000`.

- [ ] **Step 1: Write the failing test**

`src/lib/mentions/search.test.ts`:

```typescript
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AutocompleteResult, FetchResult } from '../catalog-api'
import { createMentionSearch, type SearchState } from './search'

const rowsFor = (name: string): AutocompleteResult => ({
  products: [{ id: name, name, brand: null, score: null, rubricVersion: null, safetyStatus: null, categoryName: null }],
  categories: [],
})

type Fetcher = (query: string, signal: AbortSignal) => Promise<FetchResult<AutocompleteResult>>

function setup(fetcher: Fetcher = async query => ({ ok: true, data: rowsFor(query) })) {
  const spy = vi.fn(fetcher)
  const states: SearchState[] = []
  const search = createMentionSearch({ fetcher: spy, onState: state => states.push(state) })
  const last = () => states[states.length - 1]
  return { search, states, spy, last }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('createMentionSearch', () => {
  it('sends one request 200 ms after the last change (AC5)', async () => {
    const { search, spy } = setup()
    search.setQuery('w')
    await vi.advanceTimersByTimeAsync(50)
    search.setQuery('wh')
    await vi.advanceTimersByTimeAsync(50)
    search.setQuery('whey')
    await vi.advanceTimersByTimeAsync(199)
    expect(spy).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][0]).toBe('whey')
  })

  it('shows skeleton rows for the first request of a query session', () => {
    const { search, last } = setup()
    search.setQuery('')
    expect(last()).toEqual({ phase: 'loading', rows: null })
  })

  it('keeps the last rows while the next request runs (AC6)', async () => {
    const { search, last } = setup()
    search.setQuery('whe')
    await vi.advanceTimersByTimeAsync(200)
    expect(last()).toEqual({ phase: 'ready', rows: rowsFor('whe') })
    search.setQuery('whey')
    expect(last()).toEqual({ phase: 'loading', rows: rowsFor('whe') })
  })

  it('ignores a response for an old query', async () => {
    const resolvers: Array<(result: FetchResult<AutocompleteResult>) => void> = []
    const { search, states } = setup(() => new Promise(resolve => { resolvers.push(resolve) }))
    search.setQuery('whe')
    await vi.advanceTimersByTimeAsync(200)
    search.setQuery('whey')
    await vi.advanceTimersByTimeAsync(200)
    resolvers[0]({ ok: true, data: rowsFor('whe') })
    resolvers[1]({ ok: true, data: rowsFor('whey') })
    await vi.advanceTimersByTimeAsync(0)
    expect(states.filter(state => state.phase === 'ready')).toEqual([{ phase: 'ready', rows: rowsFor('whey') }])
  })

  it('times out after 8 s and aborts the request (X1)', async () => {
    const { search, spy, last } = setup(() => new Promise(() => {}))
    search.setQuery('whey')
    await vi.advanceTimersByTimeAsync(200 + 8000)
    expect(last()).toEqual({ phase: 'error' })
    expect(spy.mock.calls[0][1].aborted).toBe(true)
  })

  it('tries again at once after an error', async () => {
    const { search, spy, last } = setup(async () => ({ ok: false, status: 500 }))
    search.setQuery('whey')
    await vi.advanceTimersByTimeAsync(200)
    expect(last()).toEqual({ phase: 'error' })
    search.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('ends the session on null and starts the next one with skeleton rows', async () => {
    const { search, last } = setup()
    search.setQuery('whey')
    await vi.advanceTimersByTimeAsync(200)
    search.setQuery(null)
    expect(last()).toEqual({ phase: 'idle' })
    search.setQuery('oats')
    expect(last()).toEqual({ phase: 'loading', rows: null })
  })
})
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run src/lib/mentions/search.test.ts`
Expected: FAIL, because `./search` does not exist.

- [ ] **Step 3: Write the controller**

`src/lib/mentions/search.ts`:

```typescript
import type { AutocompleteResult, FetchResult } from '../catalog-api'

export type SearchState =
  | { phase: 'idle' }
  | { phase: 'loading'; rows: AutocompleteResult | null }
  | { phase: 'ready'; rows: AutocompleteResult }
  | { phase: 'error' }

export interface MentionSearchOptions {
  fetcher: (query: string, signal: AbortSignal) => Promise<FetchResult<AutocompleteResult>>
  onState: (state: SearchState) => void
  delayMs?: number
  timeoutMs?: number
}

export interface MentionSearch {
  /** null ends the query session and forgets the rows. */
  setQuery(query: string | null): void
  retry(): void
  dispose(): void
}

export const SEARCH_DELAY_MS = 200
export const SEARCH_TIMEOUT_MS = 8000

/** R9, R10, R12. Debounces, cancels old requests, keeps the last rows during a fetch, and times out. */
export function createMentionSearch(options: MentionSearchOptions): MentionSearch {
  const delayMs = options.delayMs ?? SEARCH_DELAY_MS
  const timeoutMs = options.timeoutMs ?? SEARCH_TIMEOUT_MS
  let query: string | null = null
  let rows: AutocompleteResult | null = null
  let debounce: ReturnType<typeof setTimeout> | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null
  let controller: AbortController | null = null
  let requestId = 0

  const stopTimers = () => {
    if (debounce) clearTimeout(debounce)
    if (timeout) clearTimeout(timeout)
    debounce = null
    timeout = null
  }

  const cancelRequest = () => {
    controller?.abort()
    controller = null
    requestId++
  }

  const run = (q: string) => {
    cancelRequest()
    const id = requestId
    const current = new AbortController()
    controller = current
    timeout = setTimeout(() => {
      if (id !== requestId) return
      cancelRequest()
      options.onState({ phase: 'error' })
    }, timeoutMs)
    const finish = (result: FetchResult<AutocompleteResult>) => {
      if (id !== requestId) return
      if (timeout) clearTimeout(timeout)
      timeout = null
      controller = null
      if (result.ok) {
        rows = result.data
        options.onState({ phase: 'ready', rows: result.data })
      } else {
        options.onState({ phase: 'error' })
      }
    }
    options.fetcher(q, current.signal).then(finish, () => finish({ ok: false, status: null }))
  }

  const schedule = (q: string, wait: number) => {
    stopTimers()
    cancelRequest()
    options.onState({ phase: 'loading', rows })
    debounce = setTimeout(() => {
      debounce = null
      run(q)
    }, wait)
  }

  return {
    setQuery(next) {
      if (next === query) return
      query = next
      if (next === null) {
        stopTimers()
        cancelRequest()
        rows = null
        options.onState({ phase: 'idle' })
        return
      }
      schedule(next, delayMs)
    },
    retry() {
      if (query !== null) schedule(query, 0)
    },
    dispose() {
      stopTimers()
      cancelRequest()
      query = null
    },
  }
}
```

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run src/lib/mentions/search.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/search.ts src/lib/mentions/search.test.ts
git commit -m "feat(04b): add the mention search controller"
```

---

### Task 12: Draft store and composer state

**Files:**
- Create: `src/lib/mentions/drafts.ts`
- Create: `src/components/chat/composer/composer-state.ts`
- Test: `src/lib/mentions/drafts.test.ts`
- Test: `src/components/chat/composer/composer-state.test.ts`

**Interfaces:**
- Consumes: `Draft`, `EMPTY_DRAFT` (Task 2), `ChatEntry` (`src/lib/chat-types.ts`).
- Produces: `NEW_CHAT_DRAFT_KEY`, `draftKey(chatId: string | null): string`, `readDraft(key: string): Draft`, `writeDraft(key: string, draft: Draft): void`, `clearDrafts(): void`, `type ComposerState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'busy' } | { kind: 'question' } | { kind: 'ended' }`, `composerStateFor(input: { initialized: boolean; authLoading: boolean; entry: Pick<ChatEntry, 'chatEnded' | 'pendingToolUseId' | 'isStreaming'> }): ComposerState`.

- [ ] **Step 1: Write the failing tests**

`src/lib/mentions/drafts.test.ts`:

```typescript
import { afterEach, describe, expect, it } from 'vitest'
import { clearDrafts, draftKey, NEW_CHAT_DRAFT_KEY, readDraft, writeDraft } from './drafts'
import { EMPTY_DRAFT } from './types'

afterEach(() => {
  clearDrafts()
})

describe('drafts (R6, E21)', () => {
  it('keeps one draft per chat', () => {
    writeDraft('chat-a', { text: 'hello a', refs: [] })
    writeDraft('chat-b', { text: 'hello b', refs: [] })
    expect(readDraft('chat-a').text).toBe('hello a')
    expect(readDraft('chat-b').text).toBe('hello b')
  })

  it('uses one key for a chat with no id yet', () => {
    expect(draftKey(null)).toBe(NEW_CHAT_DRAFT_KEY)
    expect(draftKey('chat-a')).toBe('chat-a')
  })

  it('forgets an empty draft and clears all drafts', () => {
    writeDraft('chat-a', { text: 'x', refs: [] })
    writeDraft('chat-a', EMPTY_DRAFT)
    expect(readDraft('chat-a')).toBe(EMPTY_DRAFT)
    writeDraft('chat-b', { text: 'y', refs: [] })
    clearDrafts()
    expect(readDraft('chat-b')).toBe(EMPTY_DRAFT)
  })
})
```

`src/components/chat/composer/composer-state.test.ts`:

```typescript
import { describe, expect, it } from 'vitest'
import { composerStateFor } from './composer-state'

const entry = { chatEnded: false, pendingToolUseId: null, isStreaming: false }

describe('composerStateFor (spec 5.1)', () => {
  it('is loading while auth or history is not ready', () => {
    expect(composerStateFor({ initialized: false, authLoading: false, entry })).toEqual({ kind: 'loading' })
    expect(composerStateFor({ initialized: true, authLoading: true, entry })).toEqual({ kind: 'loading' })
  })

  it('is ended, question, busy, or ready, in that order', () => {
    expect(composerStateFor({ initialized: true, authLoading: false, entry: { ...entry, chatEnded: true, isStreaming: true } })).toEqual({ kind: 'ended' })
    expect(composerStateFor({ initialized: true, authLoading: false, entry: { ...entry, pendingToolUseId: 't1', isStreaming: true } })).toEqual({ kind: 'question' })
    expect(composerStateFor({ initialized: true, authLoading: false, entry: { ...entry, isStreaming: true } })).toEqual({ kind: 'busy' })
    expect(composerStateFor({ initialized: true, authLoading: false, entry })).toEqual({ kind: 'ready' })
  })
})
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/mentions/drafts.test.ts src/components/chat/composer/composer-state.test.ts`
Expected: FAIL, because the two modules do not exist.

- [ ] **Step 3: Write the modules**

`src/lib/mentions/drafts.ts`:

```typescript
import { EMPTY_DRAFT, type Draft } from './types'

/** R6. Drafts stay in memory only. The app loses them when its process stops. */
const drafts = new Map<string, Draft>()

/** The key for a chat that has no id yet. */
export const NEW_CHAT_DRAFT_KEY = 'new-chat'

export function draftKey(chatId: string | null): string {
  return chatId ?? NEW_CHAT_DRAFT_KEY
}

export function readDraft(key: string): Draft {
  return drafts.get(key) ?? EMPTY_DRAFT
}

export function writeDraft(key: string, draft: Draft): void {
  if (draft.text.length === 0) drafts.delete(key)
  else drafts.set(key, draft)
}

/** Clears all drafts, for example when the signed-in user changes. */
export function clearDrafts(): void {
  drafts.clear()
}
```

`src/components/chat/composer/composer-state.ts`:

```typescript
import type { ChatEntry } from '../../../lib/chat-types'

export type ComposerState =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'busy' }
  | { kind: 'question' }
  | { kind: 'ended' }

/** Spec 5.1. During a turn the composer keeps the lock of today (R43). Node 19 owns any change. */
export function composerStateFor(input: {
  initialized: boolean
  authLoading: boolean
  entry: Pick<ChatEntry, 'chatEnded' | 'pendingToolUseId' | 'isStreaming'>
}): ComposerState {
  if (!input.initialized || input.authLoading) return { kind: 'loading' }
  if (input.entry.chatEnded) return { kind: 'ended' }
  if (input.entry.pendingToolUseId) return { kind: 'question' }
  if (input.entry.isStreaming) return { kind: 'busy' }
  return { kind: 'ready' }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/mentions/drafts.test.ts src/components/chat/composer/composer-state.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/lib/mentions/drafts.ts src/lib/mentions/drafts.test.ts src/components/chat/composer/composer-state.ts src/components/chat/composer/composer-state.test.ts
git commit -m "feat(04b): add the draft store and the composer state"
```

---

### Task 13: Product sheet

**Files:**
- Create: `src/components/chat/use-reduce-motion.ts`
- Create: `src/components/chat/ProductSheet.tsx`
- Create: `app/product/[id].tsx`
- Modify: `app/_layout.tsx`

**Interfaces:**
- Consumes: `fetchProductSheet` (Task 10), `scaleFor`, `scoreInk` (Task 1), `stripBrandPrefix`, `formatPrice` (Task 1).
- Produces: the route `/product/[id]`, a native form sheet at medium height (R37). `useReduceMotion(): boolean`. `ProductSheet({ id }: { id: string })`.

These files import `react-native`, so vitest can not test them. The check is a run in the simulator.

- [ ] **Step 1: Write the Reduce Motion hook**

`src/components/chat/use-reduce-motion.ts`:

```typescript
import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/** R53. True when the user turned on Reduce Motion. */
export function useReduceMotion(): boolean {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let active = true
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active) setEnabled(value)
    })
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => setEnabled(value))
    return () => {
      active = false
      subscription.remove()
    }
  }, [])
  return enabled
}
```

- [ ] **Step 2: Write the sheet content**

`src/components/chat/ProductSheet.tsx`:

```tsx
import { useEffect, useState } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import { fetchProductSheet } from '../../lib/catalog-api'
import type { ChatProductContext } from '../../lib/chat-types'
import { scaleFor, scoreInk } from '../../lib/score-scale'
import { formatPrice, stripBrandPrefix } from '../../lib/text-format'
import { colors } from './theme'

type SheetState =
  | { phase: 'loading' }
  | { phase: 'ready'; product: ChatProductContext }
  | { phase: 'missing' }
  | { phase: 'error' }

const SHEET_TIMEOUT_MS = 8000

/** R38 to R40. One product: score, brand, name, badges, and price. No buy button and no web link. */
export function ProductSheet({ id }: { id: string }) {
  const [state, setState] = useState<SheetState>({ phase: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SHEET_TIMEOUT_MS)
    setState({ phase: 'loading' })
    void fetchProductSheet(id, controller.signal).then(result => {
      clearTimeout(timer)
      if (!active) return
      if (result.ok) setState({ phase: 'ready', product: result.data })
      else setState(result.status === 404 ? { phase: 'missing' } : { phase: 'error' })
    })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [id, attempt])

  return (
    <View style={{ flex: 1, padding: 20, gap: 12, backgroundColor: colors.card }}>
      {state.phase === 'loading' ? <SheetSkeleton /> : null}
      {state.phase === 'error' ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.ink }}>Could not load this product</Text>
          <Pressable accessibilityRole="button" onPress={() => setAttempt(n => n + 1)} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: colors.brand, fontWeight: '700' }}>Try again</Text>
          </Pressable>
        </View>
      ) : null}
      {state.phase === 'missing' ? <Text style={{ color: colors.ink }}>This product is no longer listed</Text> : null}
      {state.phase === 'ready' ? <ProductDetails product={state.product} /> : null}
    </View>
  )
}

function ProductDetails({ product }: { product: ChatProductContext }) {
  const failed = product.safety_status === 'FAIL'
  const scale = scaleFor(product.rubric_version)
  const hasScore = !failed && product.final_score != null
  const scoreText = hasScore && product.final_score != null ? product.final_score.toFixed(1) : '—'
  const price = product.primary_buy_link?.price_inr ?? null
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {product.image_url
          ? <Image source={{ uri: product.image_url }} style={{ width: 64, height: 64, borderRadius: 8 }} accessibilityIgnoresInvertColors />
          : <View style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: colors.cream }} />}
        <View style={{ flex: 1, gap: 4 }}>
          <Text
            accessibilityLabel={hasScore ? `Score ${scoreText} out of ${scale}` : 'No score'}
            style={{ fontSize: 24, fontWeight: '700', color: failed ? colors.danger : scoreInk(product.final_score, product.rubric_version) }}
          >
            {scoreText}
            {hasScore ? <Text style={{ fontSize: 13, color: colors.faint }}>{` / ${scale}`}</Text> : null}
          </Text>
          <Text style={{ fontSize: 12, color: colors.muted }}>{product.brand}</Text>
          <Text style={{ fontSize: 17, fontWeight: '600', color: colors.ink }}>{stripBrandPrefix(product.product_name, product.brand)}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {!failed && product.safety_status === 'PASS' ? <Badge label="Safety cleared" /> : null}
        {!failed && product.quality_verification_status === 'verified' ? <Badge label="Quality verified" /> : null}
      </View>
      {price != null ? <Text style={{ fontSize: 17, fontWeight: '600', color: colors.ink }}>{`₹${formatPrice(price)}`}</Text> : null}
    </View>
  )
}

function Badge({ label }: { label: string }) {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.cream }}>
      <Text style={{ fontSize: 12, color: colors.brand, fontWeight: '600' }}>{label}</Text>
    </View>
  )
}

function SheetSkeleton() {
  return (
    <View accessibilityLabel="Loading" style={{ gap: 8 }}>
      <View style={{ height: 24, width: 96, borderRadius: 6, backgroundColor: colors.cream }} />
      <View style={{ height: 16, width: 200, borderRadius: 6, backgroundColor: colors.cream }} />
      <View style={{ height: 16, width: 160, borderRadius: 6, backgroundColor: colors.cream }} />
    </View>
  )
}
```

- [ ] **Step 3: Write the route and register the sheet**

`app/product/[id].tsx`:

```tsx
import { useLocalSearchParams } from 'expo-router'
import { ProductSheet } from '../../src/components/chat/ProductSheet'

export default function ProductSheetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ProductSheet id={typeof id === 'string' ? id : ''} />
}
```

Replace the body of `app/_layout.tsx` with:

```tsx
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { AuthProvider } from '../src/lib/auth-context'
import { ChatProvider } from '../src/components/chat/ChatProvider'
import { colors } from '../src/components/chat/theme'
import { useReduceMotion } from '../src/components/chat/use-reduce-motion'

export default function RootLayout() {
  const reduceMotion = useReduceMotion()
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ChatProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }}>
            <Stack.Screen
              name="product/[id]"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: [0.5, 1],
                sheetGrabberVisible: true,
                animation: reduceMotion ? 'fade' : 'default',
                contentStyle: { backgroundColor: colors.card },
              }}
            />
          </Stack>
        </ChatProvider>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
```

- [ ] **Step 4: Type check**

Run: `npm run typecheck`
Expected: no error.

- [ ] **Step 5: Check the sheet in the simulator**

1. If the repo has no `.env`, copy `.env.example` to `.env`. Fill `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` with the publishable key of project `jcwjehiiilfougysswis`. Get the key from the owner, or read it with the Supabase MCP tool `get_publishable_keys`. This key is public. Never put a secret key in `.env`.
2. Run: `npx expo run:ios`. Expected: the app opens on the chat screen.
3. Get a product id. Run: `curl -s "https://api.kyaloon.in/api/autocomplete?q=whey&type=product&limit=1"`. Copy `products[0].id`.
4. Run: `xcrun simctl openurl booted "kyaloon://product/<id>"`. Expected: a sheet at half height with a grabber. It shows the image, the score with "/ 10" or "/ 5", the brand, the name with no brand prefix, the badges, and the price. A swipe down closes it.
5. Run: `xcrun simctl openurl booted "kyaloon://product/00000000-0000-4000-8000-000000000000"`. Expected: "This product is no longer listed".

- [ ] **Step 6: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/components/chat/use-reduce-motion.ts src/components/chat/ProductSheet.tsx "app/product/[id].tsx" app/_layout.tsx
git commit -m "feat(04b): add the product sheet"
```

---

### Task 14: Chips in sent messages

**Files:**
- Create: `src/components/chat/composer/ChipSpans.tsx`
- Create: `src/components/chat/UserBubble.tsx`
- Modify: `src/components/chat/ChatScreen.tsx:1, 14, 208-215`

**Interfaces:**
- Consumes: `segment` (Task 6), `MentionRef` (Task 2), the `/product/[id]` route (Task 13).
- Produces: `CHIP_TEXT_STYLE`, `ChipSpans({ text, refs, onPressProduct? })`, `UserBubble({ message, onOpenProduct })`.

- [ ] **Step 1: Write the chip spans**

`src/components/chat/composer/ChipSpans.tsx`:

```tsx
import { Text } from 'react-native'
import { segment } from '../../../lib/mentions/segment'
import type { MentionRef } from '../../../lib/mentions/types'
import { colors } from '../theme'

export const CHIP_TEXT_STYLE = {
  color: colors.brand,
  fontWeight: '600',
  backgroundColor: 'rgba(27, 67, 50, 0.08)',
} as const

/**
 * R18, R30, R41, R54. Plain parts and chip parts as nested Text.
 * The composer puts these inside its TextInput. A bubble puts them inside a Text.
 * Only a product chip gets a tap action and the link role.
 */
export function ChipSpans({ text, refs, onPressProduct }: {
  text: string
  refs: MentionRef[]
  onPressProduct?: (id: string) => void
}) {
  return (
    <>
      {segment(text, refs).map((part, index) => {
        if (part.kind === 'text') return <Text key={`text-${index}`}>{part.text}</Text>
        const { ref } = part
        const press = ref.type === 'product' ? onPressProduct : undefined
        return (
          <Text
            key={`chip-${ref.start}`}
            style={CHIP_TEXT_STYLE}
            accessibilityRole={press ? 'link' : undefined}
            onPress={press ? () => press(ref.id) : undefined}
          >
            {`@${ref.label}`}
          </Text>
        )
      })}
    </>
  )
}
```

- [ ] **Step 2: Write the user bubble**

`src/components/chat/UserBubble.tsx`:

```tsx
import { Text, View } from 'react-native'
import type { ChatMessage } from '../../lib/chat-types'
import { ChipSpans } from './composer/ChipSpans'
import { colors } from './theme'

/** R30, R37, R41. A user message with chips. A product chip opens the product sheet. */
export function UserBubble({ message, onOpenProduct }: { message: ChatMessage; onOpenProduct: (id: string) => void }) {
  if (typeof message.content !== 'string') return null
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '82%', marginBottom: 12, backgroundColor: colors.card, borderRadius: 16, padding: 12, borderWidth: 1, borderColor: colors.line }}>
      <Text style={{ color: colors.ink }}>
        <ChipSpans text={message.content} refs={message.mentions ?? []} onPressProduct={onOpenProduct} />
      </Text>
      {message.status === 'error' ? <Text style={{ color: colors.danger, marginTop: 4 }}>Failed to send</Text> : null}
    </View>
  )
}
```

- [ ] **Step 3: Use the bubble in the chat screen**

In `src/components/chat/ChatScreen.tsx`:

1. Change line 1 to `import { useCallback, useEffect, useRef } from 'react'`.
2. Add `import { UserBubble } from './UserBubble'` after the `ChatMarkdown` import.
3. Add this callback inside `ChatScreen`, after the `pinned` ref (line 103):

```tsx
  const openProduct = useCallback((id: string) => {
    Keyboard.dismiss()
    router.push({ pathname: '/product/[id]', params: { id } })
  }, [])
```

4. Replace the user-message branch (lines 208-215) with:

```tsx
            if (message.role === 'user' && typeof message.content === 'string') {
              return <UserBubble key={message.id ?? index} message={message} onOpenProduct={openProduct} />
            }
```

- [ ] **Step 4: Type check and run**

Run: `npm run typecheck`
Expected: no error.

Reload the app in the simulator. Send "hello". Expected: the bubble looks as before. Chips show after Task 16, because no message has refs yet.

- [ ] **Step 5: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/components/chat/composer/ChipSpans.tsx src/components/chat/UserBubble.tsx src/components/chat/ChatScreen.tsx
git commit -m "feat(04b): show chips in sent messages"
```

---

### Task 15: Pick list

**Files:**
- Create: `src/components/chat/composer/PickList.tsx`

**Interfaces:**
- Consumes: `SearchState` (Task 11), `AutocompleteProduct`, `AutocompleteCategory`, `CategoryProduct` (Task 10), `productRowLabel`, `categoryRowLabel` (Task 6), `drillFilter`, `filterDrillRows` (Task 6), `scoreInk` (Task 1), `stripBrandPrefix`, `formatPrice` (Task 1), `MentionTarget` (Task 2).
- Produces: `type DrillState = { phase: 'loading'; slug; name; baseQuery } | { phase: 'ready'; slug; name; baseQuery; rows: CategoryProduct[] } | { phase: 'error'; slug; name; baseQuery }`, `interface PickListProps`, `PickList(props: PickListProps)`.

- [ ] **Step 1: Write the pick list**

`src/components/chat/composer/PickList.tsx`:

```tsx
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import type { AutocompleteCategory, AutocompleteProduct, CategoryProduct } from '../../../lib/catalog-api'
import { drillFilter, filterDrillRows } from '../../../lib/mentions/drill'
import { categoryRowLabel, productRowLabel } from '../../../lib/mentions/labels'
import type { SearchState } from '../../../lib/mentions/search'
import type { MentionTarget } from '../../../lib/mentions/types'
import { scoreInk } from '../../../lib/score-scale'
import { formatPrice, stripBrandPrefix } from '../../../lib/text-format'
import { colors } from '../theme'

export type DrillState =
  | { phase: 'loading'; slug: string; name: string; baseQuery: string }
  | { phase: 'ready'; slug: string; name: string; baseQuery: string; rows: CategoryProduct[] }
  | { phase: 'error'; slug: string; name: string; baseQuery: string }

export interface PickListProps {
  query: string
  search: SearchState
  drill: DrillState | null
  full: boolean
  maxHeight: number
  onPickProduct: (target: MentionTarget) => void
  onOpenCategory: (category: AutocompleteCategory) => void
  onBack: () => void
  onRetrySearch: () => void
  onRetryDrill: () => void
}

/** R8 to R17. The list has no animation, so Reduce Motion needs no special case (R53). */
export function PickList(props: PickListProps) {
  return (
    <View style={{ maxHeight: props.maxHeight, marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, overflow: 'hidden' }}>
      <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: props.maxHeight }}>
        <PickListBody {...props} />
      </ScrollView>
    </View>
  )
}

function PickListBody(props: PickListProps) {
  const { search } = props
  if (props.full) return <Note text="You can tag up to 10 products in one message." />
  if (props.drill) {
    return <DrillBody drill={props.drill} query={props.query} onPickProduct={props.onPickProduct} onBack={props.onBack} onRetry={props.onRetryDrill} />
  }
  if (search.phase === 'idle') return null
  if (search.phase === 'error') return <ErrorRow onRetry={props.onRetrySearch} />
  if (search.rows === null) return <Skeleton />
  const { products, categories } = search.rows
  const loading = search.phase === 'loading'
  if (!loading && products.length === 0 && categories.length === 0) return <Note text="No matching products" />
  return (
    <View>
      {loading ? <ActivityIndicator style={{ position: 'absolute', right: 12, top: 10 }} color={colors.brand} /> : null}
      {products.length > 0 ? <SectionTitle text="Products" /> : null}
      {products.map(product => (
        <ProductRow
          key={product.id}
          product={product}
          onPress={() => props.onPickProduct({ type: 'product', id: product.id, label: product.name })}
        />
      ))}
      {categories.length > 0 ? <SectionTitle text="Categories" /> : null}
      {categories.map(category => (
        <CategoryRow key={category.slug} category={category} onPress={() => props.onOpenCategory(category)} />
      ))}
    </View>
  )
}

function ProductRow({ product, onPress }: { product: AutocompleteProduct; onPress: () => void }) {
  const detail = [product.categoryName, product.safetyStatus === 'PASS' ? 'Safety cleared' : null].filter(Boolean).join(' · ')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={productRowLabel({ name: product.name, score: product.score, rubricVersion: product.rubricVersion, categoryName: product.categoryName, safetyStatus: product.safetyStatus })}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: pressed ? colors.cream : colors.card })}
    >
      <Text style={{ width: 32, textAlign: 'right', fontWeight: '700', color: scoreInk(product.score, product.rubricVersion) }}>
        {product.score == null ? '' : product.score.toFixed(1)}
      </Text>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: colors.ink, fontWeight: '600' }}>{product.name}</Text>
        {detail ? <Text numberOfLines={1} style={{ color: colors.faint, fontSize: 12 }}>{detail}</Text> : null}
      </View>
    </Pressable>
  )
}

function CategoryRow({ category, onPress }: { category: AutocompleteCategory; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={categoryRowLabel(category.name, category.productCount)}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, backgroundColor: pressed ? colors.cream : colors.card })}
    >
      <Text numberOfLines={1} style={{ flex: 1, color: colors.ink, fontWeight: '600' }}>{category.name}</Text>
      <Text style={{ color: colors.faint, fontSize: 12 }}>{`${category.productCount} products ›`}</Text>
    </Pressable>
  )
}

function DrillBody({ drill, query, onPickProduct, onBack, onRetry }: {
  drill: DrillState
  query: string
  onPickProduct: (target: MentionTarget) => void
  onBack: () => void
  onRetry: () => void
}) {
  const filter = drillFilter(query, drill.baseQuery)
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Back from ${drill.name}`}
        onPress={onBack}
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}
      >
        <Text style={{ color: colors.muted, fontWeight: '600' }}>{`‹ ${drill.name}`}</Text>
      </Pressable>
      {drill.phase === 'loading' ? <Skeleton /> : null}
      {drill.phase === 'error' ? <ErrorRow onRetry={onRetry} /> : null}
      {drill.phase === 'ready' ? <DrillRows rows={filterDrillRows(drill.rows, filter)} filtered={filter.length > 0} onPickProduct={onPickProduct} /> : null}
    </View>
  )
}

function DrillRows({ rows, filtered, onPickProduct }: { rows: CategoryProduct[]; filtered: boolean; onPickProduct: (target: MentionTarget) => void }) {
  if (rows.length === 0) return <Note text={filtered ? 'No matching products' : 'No rated products'} />
  return (
    <View>
      {rows.map(row => (
        <Pressable
          key={row.id}
          accessibilityRole="button"
          accessibilityLabel={productRowLabel({ name: row.name, score: row.score, rubricVersion: row.rubricVersion, categoryName: null, safetyStatus: row.safetyStatus })}
          onPress={() => onPickProduct({ type: 'product', id: row.id, label: row.name })}
          style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: pressed ? colors.cream : colors.card })}
        >
          <Text style={{ width: 32, textAlign: 'right', fontWeight: '700', color: scoreInk(row.score, row.rubricVersion) }}>
            {row.score == null ? '' : row.score.toFixed(1)}
          </Text>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: colors.ink, fontWeight: '600' }}>{stripBrandPrefix(row.name, row.brand)}</Text>
            <Text numberOfLines={1} style={{ color: colors.faint, fontSize: 12 }}>
              {[row.brand, row.priceInr != null ? `₹${formatPrice(row.priceInr)}` : null].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  )
}

function SectionTitle({ text }: { text: string }) {
  return <Text accessibilityRole="header" style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4, fontSize: 11, letterSpacing: 1, color: colors.faint }}>{text.toUpperCase()}</Text>
}

function Note({ text }: { text: string }) {
  return <Text style={{ padding: 16, textAlign: 'center', fontStyle: 'italic', color: colors.faint }}>{text}</Text>
}

function ErrorRow({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ padding: 12, gap: 4, alignItems: 'center' }}>
      <Text style={{ color: colors.muted }}>Search is not available</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ color: colors.brand, fontWeight: '700' }}>Try again</Text>
      </Pressable>
    </View>
  )
}

function Skeleton() {
  return (
    <View accessibilityLabel="Loading" style={{ padding: 12, gap: 10 }}>
      {[0, 1, 2, 3].map(i => <View key={i} style={{ height: 16, borderRadius: 6, backgroundColor: colors.cream }} />)}
    </View>
  )
}
```

- [ ] **Step 2: Type check**

Run: `npm run typecheck`
Expected: no error. The list shows in the app after Task 16.

- [ ] **Step 3: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/components/chat/composer/PickList.tsx
git commit -m "feat(04b): add the pick list"
```

---

### Task 16: Composer

**Files:**
- Create: `src/components/chat/composer/flags.ts`
- Create: `src/components/chat/composer/ChatComposer.tsx`

**Interfaces:**
- Consumes: Tasks 2 to 15.
- Produces: `INLINE_CHIP_SPANS: boolean`. `interface ChatComposerProps { chatId: string | null; state: ComposerState; showEnd: boolean; onSend: (draft: { text: string; mentions: MentionRef[] }) => void; onNewChat: () => void; onEndChat: () => void }`. `ChatComposer(props: ChatComposerProps)`.

Spec 4.4 has `chatId: string` and no `showEnd`. The plan uses `string | null`, because a new chat has no id yet (`draftKey` handles `null`). It adds `showEnd` because the "End" control needs to know if the chat has messages (R42).

- [ ] **Step 1: Write the flag**

`src/components/chat/composer/flags.ts`:

```typescript
/**
 * D2 and R23. True: chips show as inline spans in the text field.
 * Set it to false if the inline spans fail the IME test (AC24).
 * The field then shows plain text, and a chip tray above it shows the mentions.
 */
export const INLINE_CHIP_SPANS: boolean = true
```

- [ ] **Step 2: Write the composer**

`src/components/chat/composer/ChatComposer.tsx`:

```tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  Alert,
  Keyboard,
  Pressable,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputInstance,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fetchAutocomplete, fetchCategoryProducts, type AutocompleteCategory } from '../../../lib/catalog-api'
import { draftKey, readDraft, writeDraft } from '../../../lib/mentions/drafts'
import { drillEnds } from '../../../lib/mentions/drill'
import { applyPick, applyTextChange, normalizeForSend, removedRefs } from '../../../lib/mentions/edit'
import { resultCountLabel } from '../../../lib/mentions/labels'
import { findActiveQuery } from '../../../lib/mentions/query'
import { createMentionSearch, type MentionSearch, type SearchState } from '../../../lib/mentions/search'
import { findSensitive, sensitiveAlertMessage } from '../../../lib/mentions/sensitive'
import {
  COUNTER_FROM_CHARS,
  EMPTY_DRAFT,
  MAX_MENTIONS,
  MAX_MESSAGE_CHARS,
  type Draft,
  type MentionRef,
  type MentionTarget,
  type TextSelection,
} from '../../../lib/mentions/types'
import { colors } from '../theme'
import { ChipSpans } from './ChipSpans'
import type { ComposerState } from './composer-state'
import { INLINE_CHIP_SPANS } from './flags'
import { PickList, type DrillState } from './PickList'

const DRILL_TIMEOUT_MS = 8000

export interface ChatComposerProps {
  chatId: string | null
  state: ComposerState
  showEnd: boolean
  onSend: (draft: { text: string; mentions: MentionRef[] }) => void
  onNewChat: () => void
  onEndChat: () => void
}

/** The chat composer (spec 04b, R1 to R59). It owns the draft, so a key press does not render the message list (R1). */
export function ChatComposer({ chatId, state, showEnd, onSend, onNewChat, onEndChat }: ChatComposerProps) {
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const key = draftKey(chatId)
  // React Native 0.88 exports TextInput as a value only. Its instance type is TextInputInstance.
  const inputRef = useRef<TextInputInstance>(null)
  const [draft, setDraft] = useState<Draft>(() => readDraft(key))
  const draftRef = useRef(draft)
  const selectionRef = useRef<TextSelection>({ start: draft.text.length, end: draft.text.length })
  const [selection, setSelection] = useState<TextSelection>(selectionRef.current)
  const [focused, setFocused] = useState(false)
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const [search, setSearch] = useState<SearchState>({ phase: 'idle' })
  const [drill, setDrill] = useState<DrillState | null>(null)
  const pendingCursor = useRef<number | null>(null)
  const drillRequest = useRef(0)
  const searchRef = useRef<MentionSearch | null>(null)
  if (searchRef.current === null) {
    searchRef.current = createMentionSearch({ fetcher: fetchAutocomplete, onState: setSearch })
  }

  const editable = state.kind === 'ready'
  const activeQuery = focused && editable && selection.start === selection.end
    ? findActiveQuery(draft, selection.start)
    : null
  const queryText = activeQuery?.query ?? null
  const full = draft.refs.length >= MAX_MENTIONS

  const commitDraft = useCallback((next: Draft) => {
    draftRef.current = next
    setDraft(next)
    writeDraft(key, next)
  }, [key])

  const closeDrill = useCallback(() => {
    drillRequest.current++
    setDrill(null)
  }, [])

  // R6: load the draft of the chat when the chat changes.
  useEffect(() => {
    const next = readDraft(key)
    draftRef.current = next
    setDraft(next)
    closeDrill()
  }, [key, closeDrill])

  useEffect(() => () => searchRef.current?.dispose(), [])

  // R45: the bottom padding depends on the keyboard.
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', event => setKeyboardHeight(event.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])

  // R9: the main list pauses while a drill-down shows.
  useEffect(() => {
    searchRef.current?.setQuery(drill ? null : queryText)
  }, [queryText, drill])

  // R15: the drill-down ends when the query ends or gets shorter than at the drill.
  useEffect(() => {
    if (drill && (queryText === null || drillEnds(queryText, drill.baseQuery))) closeDrill()
  }, [queryText, drill, closeDrill])

  // R52: VoiceOver reads the result count.
  useEffect(() => {
    if (search.phase === 'ready') {
      AccessibilityInfo.announceForAccessibility(resultCountLabel(search.rows.products.length, search.rows.categories.length))
    }
  }, [search])

  // R22: after code changes the text, put the cursor where it belongs.
  useEffect(() => {
    const cursor = pendingCursor.current
    if (cursor === null) return
    pendingCursor.current = null
    inputRef.current?.setSelection(cursor, cursor)
    selectionRef.current = { start: cursor, end: cursor }
    setSelection({ start: cursor, end: cursor })
  }, [draft])

  const onChangeText = useCallback((nextText: string) => {
    const previous = draftRef.current
    const result = applyTextChange(previous, nextText, selectionRef.current)
    for (const ref of removedRefs(previous.refs, result.draft.refs)) {
      AccessibilityInfo.announceForAccessibility(`Removed ${ref.label}`)
    }
    if (result.rewrite) pendingCursor.current = result.rewrite.cursor
    commitDraft(result.draft)
  }, [commitDraft])

  const onSelectionChange = useCallback((next: TextSelection) => {
    selectionRef.current = next
    setSelection(next)
  }, [])

  const onPickProduct = useCallback((target: MentionTarget) => {
    const current = draftRef.current
    const q = findActiveQuery(current, selectionRef.current.start)
    if (!q || current.refs.length >= MAX_MENTIONS) return
    const picked = applyPick(current, q, target)
    if (picked.draft === current) return
    pendingCursor.current = picked.cursor
    commitDraft(picked.draft)
    closeDrill()
    AccessibilityInfo.announceForAccessibility(`Tagged ${target.label}`)
  }, [commitDraft, closeDrill])

  const loadDrill = useCallback((slug: string, name: string, baseQuery: string) => {
    const id = ++drillRequest.current
    setDrill({ phase: 'loading', slug, name, baseQuery })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DRILL_TIMEOUT_MS)
    void fetchCategoryProducts(slug, controller.signal).then(result => {
      clearTimeout(timer)
      if (id !== drillRequest.current) return
      setDrill(result.ok
        ? { phase: 'ready', slug, name, baseQuery, rows: result.data }
        : { phase: 'error', slug, name, baseQuery })
    })
  }, [])

  const onOpenCategory = useCallback((category: AutocompleteCategory) => {
    const q = findActiveQuery(draftRef.current, selectionRef.current.start)
    if (q) loadDrill(category.slug, category.name, q.query)
  }, [loadDrill])

  const onRetryDrill = useCallback(() => {
    if (drill) loadDrill(drill.slug, drill.name, drill.baseQuery)
  }, [drill, loadDrill])

  const removeRef = useCallback((ref: MentionRef) => {
    const current = draftRef.current
    const nextText = current.text.slice(0, ref.start) + current.text.slice(ref.end)
    const result = applyTextChange(current, nextText, { start: ref.start, end: ref.end })
    pendingCursor.current = ref.start
    commitDraft(result.draft)
    AccessibilityInfo.announceForAccessibility(`Removed ${ref.label}`)
  }, [commitDraft])

  // R24 to R26 and R31 to R34.
  const send = useCallback(() => {
    if (state.kind !== 'ready') return
    const current = draftRef.current
    const { text, refs } = normalizeForSend(current)
    if (!text) return
    const finish = () => {
      onSend({ text, mentions: refs })
      commitDraft(EMPTY_DRAFT)
      closeDrill()
    }
    const hits = findSensitive(text, refs)
    const first = hits[0]
    if (!first) {
      finish()
      return
    }
    const lead = current.text.length - current.text.trimStart().length
    Alert.alert('Send this message?', sensitiveAlertMessage(hits), [
      {
        text: 'Edit',
        style: 'cancel',
        onPress: () => {
          inputRef.current?.focus()
          inputRef.current?.setSelection(first.start + lead, first.end + lead)
        },
      },
      { text: 'Send anyway', onPress: finish },
    ])
  }, [state.kind, onSend, commitDraft, closeDrill])

  if (state.kind === 'ended') {
    return (
      <Pressable accessibilityRole="button" onPress={onNewChat} style={{ margin: 16, padding: 14, minHeight: 44, alignItems: 'center' }}>
        <Text style={{ color: colors.brand, fontWeight: '700' }}>Start a new chat</Text>
      </Pressable>
    )
  }

  const canSend = editable && draft.text.trim().length > 0
  const listVisible = activeQuery !== null && (full || drill !== null || search.phase !== 'idle')
  const listMaxHeight = Math.max(120, (windowHeight - keyboardHeight - insets.top) * 0.4)
  const placeholder = state.kind === 'question' ? 'Answer the questions above' : 'Ask anything'

  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: keyboardHeight > 0 ? 8 : insets.bottom }}>
      {listVisible && activeQuery ? (
        <PickList
          query={activeQuery.query}
          search={search}
          drill={drill}
          full={full}
          maxHeight={listMaxHeight}
          onPickProduct={onPickProduct}
          onOpenCategory={onOpenCategory}
          onBack={closeDrill}
          onRetrySearch={() => searchRef.current?.retry()}
          onRetryDrill={onRetryDrill}
        />
      ) : null}
      {!INLINE_CHIP_SPANS && draft.refs.length > 0 ? <ChipTray refs={draft.refs} onRemove={removeRef} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <TextInput
          ref={inputRef}
          multiline
          editable={editable}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder={placeholder}
          placeholderTextColor={colors.faint}
          autoCorrect
          spellCheck
          autoCapitalize="sentences"
          accessibilityLabel="Message"
          accessibilityHint="Type @ to tag a product"
          onChangeText={onChangeText}
          onSelectionChange={event => onSelectionChange(event.nativeEvent.selection)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...(INLINE_CHIP_SPANS ? {} : { value: draft.text })}
          style={{ flex: 1, minHeight: 44, maxHeight: 120, fontSize: 17, borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, backgroundColor: colors.card, color: colors.ink }}
        >
          {INLINE_CHIP_SPANS ? <ChipSpans text={draft.text} refs={draft.refs} /> : null}
        </TextInput>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={send}
          style={{ minWidth: 44, minHeight: 44, borderRadius: 16, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.brand, opacity: canSend ? 1 : 0.4 }}
        >
          <Text style={{ color: '#fff', fontWeight: '700' }}>Send</Text>
        </Pressable>
        {showEnd && state.kind === 'ready' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="End chat" onPress={onEndChat} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: colors.faint }}>End</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ fontSize: 12, color: colors.faint }}>
          Type @ to tag a product
        </Text>
        {draft.text.length >= COUNTER_FROM_CHARS ? (
          <Text style={{ fontSize: 12, color: colors.faint }}>{`${draft.text.length} / ${MAX_MESSAGE_CHARS}`}</Text>
        ) : null}
      </View>
    </View>
  )
}

/** R23. The fallback when inline spans fail AC24. A tap removes the chip text and its mention. */
function ChipTray({ refs, onRemove }: { refs: MentionRef[]; onRemove: (ref: MentionRef) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
      {refs.map(ref => (
        <Pressable
          key={`${ref.id}-${ref.start}`}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${ref.label}`}
          onPress={() => onRemove(ref)}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderRadius: 999, backgroundColor: 'rgba(27, 67, 50, 0.08)' }}
        >
          <Text numberOfLines={1} style={{ color: colors.brand, fontWeight: '600' }}>{`@${ref.label}  ×`}</Text>
        </Pressable>
      ))}
    </View>
  )
}
```

- [ ] **Step 3: Type check**

Run: `npm run typecheck`
Expected: no error. The composer shows in the app after Task 17.

- [ ] **Step 4: Check and commit**

Run: `npm test && npm run typecheck`
Expected: all pass.

```bash
git add src/components/chat/composer/flags.ts src/components/chat/composer/ChatComposer.tsx
git commit -m "feat(04b): add the chat composer"
```

---

### Task 17: Put the composer on the chat screen

**Files:**
- Modify: `src/components/chat/ChatScreen.tsx`

**Interfaces:**
- Consumes: `ChatComposer` (Task 16), `composerStateFor` (Task 12), `clearDrafts` (Task 12), `UserBubble` (Task 14).
- Produces: the finished chat screen. `ChatScreen` no longer keeps a draft (D14).

- [ ] **Step 1: Change the chat screen**

In `src/components/chat/ChatScreen.tsx`:

1. Remove `TextInput` from the `react-native` import. Remove `import { useState } from 'react'` (line 33).
2. Add these imports:

```tsx
import { clearDrafts } from '../../lib/mentions/drafts'
import { ChatComposer } from './composer/ChatComposer'
import { composerStateFor } from './composer/composer-state'
```

3. Add `activeChatId` to the values that `useChatContext()` returns in the destructure (lines 87-100).
4. Remove `const [draft, setDraft] = useState('')` (line 101), `composerDisabled` (line 112), and `submit` (lines 135-140).
5. Add, after the `pinned` ref:

```tsx
  const composerState = composerStateFor({ initialized: isInitialized, authLoading: loading, entry: activeEntry })
  const sendDraft = useCallback(({ text, mentions }: { text: string; mentions: MentionRef[] }) => {
    void sendMessage(text, mentions.length > 0 ? { mentions } : undefined)
  }, [sendMessage])

  // A draft must not move to another user on this device.
  useEffect(() => {
    clearDrafts()
  }, [user?.id])
```

Add `import type { MentionRef } from '../../lib/mentions/types'` to the imports.

6. On the message `ScrollView` (line 184), add the props `keyboardShouldPersistTaps="handled"` and `keyboardDismissMode="on-drag"` (R46).
7. Replace the whole block from `{activeEntry.chatEnded ? (` (line 273) to its closing `)}` (line 297) with:

```tsx
      <ChatComposer
        chatId={activeChatId}
        state={composerState}
        showEnd={messages.length > 0}
        onSend={sendDraft}
        onNewChat={createConversation}
        onEndChat={endActiveChat}
      />
```

The `KeyboardAvoidingView` (lines 143-147) and the question card (lines 264-271) stay as they are.

- [ ] **Step 2: Type check and test**

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 3: Check the composer in the simulator**

Reload the app. Do each step and compare with the expected result.

1. Look at an empty chat. Expected: the placeholder "Ask anything" and the hint row "Type @ to tag a product" (AC2).
2. Type "Is @". Expected: 4 skeleton rows, then up to 5 products and up to 10 categories.
3. Type "bio". Expected: the old rows stay with a small spinner, then new rows show.
4. Tap a product row while the keyboard is open. Expected: the field shows "Is @<name> " with a tinted chip. The keyboard stays open (AC8, AC28).
5. Press Backspace two times. Expected: the chip changes back into "@", and the list opens again (AC10).
6. Type "crea", tap the "Creatine" category, and type "mb". Expected: the drill-down shows only matching products. Delete back past "crea". Expected: the main list shows (AC9).
7. Type "mail a@b.com". Expected: no list (AC3). Type "@ ". Expected: no list (AC4).
8. Tag a product and send. Expected: the bubble shows the chip at once. Tap the chip. Expected: the keyboard closes and the product sheet opens (AC23).
9. Leave the chat and open it again from History. Expected: the chip shows again (AC16).
10. Type "my card is 4111 1111 1111 1111" and tap Send. Expected: the alert "Send this message?" with "Edit" in bold and "Send anyway". Tap "Edit". Expected: the card number is selected (AC18, AC22).
11. Send a message and look at the field while the answer streams. Expected: the field takes no text, and Send is off (AC25).
12. Look at the gap between the composer and the keyboard. Expected: 8 pt, and the full list shows above the composer (AC27).
13. Type a draft in one chat, change to another chat, and come back. Expected: the draft is still there (E21).

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/ChatScreen.tsx
git commit -m "feat(04b): use the new composer on the chat screen"
```

---

### Task 18: Device checks and the pull request

**Files:**
- No code change, unless a check fails.

**Interfaces:**
- Consumes: the finished feature.
- Produces: the device results and an open PR.

- [ ] **Step 1: Run the full suite**

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 2: The IME and text test (AC24, owner)**

The owner runs this on an iPhone on iOS 17 and an iPhone on the latest iOS, with the Hindi keyboards added. Install a dev build with `npx expo run:ios --device`. For each input method, put one chip before the cursor and one chip after it. Then enter text with:

1. English, with autocorrect and keyboard suggestions.
2. Dictation of two sentences.
3. The Hindi (Devanagari) keyboard: 20 words with conjuncts.
4. The Hindi (Transliteration) keyboard: 10 words with candidate picks.
5. The Japanese (Romaji) keyboard: 10 words with candidate picks.
6. Emoji with skin tones.
7. A paste of 2,000 characters.

Expected: the field text is the intended text, and no character doubles or goes away. The cursor stays in place, and the chips stay.

If any method fails: set `INLINE_CHIP_SPANS` to `false` in `src/components/chat/composer/flags.ts` (R23, D2). Run the full test again with the chip tray. Commit with the message `fix(04b): use the chip tray, inline spans failed AC24`.

- [ ] **Step 3: VoiceOver check (AC29)**

On a device with VoiceOver on, move through the composer and the list. Expected: each control and each row reads its full label. A pick reads "Tagged" and the label. A bubble chip is in the Links rotor.

- [ ] **Step 4: Frame check (R55, R56, AC30)**

Node 28 owns the S3 frame measure. If node 28 has not shipped it, use an interim check: build in release mode (`npx expo run:ios --device --configuration Release`), open a chat with 50 messages, and type 8 characters per second for 30 s. Expected: no visible frame drop. Then paste 8,000 characters with 10 chips and type. Expected: no lag. Record the result in the PR text, and mark AC30 as "interim" until node 28 ships.

If frames drop: profile first. If the keyboard motion is the cause, switch to `react-native-keyboard-controller 1.22.4` with `npx expo install react-native-keyboard-controller` (D13). Do not add it for any other cause.

- [ ] **Step 5: Scan the diff for secrets**

Run: `git diff main...HEAD | grep -n -i -E "secret|service_role|sb_secret|password|token" || true`
Expected: no secret value. Variable names such as `getToken` are acceptable. `.env` must not be in the diff.

- [ ] **Step 6: Push and open the PR**

```bash
git push -u origin HEAD
gh pr create --base main --title "04b: chat composer with @ mentions" --body "$(cat <<'EOF'
## What changes

- The chat composer tags products with @. A pick list searches, shows categories, and opens a drill-down.
- The app sends each message with a mentions block that has the product ids (spec 04b section 4.2).
- Sent messages show chips. A tap on a product chip opens a product sheet.
- A warning shows before a send that looks like it has a card number, a one-time code or PIN, a PAN, or an Aadhaar number.
- The logic is pure TypeScript in src/lib/mentions with vitest tests.

## Spec

Spec v2 · 04b Chat text input · 2026-10-01 (Notion).

## Checks

- npm test and npm run typecheck pass.
- AC24 (IME on devices): <result>
- AC29 (VoiceOver): <result>
- AC30 (frames): <result, interim or S3>

## Out of scope

- Send and Stop during a turn, and the queue (node 19).
- Server use of the ids (node 06).
EOF
)"
```

Fill each `<result>` line with the result of Steps 2 to 4 before you run the command.

- [ ] **Step 7: Count the open PRs**

Run: `gh pr list --state open`
Expected: a list. Tell the owner the number of open PRs (global CLAUDE.md).

---

## Spec coverage

| Spec item | Task |
| --- | --- |
| R1, D14 (draft in the composer) | 16, 17 |
| R2 to R6 (field, Return, hint, limits, drafts) | 12, 16 |
| R7 (query) | 3 |
| R8 to R17 (pick list, search, drill-down, cap) | 6, 10, 11, 15, 16 |
| R18 to R23 (chips, edits, fallback) | 4, 5, 14, 16 |
| R24 to R29 (send, frame, local refs, starters) | 4, 8, 16, 17 |
| R30 (history) | 6, 9, 14 |
| R31 to R36 (sensitive-data warning) | 7, 16 |
| R37 to R41 (product sheet) | 10, 13, 14 |
| R42 to R44 (states) | 12, 16, 17 |
| R45 to R47 (keyboard and layout) | 16, 17 |
| R48, R49 (iOS text, AC24) | 16, 18 |
| R50 to R54 (accessibility) | 6, 13, 14, 15, 16, 18 |
| R55, R56 (performance) | 18 |
| R57 (pure TypeScript module) | 2 to 12 |
| R58 (node 06 fixtures) | 8 (spec 4.2 shape until node 06 ships) |
| R59 (score scale port) | 1 |

## Unresolved questions

- AC30 sign-off: OK to use the interim release-build check until node 28 ships S3?
- Plan home: keep this file in the repo, or also put a copy in Notion under node 04b?
