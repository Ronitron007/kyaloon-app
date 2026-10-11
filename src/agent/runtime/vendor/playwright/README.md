# Vendored Playwright code

This folder holds a copy of the Playwright aria snapshot reader. The page runtime uses it to read the page in the AI mode.

- Source: https://github.com/microsoft/playwright
- Tag: `v1.64.0`
- Commit: `606ecd8b34bac100db32561b6278ffd76e5eb3cd` (the tag is a lightweight tag on this commit)
- License: Apache License 2.0. `LICENSE` and `NOTICE` are byte-identical copies of the repository root files at the tag.
- `isomorphic/cssTokenizer.ts` came into Playwright from tabatkins/parse-css under CC0. The file keeps its CC0 notice.

## Files

| Vendored file | Original path at the tag |
|---|---|
| `injected/ariaSnapshot.ts` | `packages/injected/src/ariaSnapshot.ts` |
| `injected/ariaSnapshotDistiller.ts` | `packages/injected/src/ariaSnapshotDistiller.ts` |
| `injected/domUtils.ts` | `packages/injected/src/domUtils.ts` |
| `injected/roleUtils.ts` | `packages/injected/src/roleUtils.ts` |
| `isomorphic/ariaSnapshot.ts` | `packages/isomorphic/ariaSnapshot.ts` |
| `isomorphic/ariaSnapshotRenderer.ts` | `packages/isomorphic/ariaSnapshotRenderer.ts` |
| `isomorphic/cssTokenizer.ts` | `packages/isomorphic/cssTokenizer.ts` |
| `isomorphic/stringUtils.ts` | `packages/isomorphic/stringUtils.ts` |
| `isomorphic/yaml.ts` | `packages/isomorphic/yaml.ts` |
| `injected/actionability.ts` | Functions of `packages/injected/src/injectedScript.ts` (see "Ported functions") |
| `LICENSE` | `LICENSE` |
| `NOTICE` | `NOTICE` |

The spec names 8 files. `isomorphic/ariaSnapshotRenderer.ts` imports two functions from `./yaml`, so `isomorphic/yaml.ts` is a ninth file.

## Changes

Changes 1 to 8 do not change what the code does. Except for the first-line comment, each of them is a type change or an import path. Change 9 changes how a node gets its ref. Change 10 exports a function. Change 11 changes which text a name holds. Change 12 removes a value from the tree.

1. All files: a new first line, `/*! Copyright (c) Microsoft Corporation. Licensed under the Apache License, Version 2.0. Modified by Kyaloon. */`. esbuild keeps a `/*!` comment as a legal comment. The original header stays below the new line.

2. `injected/ariaSnapshot.ts`, `injected/ariaSnapshotDistiller.ts` and `injected/roleUtils.ts`: each `@isomorphic/<name>` import is now `../isomorphic/<name>`.

3. `isomorphic/ariaSnapshot.ts`: a local `declare namespace yamlTypes` replaces `import type * as yamlTypes from 'yaml'`. The namespace declares only the members that the file uses: `Range`, `ParseOptions`, `LineCounter`, `YAMLError`, `NodeBase`, `Scalar`, `Pair`, `YAMLMap`, `YAMLSeq`, `Document` and `parseDocument`. `NodeBase.range` is required, as in the yaml `ParsedNode` types that `parseDocument` returns. The app does not depend on the yaml package.

4. `isomorphic/ariaSnapshot.ts`: the 7 casts `(x as any).range` are now `(x as yamlTypes.NodeBase).range`. The `value` parameter of `KeyParser._assert` is now `unknown`.

5. `isomorphic/stringUtils.ts`: `isString`, `formatObject` and `formatObjectOrVoid` take `unknown` in place of `any`. `formatObject` reads a key through `(value as Record<string, unknown>)[key]` (2 places). `(re as any).unicodeSets` is now `re.unicodeSets`. `(escaped as any)[char]` is now `escaped[char as keyof typeof escaped]` (2 places).

6. `isomorphic/cssTokenizer.ts`: `CSSParserToken.toJSON()` returns `Record<string, unknown>` in place of `any`.

7. `injected/roleUtils.ts`: `validRoles.includes(role as any)` is now `role as AriaRole`. `.includes(element as any)` on the label list is now `element as HTMLLabelElement`.

