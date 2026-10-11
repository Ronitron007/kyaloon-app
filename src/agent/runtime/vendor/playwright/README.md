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
| `LICENSE` | `LICENSE` |
| `NOTICE` | `NOTICE` |

The spec names 8 files. `isomorphic/ariaSnapshotRenderer.ts` imports two functions from `./yaml`, so `isomorphic/yaml.ts` is a ninth file.

## Changes

The changes do not change what the code does. Except for the first-line comment, each change is a type change or an import path.

1. All files: a new first line, `/*! Copyright (c) Microsoft Corporation. Licensed under the Apache License, Version 2.0. Modified by Kyaloon. */`. esbuild keeps a `/*!` comment as a legal comment. The original header stays below the new line.

2. `injected/ariaSnapshot.ts`, `injected/ariaSnapshotDistiller.ts` and `injected/roleUtils.ts`: each `@isomorphic/<name>` import is now `../isomorphic/<name>`.

3. `isomorphic/ariaSnapshot.ts`: a local `declare namespace yamlTypes` replaces `import type * as yamlTypes from 'yaml'`. The namespace declares only the members that the file uses: `Range`, `ParseOptions`, `LineCounter`, `YAMLError`, `NodeBase`, `Scalar`, `Pair`, `YAMLMap`, `YAMLSeq`, `Document` and `parseDocument`. `NodeBase.range` is required, as in the yaml `ParsedNode` types that `parseDocument` returns. The app does not depend on the yaml package.

4. `isomorphic/ariaSnapshot.ts`: the 7 casts `(x as any).range` are now `(x as yamlTypes.NodeBase).range`. The `value` parameter of `KeyParser._assert` is now `unknown`.

5. `isomorphic/stringUtils.ts`: `isString`, `formatObject` and `formatObjectOrVoid` take `unknown` in place of `any`. `formatObject` reads a key through `(value as Record<string, unknown>)[key]` (2 places). `(re as any).unicodeSets` is now `re.unicodeSets`. `(escaped as any)[char]` is now `escaped[char as keyof typeof escaped]` (2 places).

6. `isomorphic/cssTokenizer.ts`: `CSSParserToken.toJSON()` returns `Record<string, unknown>` in place of `any`.

7. `injected/roleUtils.ts`: `validRoles.includes(role as any)` is now `role as AriaRole`. `.includes(element as any)` on the label list is now `element as HTMLLabelElement`.

8. `injected/ariaSnapshot.ts`: `computeAriaRef` reads and writes `_ariaRef` through `Element & { _ariaRef?: AriaRef }`. `cachedRegex` uses one local `holder` of type `aria.AriaTextValue & { [cachedRegexSymbol]?: RegExp | null }`. `ariaNodeElement` and `setAriaNodeElement` use `aria.AriaNode & { [elementSymbol]: Element }`.

Changes 4 to 8 remove each `any`, because the repo allows no `any`, also in vendored files. After changes 2 and 3, the strict TypeScript check of the repo found no error.

Add each later change to this list.
