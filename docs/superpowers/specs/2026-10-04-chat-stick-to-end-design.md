# Stick to the end of the chat

Date: 2026-10-04.

## 1. Purpose

The transcript stays on the newest line while an answer streams.

The transcript stays still when that new text is already off screen.

A button then takes the user to the bottom.

## 2. What goes wrong today

`ChatScreen` stores a pin flag.

Every scroll event sets that flag from the gap under the viewport.

A new token makes that gap larger than 80 points before the scroll runs.

The next event clears the flag.

The viewport then stays on the start of the answer.

`scrollToEnd` runs with animation.

The animation aims at an old height, so the viewport jumps toward the top.

The content container also uses `grow` while messages are on screen.

On iOS that growth can set the scroll offset to 0.

A scroll handler also called `scrollToEnd`.

That call fires a new scroll event.

The two calls chase each other, and the viewport jumps to the top.

## 3. Rules

Follow mode stays on while the hidden gap is under 80 points.

A gap of 80 points or more turns follow mode off after a user drag or a fling.

The end is also on screen when the content is shorter than the viewport.

The end counts as on screen before the scroll view has a height.

When the content grows, follow the end if it was on screen.

Do not follow during a user drag or a fling.

Do not follow when the end was already off screen.

During a drag or a fling, follow mode tracks the current position.

A position within 80 points of the end turns follow mode on.

Content growth is the only event that scrolls to the end.

That scroll does not animate.

A scroll event does not scroll again.

A scroll event keeps follow mode unless a finger drag or a fling is in progress.

The button shows only while an answer streams and follow mode is off.

The button sits in the center, directly above the composer.

A question card stays above the button.

The button is a HeroUI icon button with a down arrow.

Its label is "Scroll to bottom".

A tap turns follow mode on and scrolls to the end with no animation.

When the stream stops, the button hides.

The scroll offset then stays where it is.

A change of conversation turns follow mode on and scrolls to the end.

The empty welcome keeps `grow`, so the prompt stays centered.

A transcript that has messages does not use `grow` on the content container.

## 4. Out of scope

Keyboard lift stays on the library default, `always`.

No button shows when the user only reads old messages.

## 5. Tests

Unit tests cover the follow rules in `src/lib/chat/stick-to-end.test.ts`.

The screen calls those rules. It does not keep a second copy of them.

## 6. Files

`src/lib/chat/stick-to-end.ts` holds the rules.

`src/components/chat/useStickToEnd.ts` applies the rules to the scroll view.

`src/components/chat/ScrollToEndButton.tsx` is the button.

`src/components/chat/ChatScreen.tsx` mounts the button and drops `grow` for a transcript.
