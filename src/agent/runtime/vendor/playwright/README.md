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

The imports of these files stay in this folder.

## Changes

The changes are in types, import paths and comments only, except the node key change, the hidden name change, the click target change and the field value change in `injected/ariaSnapshot.ts`, the click target change and the fixed layer change in `injected/ariaSnapshotDistiller.ts`, and the field value change in `injected/roleUtils.ts`. Each other file compiles to the same JavaScript as the Playwright file, except the license line and the import paths.

### The node key

Playwright gives each element a ref string such as `e12` and stores it on the element as the `_ariaRef` property. The page runtime must not store anything on page objects, and it numbers an element only when a reply shows it. `computeAriaRef` in `injected/ariaSnapshot.ts` now gives each node a key from the module counter `lastRef` and stores nothing on the element. The key only marks the node and links it to its element in `snapshot.info`. The public number (`ref_base + n`) comes from the `RefRegistry` in `src/agent/runtime/refs.ts` when the reader puts the element in its reply.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 33 to 37 | `type AriaRef = {...}` | Removed. Nothing uses it. |
| 39 | `let lastRef = 0;` | Kept. The counter gives the key. |
| 227 to 233 | `_ariaRef` read and write on the element, a new ref when the role or the name changed | `ariaNode.ref = String(++lastRef);` |

Two behaviors change with this edit. The key of an element is new on each read, so nothing outside one read uses it. The `refPrefix` option no longer has an effect.

### Field values in accessible names

The accessible name rule for an embedded control (step 2E) puts the value of a field that sits in a label, a button, a link, a heading or an `aria-labelledby` target into the name of that element. An example is a `label` around four boxes of a one-time code: the name of the first box contains the digits of the other three boxes. The page runtime must never show the value of a secret field (contract `SECRET_FIELD_CLASSES`, and every `input[type=password]`), and a field of another class can hold a number that the model must not read as a label. Thus `getTextAlternativeInternal` in `injected/roleUtils.ts` now gives an empty text for the value of every embedded field, whatever its class. The field keeps its own name, and the page reader shows its value through the field path, masked when it is a secret. Four places in the rule for an embedded control change:

- the textbox branch returns an empty text for every textbox and searchbox (an `input`, a `textarea`, or an element with `contenteditable`), in place of the value or the text content;
- the combobox branch returns an empty text for a `select` (in place of the text of the chosen option) and for an `input` (in place of the chosen option of its listbox, or its value);
- the range branch (progressbar, scrollbar, slider, spinbutton, meter) returns an empty text for an `input`, such as `type="number"`, in place of its `value` attribute.

A field made of other elements (an ARIA combobox on a `div`, a `div` with `aria-valuenow`) is unchanged.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 750 to 754 | the textbox branch: the value of an `input` or a `textarea`, else `element.textContent` | `return emptyCompositeString();` |
| 758 to 772 | `let selectedOptions`, the `select` branch, the listbox branch and the `input` value fallback | `if (tagName === 'SELECT' \|\| tagName === 'INPUT') return emptyCompositeString();`, then the listbox lookup with `const` |
| 776 (2 new lines after it) | – | `if (tagName === 'INPUT') return emptyCompositeString();` |

### Editing hosts

An element with its own `contenteditable` attribute is an editing host: the user types in it, and its content is its value. WebKit gives such an element the text area role (`AccessibilityRole::TextArea`). Playwright gives it the implicit role of its tag (`generic` for a `div`) and a name from its content when the role allows one. The page runtime treats an editing host as a field, so that its value reaches the model only through the field path, masked when it is a secret. `isEditingHost` is a new export of `injected/roleUtils.ts`. The body is never a host: a page with `contenteditable` on the body would become one field, the text walker would give no block, and the observation would be blank.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 293 | `return getImplicitAriaRole(element);` | `return isEditingHost(element) ? 'textbox' : getImplicitAriaRole(element);` |
| 986 (1 new line after it), 987 | `if (allowsNameFromContent(role, options.embeddedInTargetElement === 'descendant') \|\|` | A comment, then the whole condition of step 2F under `!isEditingHost(element) && (...)`. |
| 1128 (8 new lines after it) | – | A comment and `export function isEditingHost(element: Element): boolean { ... }`. |

### Field values in the tree

Playwright gives the node of an `input` or a `textarea` its value as a string child. The distiller can lift that string into a text node, and the page reader can then show it as a text item or as the name of an element. A page sets the role of its own fields, so an `input` with `role="generic"` or `role="button"` showed its password or one-time code. `toAriaNode` in `injected/ariaSnapshot.ts` now leaves the children of an `input` or a `textarea` empty. The page reader reads a value through the field path only (`controlValue` and `maskValue` in `src/agent/runtime/reader/fields.ts`), which masks a secret.

