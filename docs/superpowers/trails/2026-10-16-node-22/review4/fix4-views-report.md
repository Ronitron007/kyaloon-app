# fix4-views report: E4 items W1, W2, N1 to N7

Branch `abhay/node-22-fix4-views`, cut from `7a052f2`.

## Commits

- `bbbb4da` pin the payment total and flags above the ask footer (W1)
- `806581a` let VoiceOver reach the ask card and its buttons (W2)
- `32d9865` close a React Native keyboard when the ask sheet opens (N1)
- `e31b6a5` remount the banner buttons when the banner ask changes (N2)
- `ebd958d` trace a touch on the take-over banner in Debug (N3)
- `561aa4b` keep a card inert when it opens during the sheet close (N4)
- `8d9a4ea` keep the reopen window constant private (N4)
- `a34f72f` forbid a WatchTarget in the browser layer (N5)
- `caf8878` keep a slow press on the Watch area as a tap (N6)
- `06e6bc9` pin the disabled choices in the ask card footer (N7)

## Items

All items are fixed. Each new test name ends with its item tag.

| Item | Red | Planted mutations, each fails |
|---|---|---|
| W1 | `pinned: undefined`, total and 3 flags in the body. Guard: `pinnedAfterScroll: false, flash: false` | `pinned: []`, total in body rows, pinned in the ScrollView, no flash |
| W2 | `expected false to be true` | `accessible={true}`, prop dropped |
| N1 | `imported: false, onOpen: false` | no dismiss, effect with no deps |
| N2 | no `<View key={view.key}` match | unkeyed row |
| N3 | `bannerTouch is not a function`, view `live: undefined`, guard `surface: false, free: false` | handler in Release, log with no `live`, view `live: true`, no Surface spread, bare free `onPress` |
| N4 | `closedAt: undefined`, `live: [true, true, true]`, `wake: null` | no `closedAt` rule, `<=` window, close with no `closedAt` |
| N5 | By mutation: a `WatchTarget` in the layer passed the old guard and `tsc` | same plant |
| N6 | `- "maxDuration": 60000` | no `maxDuration`, no `maxDistance`, no `enabled`, success ignored, no `watchTapOf` on the screen |
| N7 | By mutation: `v_footer_enabled_only` passed the old suite | same mutation |

## Decisions the brief did not make

1. W1: the body review block is `{ lines, rows }`. A `Separator` tops the pinned part. The flagged seed raises 3 flags, not 4.
2. N1: as the brief says, a web page keyboard is not covered, because `Keyboard.dismiss()` does not reach a WKWebView field. `KeyboardController.dismiss()` resigns the window first responder and can close it.
3. N3: `BannerView` gets `key` and `live`. The free key is `'free'`. The event `agent_ui.banner_touch` is a literal, so a Release grep finds it. `SheetTouch` is now `TouchTrace`.
4. N4: the window is strict (below 1000 ms). A reopen of the same ask also waits 300 ms.
5. N6: the tap rule is now `watchTapOf` in `agent-ui-view.ts`, tested with a fake builder. This also kills three E4 survivors (`r_tap_*`).
6. No new copy strings. `AgentLab.tsx` has no change.

## Device checks for the lead

- W1: `pay flagged` and a recovered `pay tall` on the smallest simulator (about 160 pt of body). If the flash ends inside the open animation, move it to `onChange(0)`.
- W2: one VoiceOver pass on a listing card and a payment card.
- N1: the composer keyboard closes when an ask opens.
- N3: `banner_touch` lines in Debug, 0 hits in Release.
- N6: a press longer than 500 ms takes over. A drag does not.

## Gates

`typecheck` exit 0. Agent subset: 27 files, 639 tests pass. `lint:comments:ts --all`: no output. `FC_SEED=265` and `FC_SEED=3`: 309 tests each. `npm test`: 77 files, 2399 tests.

## Open

Spec rows R72, R74, R75, R77 and the accepted list need the lead. W3 stays open.
