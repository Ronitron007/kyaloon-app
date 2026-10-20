# fix3-views report: items 9 to 14

Branch `abhay/node-22-fix3-views`, cut from `03bd06f`.

## Commits

- `ff6b748` refactor(agent-ui): keep the swap settle time in the pure sheet state (item 10)
- `a07c7d8` fix(agent-ui): keep the banner buttons off for 300 ms after the banner swaps (item 11)
- `c4a8c2f` fix(agent-ui): scroll a tall ask card and keep its buttons in a fixed footer (item 9)
- `1582cc1` fix(agent-ui): start a take-over only on a tap of the Watch area, not on a drag (item 12)
- `7a83f9d` fix(chat): close the product sheet when an ask sheet or the notice opens (item 13)
- `5068d86` feat(agent-ui): trace a touch on the ask sheet and each sheet state in Debug (item 14)

## Items

| Item | Status | Red assertion (before the fix) | Planted proof: mutation, then failing test |
|---|---|---|---|
| 9 | Fixed, device check open | `footer: expected 3 buttons, received []` | footer `[]`: 3 tests. Cap without the top inset: "the sheet bounds keep...". `pay tall` sends the flagged seed: "listing tall and pay tall...". Title of 119 units: "the tall seeds sit at the contract maximum..." |
| 10 | Fixed | `settled[*].disabled: expected false, received true` | `sheetLive` ignores the clock: 3 tests. `sheetWakeIn` returns null: "a swapped card is not live 299 ms...". 299 ms window: 3 tests. Second swap keeps the old time: "a second swap inside the window..." |
| 11 | Fixed | `Resume disabled: expected true, received false`, wake `null` | No settle time: 2 tests. `bannerViewOf` passes `true` (the old layer line): "the swap from Resume agent...". Close ignores the window: "a swap from an ask banner to the free banner..." |
| 12 | Fixed, device check open | none possible in node | A Pressable or a gesture import in the layer: "the browser layer has no touch target of its own..." |
| 13 | Fixed | `covers: expected true, received false` | Page-only rule: 2 tests. Surface-only rule: "the consent notice and a shown page..." |
| 14 | Fixed | `expected [] to deeply equal [sheet_touch x2]` | Touch handler in Release, state log in Release: "without __DEV__, the sheet gets no touch handler...". Log without `live`: "in a Debug build, a touch on the sheet logs..." |

## Decisions the verdict did not make

1. Item 9 uses a react-native `ScrollView`, not `BottomSheetScrollView`. Under dynamic sizing, gorhom's scrollable writes its content height into the sheet height (`useBottomSheetContentSizeSetter`) and races the HeroUI `BottomSheetView` layout. I keep dynamic sizing, so a short card stays short. `enableContentPanningGesture={false}` lets the plain ScrollView scroll. Content `maxHeight` = screen − top inset − 36. `maxDynamicContentSize` = screen − top inset − 12.
2. The tall payment seed raises all four flags, not two. The tall listing sets every `observed` field.
3. `worker.mjs` prints every usage line (`LAB_USAGE_LINES`), so the start line shows `listing tall` and `pay tall`.
4. Item 11 also settles a swap from an ask to the free banner. "Close" is off for 300 ms.
5. The pure views `askCardOf`, `sheetCardOf` and `bannerViewOf` hold the button state.
6. Item 12 keeps `Gesture.Tap()`. RNGH 3.2 marks it deprecated. HeroUI and gorhom use the same API in this app. `WatchTarget` in `RunScreen.tsx` serves the run screen and the lab.

## Open

- Node tests cannot render, so three component-only mutations survive: a no-op timer callback, the old run screen target, the old `ChatScreen` selector. Without the timer, a card goes live at its next render after `settleAt`.
- Device checks: `pay tall` and `listing tall` on an iPhone SE, a drag and a back swipe on the Watch area, the two new trace lines.
- The model property "if the frame view differs before and after an event..." fails at random seeds `-178116748` and `-172552992`. It fails at `03bd06f` too. The model owner owns it.
- `CLAUDE.md` line 39 does not list `listing tall` and `pay tall`.
- The model owner renames `openAskOf`. `agent-ui-view.test.ts` imports it.

## Gates

`npm run typecheck` exit 0. Agent suites: 27 files, 608 tests pass. `lint:comments:ts --all` prints nothing. `npm test`: 77 files, 2368 tests pass. `FC_SEED=265` and `FC_SEED=3`: 282 tests pass.
