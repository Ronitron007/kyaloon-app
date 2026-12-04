# Spec v2 · 04c Component library · 2026-10-02

> Copy of the Notion page [Spec v2 · 04c Component library · 2026-10-02](https://app.notion.com/p/3ec0f33f442e81239fb4dbfa6fb0c475), taken on 2026-10-02. The owner reviews the Notion page. Keep this copy in step with it.

> **Draft v2 for owner review.** Spec only. Written on 2026-10-02. It replaces [Spec v1](https://app.notion.com/p/3ec0f33f442e819fa1abeb667599d0e7).
>
> **Owner rules (2026-10-02):** React Native only. Use a maintained component kit and add only the Kyaloon palette. Reuse, recycle, never reimplement. Look for what exists before you build.
>
> **Owner decisions (2026-10-02):** the kit is HeroUI Native (v1 Q1). The scoped gesture-handler override is approved (v1 Q2).

## Changes from v1

- The owner chose HeroUI Native and approved the override. v2 has no open questions.
- Section 2.3 adds the gesture-handler findings and the simulator run.
- R18 is new: do not use `BottomSheetTextInput`.
- Correction (2026-10-02): v1 and the first v2 said the app has no palette. It has one, `src/components/chat/theme.ts`. Table 5.1 now uses it. Section 3 is now verified at `f2ab428`.

## 1. Purpose and scope

### 1.1 Purpose

Give the app one maintained React Native component kit with the Kyaloon palette. Screens then use ready components, not hand-made ones.

### 1.2 In scope

- Install the kit and its styling engine.
- The Kyaloon theme: colors and corner radius.
- Move the 6 current UI files to kit components.

### 1.3 Out of scope

- New screens and features. Other nodes own them.
- The chat composer field. Node 04b owns it.
- Dark mode. The app follows the system appearance (light and dark). Palette: Forest & Cream (owner, 2026-10-29).
- Web code of any kind (owner, 2026-10-02: React Native only).

## 2. What exists (survey, 2026-10-02)

### 2.1 Past React Native projects of the owner

I read every local project with `expo` or `react-native` in its `package.json`. I also checked the owner's GitHub repositories.

| Project | Expo / React Native | Kit | Commits | Kit work in it |
|---|---|---|---|---|
| TaDaa | 53 / 0.79.5 | Tamagui 1.132 (19 packages) | 2 | Only `tamagui.config.ts`. `components/ui` holds 4 Expo template files. |
| Stephanios | 52 / 0.76.7 | Tamagui 1.125 | 1 | Same as TaDaa. |
| Remember | 54 / 0.81.4 | `react-native-elements` 3.4.3 | 6 | The package only. No kit components. |
| lovesearch | 55 / 0.79.3 | None | 18 | None. |
| midl-journal | 57 / 0.86.3 | None | 77 | None. It is the source of kyaloon-app. |
| my-expo-app | 51 / 0.74.5 | None | None | An Expo template. |

Result: no past React Native project has kit work to migrate. The Tamagui setups are templates, and Tamagui fails our type check (section 2.3). From the web projects, this spec takes only the Kyaloon color values in RealDose `web/src/app/globals.css`. It takes no web code.

### 2.2 React Native kits

| Kit | Components | Palette input | Status on 2026-10-02 | Verdict |
|---|---|---|---|---|
| 1. HeroUI Native 1.0.10 (Apache-2.0) | 43. They include a bottom sheet, toast, dialog, select, chip, avatar, skeleton, spinner, text field, tabs, and menu. | One CSS file with about 20 named colors, such as `--background`, `--accent`, and `--danger`. | Release 2026-09-21. 3.7k stars. Its preview app is in the App Store. Its example app runs Expo 57. | **Use** (owner). It passed the spike (2.3). |
| 2. Tamagui 2.7.7 (MIT) | About 50. | A 12-step color scale for each theme. | Release 2026-08-15. 14.2k stars. | No. It failed the strict type check in the spike (2.3). |
| 3. React Native Reusables (MIT) | 32. No bottom sheet and no toast. | CSS variables with shadcn names. | Last push 2026-09-27. 8.7k stars. Its showcase runs Expo 56. | No. It has fewer components, and we must copy each component file into the repo. |
| 4. gluestack-ui 5 (MIT) | About 60. | NativeWind 4 tokens (Tailwind 3 engine). | Release 2026-06-25. 5.3k stars. MIT on npm. | No. We must copy about 60 component files into the repo. It also uses the older Tailwind 3 engine. |
| 5. `react-native-ui-lib` 9.1.0 (MIT, Wix) | A large set. | `Colors.loadColors`. | Release 2026-06-28. 7.2k stars. | Not tested. It adds its own native module (`uilib-native`). HeroUI Native adds only native packages that Expo SDK 58 lists. |
| 6. `react-native-paper` 5.15.3 (MIT) | About 35. | A Material Design 3 theme. | Active. | No. It gives the Android look in an iOS-only app. |
| 7. Expo UI (`@expo/ui` ~58.0.9) | Native SwiftUI controls. | Tint colors per control. | Part of SDK 58. | Not the kit. It has no shared theme for our palette. A later node can use it for single native controls, such as menus. |

Big open-source chat apps (Bluesky, Mattermost, Expensify) use their own design systems. These are app code, not packages, so we cannot install them.

### 2.3 Spike (2026-10-02)

Setup: a scratch copy of kyaloon-app at `5018827`, outside the repo. It runs Expo 58.0.0, React Native 0.88.0-rc.3, and strict TypeScript. A test screen used each kit with the RealDose palette values: card, button, chip, text field, switch, avatar, spinner, skeleton, bottom sheet, toast, dialog, select, and slider. Table 5.1 sets the same variables with the app palette.

| Check | HeroUI Native 1.0.10 | Tamagui 2.7.7 |
|---|---|---|
| `npm install`, with no `--force` | Fails with ERESOLVE. Its peer range for `react-native-gesture-handler` is `^2.28.0`, and SDK 58 uses 3.x. One scoped `overrides` entry fixes it (R2). | Passes. |
| `npx tsc --noEmit` (strict) | 0 errors. It needs one line: `declare module '*.css'`. | 5 errors. The style props `padding`, `gap`, `alignItems`, and `backgroundColor` fail on the React Native 0.88 types. |
| `npx expo export --platform ios` | Passes. The Hermes bundle is 5.6 MB, and it holds the palette values. | Passes. The Hermes bundle is 3.7 MB. |
| Run on an iPhone 17 simulator (iOS 26.2) | Passes. The palette shows. The bottom sheet opened and closed 10 times, with a swipe down and with a tap outside it. 3 toasts showed, and one swiped away. The dialog closed with its X and with a drag. The select took "2 kg". The slider and the switch moved. The text field took digits. Dark appearance kept the light colors. The owner ran part of this check on 2026-10-02. | Not done. Tamagui failed the type check. |

- React Native 0.88 makes its strict TypeScript types the default. Its `package.json` points `types` to `./types_generated/index.d.ts`. HeroUI Native (issue #497) and Uniwind fixed their types for this in August and September 2026. Tamagui has no issue for it.
- HeroUI Native fixed a gesture-handler 3 bug in PR #480 (2026-08-31). Its peer range still says `^2.28.0`. No upstream issue asks for the range change yet.
- Gesture-handler use. The HeroUI Native dialog, select, slider, toast, and portal code imports `Gesture`, `GestureDetector`, and `GestureHandlerRootView`. Its bottom sheet uses `@gorhom/bottom-sheet` 5.2.14 (peer range `>=2.16.1`). That package imports `Gesture`, `GestureDetector`, `State`, and `TextInput`.
- Gesture-handler 3.3.0 still exports `Gesture`, `GestureDetector`, and `State`. Its `GestureDetector` accepts the old gesture objects. It renamed `TextInput` to `LegacyTextInput`. So gorhom's `BottomSheetTextInput` gets `undefined` and fails when it renders. HeroUI Native code does not use `BottomSheetTextInput`. Only its docs suggest it (R18).

## 3. Current state (kyaloon-app, `f2ab428`)

- 6 files have UI: `app/sign-in.tsx` (122 lines), `app/auth/callback.tsx` (29), `app/_layout.tsx` (19), `src/components/chat/ChatScreen.tsx` (288), `src/components/chat/ToolCards.tsx` (387), and `src/components/chat/ChatMarkdown.tsx` (248).
- They use only React Native core views: `Text` 69 times, `View` 29, `Pressable` 17, `TextInput` 5, `ActivityIndicator` 3, `KeyboardAvoidingView` 1, `ScrollView` 1, and `Image` 1.
- All styles are inline: 118 `style` blocks. There is no `StyleSheet`.
- The app has its own palette. `src/components/chat/theme.ts` (11 lines) exports `colors` with 9 values. All 6 files import it, 113 times in total. Table 5.1 lists the values.
- The screen code also has 3 hex colors: `#fff` (7 times), `#000`, and `#F4F0E5`.
- `react-native-gesture-handler` 3.3.0 comes in through `expo-router`. It is not a direct dependency. SDK 58 lists `~3.2.1`.

## 4. Requirements

### 4.1 Kit

- R1. Install `heroui-native` 1.0.10 and its peers with `npx expo install`, so each Expo-listed package gets its SDK 58 version: `uniwind`, `tailwindcss` 4, `tailwind-merge`, `tailwind-variants`, `@gorhom/bottom-sheet`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`, `react-native-svg`, and `expo-blur`.
- R2. Add one scoped override to `package.json` (owner approved on 2026-10-02): `"heroui-native": { "react-native-gesture-handler": "$react-native-gesture-handler" }`. Remove it when HeroUI Native accepts gesture-handler 3 in its peer range.
- R3. After the install, follow the lockfile rule in `CLAUDE.md`: 15 rolldown binding entries.
- R4. Add `metro.config.js`. It wraps the Expo config with `withUniwindConfig`, with `cssEntryFile: './global.css'` and `dtsFile: './src/uniwind-types.d.ts'`.
- R5. In `app/_layout.tsx`, import `global.css`. Wrap the app in `GestureHandlerRootView` and `HeroUINativeProvider`.
- R6. Add `declare module '*.css'` to a `.d.ts` file, so the strict type check passes.
- R18. Do not use `BottomSheetTextInput` from `@gorhom/bottom-sheet`. It imports `TextInput` from gesture-handler, and gesture-handler 3 has no such export. For a text field in a sheet, use the kit `Input`.

### 4.2 Theme

- R7. `global.css` imports `tailwindcss`, `uniwind`, and `heroui-native/styles`. It sets the values of table 5.1. The app palette (`theme.ts`) is the source. RealDose web fills only the gaps, as values. Copy no web code.
- R8. Score colors are theme colors too: `score-green` #769B37, `score-gold` #d4a843, `score-orange` #EA7A0D, `score-red` #B42625, and their `-ink` versions. Product score badges use them.
- R9. The app follows the system appearance. `app.json` sets `userInterfaceStyle: automatic`. `global.css` sets light and dark values per Forest & Cream (section 5.1). Do not call `Uniwind.setTheme('light')`.
- R10. Use the system font (SF Pro) for the MVP.

### 4.3 Move the current UI to the kit

- R11. Each control that has a kit component uses it: buttons, text fields, spinners, cards, chips, and dialogs. `View`, `Text`, and `ScrollView` stay for layout.
- R12. Replace `colors.*` from `theme.ts`, inline colors, and inline sizes with theme classes, such as `bg-background`, `text-foreground`, and `bg-accent`. Screen code has no hex colors. Delete `theme.ts` when no file imports it.
- R13. Do not change the chat composer field. Node 04b owns it.
- R14. Keep all behavior. Only the look changes.

### 4.4 Checks

- R15. On an SDK 58 simulator, open each moved screen. Open and close the bottom sheet 10 times. Show 3 toasts, and swipe one away. Open a dialog and a select. Move a slider. These are the kit parts that use gesture-handler. The app must not crash or show a red error screen.
- R16. `npm run typecheck` and `npm test` pass.
- R17. VoiceOver reads each kit control by its label.

## 5. Interfaces and shapes

### 5.1 Theme values (Forest & Cream, owner 2026-10-29)

Light and dark hex values live in `global.css`. The table lists the light roles from the app palette research.

| HeroUI variable | Light | Dark |
|---|---|---|
| `--background` | #F6F3EA | #121411 |
| `--foreground` | #1C1C1A | #EEEBE2 |
| `--surface`, `--overlay` | #FFFFFF | #1B1E1A / #262A25 |
| `--surface-foreground`, `--overlay-foreground` | #1C1C1A | #EEEBE2 |
| `--default` | #EFEBE0 | #242823 |
| `--default-foreground` | #1C1C1A | #EEEBE2 |
| `--muted` | #55534D | #B2AEA3 |
| `--field-placeholder` | #706E67 | #8F8B81 |
| `--field-border` | #8F8A7C | #6A6F67 |
| `--accent` | #1B4332 | #8FCFA6 |
| `--accent-foreground` | #FFFFFF | #0B2216 |
| `--secondary` | #DCE9DF | #22392B |
| `--secondary-foreground` | #1B4332 | #CFE7D7 |
| `--success` | #3F6E1F | #A3C966 |
| `--warning` | #8A5A12 | #E7B266 |
| `--danger` | #9B2C2C | #F2A097 |
| `--border` | #E5E1D6 | #2F342E |
| `--separator` | #DDD8CB | #3A4039 |
| `--radius` | 0.75rem | 0.75rem |

The foreground on `--success`, `--warning`, and `--danger` is #FFFFFF in light mode. Dark mode uses the paired dark foreground tokens in `global.css`.

### 5.2 Provider tree

```tsx
// app/_layout.tsx
import '../global.css'
import { Stack } from 'expo-router'
import { HeroUINativeProvider } from 'heroui-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider>
        <Stack />
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}
```

Node 04b adds its `KeyboardProvider` around `HeroUINativeProvider`. The HeroUI Native example app uses the same order.

### 5.3 Files

- New: `global.css`, `metro.config.js`, `src/css.d.ts`, and `src/uniwind-types.d.ts` (Uniwind writes it when Metro starts).
- Changed: `package.json`, `package-lock.json`, and the 6 UI files of section 3.
- Deleted: `src/components/chat/theme.ts`, when no file imports it (R12).

## 6. Behavior

- Every screen shows the Kyaloon colors for the current system appearance.
- A phone in dark mode shows the dark Forest & Cream palette.
- Kit components keep their own press feedback, animations, and accessibility labels.

| Failure | Expected result |
|---|---|
| HeroUI Native widens its peer range | Remove the override (R2). |
| The bottom sheet fails R15 with gesture-handler 3 | Use the Expo Router form sheet for sheets. The app has it already (`react-native-screens`). Keep the other kit components. |
| The install adds an iOS permission or entitlement | Stop and tell the owner. The spike expects none. |

## 7. Security and privacy

- The kit makes no network calls and needs no new permission.
- After the install, check the generated `Info.plist` and entitlements, as `CLAUDE.md` asks.

## 8. Acceptance criteria

- **AC1 (R1 to R3).** Given: a clean checkout. When: `npm ci` runs. Then: it passes with no `--force` and no `--legacy-peer-deps`. The lockfile has 15 rolldown binding entries.
- **AC2 (R6, R16).** Given: the change. When: `npm run typecheck` runs. Then: it shows 0 errors.
- **AC3 (R7, R12).** Given: any screen. When: it shows. Then: its colors come from table 5.1. The screen code has no hex color.
- **AC4 (R9).** Given: a phone in dark mode. When: the app opens. Then: it shows the dark Forest & Cream colors from `global.css`.
- **AC5 (R11).** Given: the sign-in screen. When: it shows. Then: its buttons are kit `Button` components in the accent color.
- **AC6 (R15).** Given: an SDK 58 simulator. When: a tester opens and closes the bottom sheet 10 times and shows 3 toasts. Then: the app does not crash.
- **AC7 (R14).** Given: sign-in, chat send, and tool cards. When: a tester uses them. Then: they work as before.
- **AC8 (R17).** Given: VoiceOver is on. When: a tester moves through a screen. Then: VoiceOver reads each control by its label.

## 9. Dependencies

- Node 04 (done): the SDK 58 base.
- Node 04b: its pick list rows, chips, and product sheet use this kit. Its composer field stays a separate native field.
- Owner: approved the override on 2026-10-02.

## 10. Decisions and open questions

### Open questions

- None. The owner decided Q1 and Q2 of v1 on 2026-10-02.

### Decisions

- **D1. No migration from past projects.** The React Native projects hold only template-level kit setup. Web projects are out (owner: React Native only).
- **D2. HeroUI Native, not Tamagui.** Tamagui fails the strict type check on React Native 0.88. Rejected: the legacy React Native types, because the app uses the strict types (`TextInputInstance`, `ScrollViewInstance`).
- **D3. No copy-in kits.** React Native Reusables and gluestack 5 copy each component into the repo, so we would own and maintain that code. React Native Reusables also has no bottom sheet and no toast.
- **D4. No `react-native-paper`.** It gives the Material look in an iOS-only app.
- **D5. `react-native-ui-lib` not tested.** It adds its own native module. HeroUI Native passed with no native module outside the SDK 58 list.
- **D6. Expo UI is not the kit.** Its SwiftUI controls have no shared theme. A later node can use it for single native controls.
- **D7. The app palette `theme.ts` is the source of table 5.1.** The app ships it today, and all screens use it. RealDose web fills only the gaps: `--default`, `--success`, `--radius`, and the score colors. Each value maps by meaning, for example `--accent` takes `brand`. Rejected: RealDose web values for every variable (the first version of v1 and v2), because they change the look of the app.
- **D8. System appearance.** The app supports light and dark. `userInterfaceStyle` is `automatic`. Palette: Forest & Cream (owner, 2026-10-29).
- **D9. System font for the MVP.** The RealDose web fonts need font files in the app. A later node can add them if the owner asks.
- **D10. The spike ran on a simulator (2.3), and R15 runs again in the build.** The real app has more screens than the test screen.
- **D11. Delete `theme.ts` after the move.** One palette source is enough. Rejected: two palettes side by side.