An element with its own `contenteditable` attribute (an editing host) holds its value as DOM text. A page can build a one-time-code box from such an element and give it any role. `generateAriaTree` now does not enter an editing host, so its text never becomes a child of any node. The page reader shows the host as a field with its masked value (`isEditingHost` in `injected/roleUtils.ts`, see "Editing hosts" below).

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 151 | `processElement(childAriaNode \|\| ariaNode, element, ariaChildren, visible);` | The same call under `if (!roleUtils.isEditingHost(element))`, after a two-line comment. |
| 301 to 304 | `if (element instanceof HTMLInputElement \|\| element instanceof HTMLTextAreaElement) { ... result.children = [element.value]; }` | Removed. A comment names this section. |

### Names of elements that aria hides

In `ai` mode, the tree keeps an element that is visible on the screen, also when aria hides it (`ariaOrVisible`). Playwright gives such an element an empty accessible name. A page can hide an ancestor of an open modal from aria, for example with `aria-hidden="true"` on the body. Then an image in the modal has no name, and `removeNamelessImages` in `injected/ariaSnapshotDistiller.ts` removes it. An image-only close control of the modal is then lost. `toAriaNode` now computes the name of such an element with the hidden content included.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 137 | `toAriaNode(element, options, nameSourceElements)` | `toAriaNode(element, options, nameSourceElements, !isElementVisibleForAria)` |
| 235 | `toAriaNode` has three parameters | A fourth parameter, `hiddenForAria: boolean` |
| 257 | `roleUtils.getElementAccessibleName(element, false)` | `roleUtils.getElementAccessibleName(element, hiddenForAria)` |

### Click targets where the pointer cursor starts

In `ai` mode, the element where the pointer cursor starts is a click target, and the reader gives it a ref. The cursor is inherited, so the children of that element also have the pointer cursor. Two Playwright rules lost such a click target when it was a plain element with only text in it:

- `toAriaNode` makes no node for an inline generic element with one text node, for example a `span`. A `span` with the pointer cursor, such as a "Change" control after an address, then had no node and no ref. `toAriaNode` now keeps the node when the pointer cursor starts at the element (`startsPointerCursor`). That is, the parent in the flat tree has another cursor, the element does not have `display: contents`, and no ancestor is a link or a button.
- `inlineTextIntoGeneric` in `injected/ariaSnapshotDistiller.ts` moves the text of a nameless leaf generic into its generic parent, and removes the leaf. When the leaf was the click target and the parent was only a wrapper, the ref was lost. The plugin now keeps a leaf that is the click target root, unless a link or a button holds it. `isClickTargetRoot` checks the ancestors of the leaf, the parent included.

A child that only inherits the pointer cursor still has no node of its own, so it gets no ref. A link or a button is the click target of the pointer elements in it (`kClickTargetRoles`). WebKit gives a link the `auto` cursor and a button the `default` cursor, so without this rule a pointer `span` in a link would split the link.

| File | Lines in Playwright | Playwright | Here |
|---|---|---|---|
| `injected/ariaSnapshot.ts` | 21 | `import { distillAriaSnapshot } from './ariaSnapshotDistiller';` | `kClickTargetRoles` is also imported |
| `injected/ariaSnapshot.ts` | 22 | `import { computeBox, getElementComputedStyle, isElementVisible } from './domUtils';` | `parentElementOrShadowHost` is also imported |
| `injected/ariaSnapshot.ts` | 219 (17 new lines after it) | – | `function startsPointerCursor(element, box)` and `function flatTreeParent(element)` |
| `injected/ariaSnapshot.ts` | 261 | `... element.childNodes[0].nodeType === Node.TEXT_NODE)` | `... element.childNodes[0].nodeType === Node.TEXT_NODE && !startsPointerCursor(element, box))` |
| `injected/ariaSnapshotDistiller.ts` | 105 (3 new lines after it) | – | A comment and `export const kClickTargetRoles = new Set<string>(['link', 'button']);` |
| `injected/ariaSnapshotDistiller.ts` | 233 | `exit(node: aria.AriaNode)` | `exit(node: aria.AriaNode, ctx: DistillerContext)` |
| `injected/ariaSnapshotDistiller.ts` | 240 (3 new lines after it) | – | `const chain = { ...ctx, ancestors: [...ctx.ancestors, node] };`, then `if (isClickTargetRoot(child, chain) && !chain.ancestors.some(ancestor => kClickTargetRoles.has(ancestor.role)))` and `return;` |

### Fixed layers

`unwrapSingleChildGenerics` in `injected/ariaSnapshotDistiller.ts` replaces a nameless generic with its one child node. When the generic was a fixed sheet and the child was a wrapper, the tree lost the fixed element. The reader finds a blocking layer by its element, so the page showed no layer. The plugin now keeps a generic whose element has `position: fixed`.

| Lines in Playwright | Playwright | Here |
|---|---|---|
| 18 (new line after it) | – | `import { getElementComputedStyle } from './domUtils';` |
| 154 (3 new lines after it) | – | `const element = node.ref ? ctx.snapshot.info.get(node.ref)?.element : undefined;`, then `if (element && getElementComputedStyle(element)?.position === 'fixed')` and `return;` |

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