8. `injected/ariaSnapshot.ts`: `computeAriaRef` reads and writes `_ariaRef` through `Element & { _ariaRef?: AriaRef }`. `cachedRegex` uses one local `holder` of type `aria.AriaTextValue & { [cachedRegexSymbol]?: RegExp | null }`. `ariaNodeElement` and `setAriaNodeElement` use `aria.AriaNode & { [elementSymbol]: Element }`. Change 9 later removed the `_ariaRef` part.

Changes 4 to 8 remove each `any`, because the repo allows no `any`, also in vendored files. After changes 2 and 3, the strict TypeScript check of the repo found no error.

9. `injected/ariaSnapshot.ts`: the caller gives the refs.

   - `AriaTreeOptions` and `InternalOptions` have a new optional function, `refFor(ariaNode, element)`. The `ai` mode passes it on.

   - `computeAriaRef` keeps the Playwright rule for which node gets a ref: a visible node that receives pointer events. For such a node, it calls `refFor`. When `refFor` returns a number, the node gets that number as its ref, as a string. When `refFor` returns `undefined` or is absent, the node gets no ref.

   - The module counter `lastRef`, the type `AriaRef` and the `_ariaRef` property on the element are removed. Thus this file writes nothing on a page element.

   - The page runtime gives each such node a key that is unique in one read. The key only marks the node. The public number (`ref_base + n`) comes later from the runtime `RefRegistry` (`src/agent/runtime/refs.ts`), when the reader puts the element in its reply (ruling PB-13).

   - Playwright gave a new ref when the role or the name of an element changed. The registry maps elements only, so one element keeps one number while it lives.

10. `injected/ariaSnapshot.ts`: `ariaNodeElement` is exported. The page reader uses it to get the element of each node.

11. `injected/roleUtils.ts`: the value of a field no longer goes into the name of another element. The accessible name rule (step 2E) puts the value of a field that sits in a label, a button, a link, a heading or an `aria-labelledby` target into the name of that element. A secret value, for example the boxes of a one-time code in one label or the chosen month of a card expiry, then reaches the reply in a name. Four places in `getTextAlternativeInternal`, in the rule for an embedded control, now return an empty string:
    - the textbox branch, for an `input` or a `textarea` (in place of its value);
    - the combobox branch, for an `input` without a selected option (in place of its value);
    - the combobox branch, for a `select` (in place of the text of the chosen option; the dead `select` code below it is removed);
    - the range branch (progressbar, scrollbar, slider, spinbutton, meter), for an `input` such as `type="number"` (in place of its `value` attribute, which React and server renders keep equal to the value).

    The field keeps its own name, and the reader shows its own value separately, masked when it is secret. A field made of other elements (an ARIA combobox, a `div` with `aria-valuenow`) is unchanged.

12. `injected/ariaSnapshot.ts`: the node of an `input` or a `textarea` no longer gets its value as a text child (`result.children = [element.value]`). The distiller (`inlineTextIntoGeneric`) lifts the text child of a nameless generic node into its parent, so a value of an `input` with a generic role could become a text item. The page reader never used this child.

Add each later change to this list.

## Ported functions

`injected/actionability.ts` is not a copy of a whole file. It holds five methods of the `InjectedScript` class in `packages/injected/src/injectedScript.ts` at the same tag, as plain functions. The page actions use them for the target checks of spec 5.5. The file keeps the Apache header and the first-line comment of change 1.

1. `retarget`: unchanged, except that `(element as any).isContentEditable` is now a local `isContentEditable` function.

2. `elementState`: only the states `visible`, `enabled` and `editable`. The runtime runs in the main frame only, so the `frameVisible` argument is removed. For an element that cannot be edited, the `editable` state returns `notEditable`. Playwright throws an error there.

3. `checkElementIsStable` (in Playwright `_checkElementIsStable`): an async loop in place of a chain of `requestAnimationFrame` calls. The caller gives the frame wait and the frame count. The runtime gives a frame wait that also ends after 100 ms, because a hidden web view runs no animation frame. The 15 ms rule for a WebKit bug on Windows is removed. The Playwright retry loop around the checks is not ported.

4. `expectHitTarget`: it returns the hit element and its parents, in place of a text that describes the hit element. The runtime finds the ref of the cover in this list. `getElementComputedStyle` replaces `this.window.getComputedStyle`.

5. `selectText`: unchanged, except for type checks with `instanceof` in place of casts.
