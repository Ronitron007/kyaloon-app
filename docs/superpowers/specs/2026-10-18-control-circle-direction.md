# Control circle: owner direction (2026-10-18)

Source: the first signed-in staging run of the owner on the iPhone 17e simulator. The build was a Debug build of `abhay/node-22-call-hold` (PR #31). The product was Organic India Ashwagandha on Blinkit.

## What the owner saw

- In Watch, the lower half of the screen held the run status, the step lines, "Back to chat" and "Take over".
- The page showed only in the top half.
- The Expo dev-client gear sat on the Blinkit search icon.
- After "Back to chat", the chat screen gave no visible way back to the page.

## What the owner asked for

The owner wrote these two requests (verbatim):

```text
1. There seems to be a very awful glitch where there are too many pop ups
   overlapping, and the user cant see the agent work, fix this, plus these
   popups should live somewhere on top as a small control circle or centre on
   clicking which the user can switch between control like a manager.

2. Once I go back to the chat screen accidentally or deliberately, there is no
   way to see the browser window where the agent is working, there should be a
   very evident button on clicking which the window opens where the work is
   going on.
```

## Notes from the code map

- The "pop-up" in Watch is the lower 45 percent of `RunScreen`.
- `frameOf` cuts the web view clip to 55 percent of the screen (`watchHeight`).
- In a take-over, the banner sits above the page and makes the web view smaller (N22-D32).
- The gear is the Expo dev-client floating button. Only Debug builds show it.
- The dev menu preference turns the gear off. A Release build never shows it.
- From chat, the only way back to the page is the "Watch" button of the closed Start card.
- That card is in the transcript, so it moves out of view when the chat scrolls.

## Rules that stay

- An open ask stays visible until a button answers it (invariant 7, N22-D34).
- A collapse never answers an ask and never hides it.
- The UI reads no page content (invariant 11).
- Only fixed-copy app controls answer an ask (invariant 14, N22-D45).
- The payment review card stays the only check of the total before Pay (N22-R25).
- The UPI fallback shows on every payment take-over (N22-D9).
- Watch takes no page touch (invariant 15).
- One `AgentBrowserView` serves the whole app (N22-D3).
- The view is never unmounted and its `zIndex` never changes (N22-D33).
