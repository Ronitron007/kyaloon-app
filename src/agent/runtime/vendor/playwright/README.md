# Vendored Playwright reader

These files come from Playwright (https://github.com/microsoft/playwright), tag `v1.64.0`, commit `606ecd8b34bac100db32561b6278ffd76e5eb3cd`. The page runtime uses them to read the accessibility tree of a page.

## Files

| File here | File in Playwright | License |
|---|---|---|
| `injected/ariaSnapshot.ts` | `packages/injected/src/ariaSnapshot.ts` | Apache-2.0 |
| `injected/roleUtils.ts` | `packages/injected/src/roleUtils.ts` | Apache-2.0 |
| `injected/domUtils.ts` | `packages/injected/src/domUtils.ts` | Apache-2.0 |
| `injected/ariaSnapshotDistiller.ts` | `packages/injected/src/ariaSnapshotDistiller.ts` | Apache-2.0 |
| `isomorphic/ariaSnapshot.ts` | `packages/isomorphic/ariaSnapshot.ts` | Apache-2.0 |
| `isomorphic/ariaSnapshotRenderer.ts` | `packages/isomorphic/ariaSnapshotRenderer.ts` | Apache-2.0 |
| `isomorphic/stringUtils.ts` | `packages/isomorphic/stringUtils.ts` | Apache-2.0 |
| `isomorphic/cssTokenizer.ts` | `packages/isomorphic/cssTokenizer.ts` | CC0 1.0 Universal |
| `isomorphic/yaml.ts` | `packages/isomorphic/yaml.ts` | Apache-2.0 |
| `LICENSE` | `LICENSE` | The Apache License 2.0, with no change |
| `NOTICE` | `NOTICE` | The Playwright notice, with no change |

`yamlTypes.ts` is Kyaloon code. It is not a Playwright file.

The imports of these files stay in this folder, with two exceptions. `injected/ariaSnapshot.ts` imports the ref registry from `src/agent/runtime/refs.ts` (see "The ref registry" below). `injected/roleUtils.ts` imports `isSecretField` from `src/agent/runtime/reader/fields.ts` (see "Secret fields in accessible names" below).

## Changes

The changes are in types, import paths and comments only, except the ref registry change, the hidden name change and the click target change in `injected/ariaSnapshot.ts`, the click target change in `injected/ariaSnapshotDistiller.ts`, and the secret field change in `injected/roleUtils.ts`. Each other file compiles to the same JavaScript as the Playwright file, except the license line and the import paths.

### The ref registry

Playwright gives each element a ref string such as `e12` and stores it on the element as the `_ariaRef` property. The page runtime needs integer refs of the form `ref_base + n` that stay the same between reads, and it must not store anything on page objects. `computeAriaRef` in `injected/ariaSnapshot.ts` now reads the ref from the `RefRegistry` in `src/agent/runtime/refs.ts`, which keeps a `WeakMap` from the element to its ref in the private world.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 24 (new line after it) | – | `import { refs } from '../../../refs';` |
| 33 to 39 | `type AriaRef = {...}` and `let lastRef = 0;` | Removed. Nothing uses them. |
| 227 to 233 | `_ariaRef` read and write on the element, a new ref when the role or the name changed | `ariaNode.ref = String(refs.refFor(ariaNodeElement(ariaNode)));` |

Two behaviors change with this edit. A ref is now per element only: a change of the role or the name of an element keeps its ref. The `refPrefix` option no longer has an effect, because the registry numbers the refs.

### Secret fields in accessible names

The accessible name of an element can contain the value of a text field in it. An example is a `label` around four boxes of a one-time code: the name of the first box contains the digits of the other three boxes. The page runtime must never show the value of a secret field (contract `SECRET_FIELD_CLASSES`, and every `input[type=password]`). Thus `getTextAlternativeInternal` in `injected/roleUtils.ts` now gives an empty text for an embedded `input` or `textarea` when `isSecretField` in `src/agent/runtime/reader/fields.ts` returns true.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 21 (new line after it) | – | `import { isSecretField } from '../../../reader/fields';` |
| 748 (4 new lines after it) | – | `if ((tagName === 'INPUT' \|\| tagName === 'TEXTAREA') && isSecretField(element)) {`, then `options.visitedElements.add(element);` and `return emptyCompositeString();` |

### Names of elements that aria hides

In `ai` mode, the tree keeps an element that is visible on the screen, also when aria hides it (`ariaOrVisible`). Playwright gives such an element an empty accessible name. A page can hide an ancestor of an open modal from aria, for example with `aria-hidden="true"` on the body. Then an image in the modal has no name, and `removeNamelessImages` in `injected/ariaSnapshotDistiller.ts` removes it. An image-only close control of the modal is then lost. `toAriaNode` now computes the name of such an element with the hidden content included.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 137 | `toAriaNode(element, options, nameSourceElements)` | `toAriaNode(element, options, nameSourceElements, !isElementVisibleForAria)` |
| 235 | `toAriaNode` has three parameters | A fourth parameter, `hiddenForAria: boolean` |
| 257 | `roleUtils.getElementAccessibleName(element, false)` | `roleUtils.getElementAccessibleName(element, hiddenForAria)` |

### Click targets where the pointer cursor starts

In `ai` mode, the element where the pointer cursor starts is a click target, and the reader gives it a ref. The cursor is inherited, so the children of that element also have the pointer cursor. Two Playwright rules lost such a click target when it was a plain element with only text in it:

- `toAriaNode` makes no node for an inline generic element with one text node, for example a `span`. A `span` with the pointer cursor, such as a "Change" control after an address, then had no node and no ref. `toAriaNode` now keeps the node when the pointer cursor starts at the element, that is, when its parent has another cursor.
- `inlineTextIntoGeneric` in `injected/ariaSnapshotDistiller.ts` moves the text of a nameless leaf generic into its generic parent, and removes the leaf. When the leaf was the click target and the parent was only a wrapper, the ref was lost. The plugin now keeps a leaf that is the click target root (`isClickTargetRoot`), unless the parent is a click target itself.

A child that only inherits the pointer cursor still has no node of its own, so it gets no ref.

| File | Lines in Playwright | Playwright | Here |
|---|---|---|---|
| `injected/ariaSnapshot.ts` | 22 | `import { computeBox, getElementComputedStyle, isElementVisible } from './domUtils';` | `parentElementOrShadowHost` is also imported |
| `injected/ariaSnapshot.ts` | 225 (6 new lines after it) | – | A comment and `function startsPointerCursor(element, box)`: the cursor is `pointer`, and the cursor of the parent is not `pointer` |
| `injected/ariaSnapshot.ts` | 261 | `... element.childNodes[0].nodeType === Node.TEXT_NODE)` | `... element.childNodes[0].nodeType === Node.TEXT_NODE && !startsPointerCursor(element, box))` |
| `injected/ariaSnapshotDistiller.ts` | 230 (1 new line after it) | – | A comment line about the click target root |
| `injected/ariaSnapshotDistiller.ts` | 233 | `exit(node: aria.AriaNode)` | `exit(node: aria.AriaNode, ctx: DistillerContext)` |
| `injected/ariaSnapshotDistiller.ts` | 240 (2 new lines after it) | – | `if (!(node.ref && hasPointerCursor(node)) && isClickTargetRoot(child, ctx))`, then `return;` |

### The license line

Line 1 of each file is a new `/*!` comment. esbuild keeps `/*!` comments and writes them to `runtime.js.LEGAL.txt`, because the build sets `legalComments: 'external'`.

- The 8 Microsoft files get `/*! Copyright (c) Microsoft Corporation. Licensed under the Apache License, Version 2.0. Modified by Kyaloon. */`.
- `isomorphic/cssTokenizer.ts` gets `/*! Licensed under CC0 1.0 Universal. From tabatkins/parse-css, through Playwright v1.64.0. Modified by Kyaloon. */`. The header of the file says that its code is CC0, not Apache-2.0. Thus the file does not get the Microsoft line.

### Import paths

Playwright maps `@isomorphic/x` to `packages/isomorphic/x`. This repo has no such map. Thus each `@isomorphic/x` import is now `../isomorphic/x`.

| File | Lines in Playwright |
|---|---|
| `injected/ariaSnapshot.ts` | 17, 18, 19 |
| `injected/roleUtils.ts` | 17, 21 |
| `injected/ariaSnapshotDistiller.ts` | 17, 18, 20 |

### The yaml type import

Line 106 of `isomorphic/ariaSnapshot.ts` imports types from the `yaml` package. This repo does not have that package. The line now imports the types from `../yamlTypes`.

`yamlTypes.ts` declares the names that `isomorphic/ariaSnapshot.ts` uses: `parseDocument`, `Scalar`, `YAMLMap`, `YAMLSeq`, `LineCounter`, `ParseOptions`, `Range` and `YAMLError`. The classes have constructor types, so the `instanceof` checks compile. The caller of `parseAriaSnapshot` gives the YAML library as an argument. Thus the file needs only the types. The runtime does not call `parseAriaSnapshot`.

`yamlTypes.ts` declares `range` as always present on `Scalar`, `YAMLMap` and `YAMLSeq`. In the `yaml` package, `range` is optional. With this declaration, `isomorphic/ariaSnapshot.ts` compiles with no other change.

### No `any`

The repo bans `any`, also in vendored files. Each `any` is now `unknown` or the type that the code uses.

| File | Lines in Playwright | Playwright | Here |
|---|---|---|---|
| `injected/ariaSnapshot.ts` | 227, 230 | `element as any` | The lines are gone. See "The ref registry". |
| `injected/ariaSnapshot.ts` | 338, 339, 349 | `template as any` | `template as aria.AriaTextValue & { [cachedRegexSymbol]: RegExp \| null }` |
| `injected/ariaSnapshot.ts` | 539, 543 | `ariaNode as any` | `ariaNode as aria.AriaNode & { [elementSymbol]: Element }` |
| `injected/roleUtils.ts` | 273 | `role as any` | `role as AriaRole` |
| `injected/roleUtils.ts` | 746 | `element as any` | `element as HTMLLabelElement` |
| `isomorphic/ariaSnapshot.ts` | 170, 183, 197, 214, 228, 249, 275 | `(… as any).range` | `(… as { range?: yamlTypes.Range }).range` |
| `isomorphic/ariaSnapshot.ts` | 530 | `_assert(value: any, …)` | `_assert(value: unknown, …)` |
| `isomorphic/stringUtils.ts` | 37 | `isString(obj: any)` | `isString(obj: unknown)` |
| `isomorphic/stringUtils.ts` | 50, 71 | `value: any` in `formatObject` and `formatObjectOrVoid` | `value: unknown` |
| `isomorphic/stringUtils.ts` | 58, 63 | `value[key]` | `(value as Record<string, unknown>)[key]` |
| `isomorphic/stringUtils.ts` | 106 | `(re as any).unicodeSets` | `re.unicodeSets` |
| `isomorphic/stringUtils.ts` | 159, 162 | `(escaped as any)[char]` | `(escaped as Record<string, string>)[char]` |
| `isomorphic/cssTokenizer.ts` | 553 | `toJSON(): any` | `toJSON(): Record<string, unknown>` |

## Compare a file with Playwright

```sh
git clone --depth 1 --branch v1.64.0 https://github.com/microsoft/playwright
diff playwright/packages/isomorphic/ariaSnapshot.ts isomorphic/ariaSnapshot.ts
```

## Update to a new tag

1. Copy the 9 files, `LICENSE` and `NOTICE` from the new tag.
2. Do each change in this file again.
3. Change the tag and the commit at the top of this file.
4. Run `npm run typecheck` and `npm run test:runtime`.
