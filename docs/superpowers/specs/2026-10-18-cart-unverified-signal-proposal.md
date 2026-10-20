# Proposal · `cart_unverified` signal · 2026-10-18

- Status: proposal for the owner of the agent contracts. Not built. This PR changes no contract file.
- Source: run 5 on 2026-10-18, the first signed-in staging run on the iPhone 17e simulator.

## 1. Problem

1. The agent added the item. Then Cloudflare answered `POST /v5/carts` with its challenge page (566 KB) for a few minutes.
2. Blinkit showed "My Cart", "Oops! something went wrong" and "Try Again".
3. The runtime reported `[signals] cart_count=0`. The model read an empty cart, tried 3 times in 55 s, and stopped with `cannot_proceed`.
4. 7 minutes later, one reload got the real cart: 1 item, grand total Rs 272.

The true state on the error page was "cannot verify", not "empty".

## 2. What the app does now, with no contract change

- On the `cart` stage, a cart label with no number gives no `cart_count`.
- Exception: the page says that the cart is empty ("your cart is empty", "no items in your cart", "कार्ट खाली है"). Then `cart_count=0`. So a remove of the last item with `cart_count_delta: -1` still gives `ok`.
- Off the `cart` stage, a cart control with no number still gives `cart_count=0`.
- The rule uses the stage, the absence of a number, and a general empty-cart statement. It reads no Blinkit error text.
- The model reads the page text for all other cases and decides.

## 3. The gap

An absent key is an implicit fact. The model must know that "stage `cart` and no `cart_count`" means "cannot verify".

- Without a contract change, the Worker prompt can state that rule today.
- With a contract change, the observation can state it as a fixed fact.

## 4. Proposal

Add one optional boolean signal, `cart_unverified`.

| Item | Value |
|---|---|
| Key | `cart_unverified` |
| Type | `z.boolean().optional()`, written only as `true` |
| Place in `SIGNAL_KEYS` | right after `cart_count` |
| Set by | the runtime, on the `cart` stage, when it finds a cart label, no count and no empty-cart statement |
| Model text | `[signals] cart_unverified=true` |
| New I06 rule | `cart_count` and `cart_unverified` are never both present |

The observation grammar already parses each key that is not special as `true` or `false`. So the grammar needs only the new key in `SIGNAL_KEYS`.

## 5. Work after approval

1. kyaloonAI `src/contracts`: the `Signals` shape, `SIGNAL_KEYS`, the I06 rule, the fixtures, and a new release.
2. This app: sync the mirror, set `AGENT_CONTRACTS_RELEASE`, add the key to the Swift `Signals` and to the `ObservationComposer` order.
3. The runtime (`src/agent/runtime/reader/signals.ts`): set `cart_unverified` in the case that now gives no `cart_count`.
4. The Worker prompt: on `cart_unverified=true`, reload once or wait, then hand off. Never treat it as an empty cart.

## 6. Limits

- The signal says only that the page shows no count. It never decides that the cart matches the task, and it never grades a cart.
- An empty cart page with words outside the empty-cart pattern also gives the signal. The model tells the two states apart from the page text.

## 7. Decision for the owner

Approve the key name and the release, or choose another form, for example a `cart_state` enum.
