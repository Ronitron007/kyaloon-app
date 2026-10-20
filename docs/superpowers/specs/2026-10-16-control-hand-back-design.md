# Control hand-back: the phone returns control to the agent by rule

Date: 2026-10-16. Owner direction (Abhay, 2026-10-16): after a step that needs the user, the agent takes control back by itself. The user must not hand control back again and again.

This note changes node 12 design §10 ("Back to agent mode only by an explicit tap on Resume"). D51 stays: in user mode, nothing about the page goes to a server.

## Problem

1. Any touch on the page puts the native browser in user mode (`AgentBrowserController.swift`, `recognizer.onTouch`).
2. Only `resume()` returns agent mode, and no app code calls it.
3. So after a login, an OTP or a stray touch, every later agent action is `refused_user_control`, and the model ends the task. Three live runs on 2026-10-15 failed this way.

## Rule

The phone owns the control switch, because only the phone sees the touches and the page. The model never decides it.

1. **Two owners.** The agent or the user has the page. The phone keeps one state: `agent`, `user_handoff(kind)`, or `user_takeover`.
2. **Chores return by themselves.** For a handoff of kind login, otp, captcha, location or identity_check, the phone watches the page on the device. It returns control when the blocking signal clears, the page stays settled for 2 s, and the user does not touch the page for 2.5 s. Then it answers the handoff `resolved` with the new page.

| Kind | Done when |
|---|---|
| login | `login_wall` and `otp_prompt` are false, and the stage is not `login` |
| otp | `otp_prompt` is false |
| captcha | `challenge` and `agent_block` are false |
| location | `location_prompt` is false |
| identity_check | `identity_check` is false |

3. **Decisions wait for a tap.** For approval, address, outside_host, cart_cta and stuck, the user's answer is the input. The card keeps its buttons, and only a tap answers.
4. **A stray touch is a pause.** A touch while the agent drives starts `user_takeover`. After 4 s with no new touch, the phone returns control. A device call that arrives while the user has control waits on the phone, for 60 s at most, and then runs. It does not fail.
5. **Guards.** The phone never returns control by itself in these cases:
   - when the stage is `payment`,
   - while the user is in a UPI app,
   - after the user taps "Keep control".
6. **Privacy (D51).** The phone reads the page in agent mode only, after it returns control. It sends nothing while the user has control. Secret fields stay masked in every read.
7. **Where the agent picks up.** The handoff result carries the new page. The task block and the step lines in the history tell the model where it stopped. The model continues from that step and does not repeat a step that worked, such as an add to cart (check `cart_count`).

## Owners

| Part | Node |
|---|---|
| The state, the done table, the idle timer, the call hold | 21 (client) |
| A device-only read of signals in user mode, so the phone needs no mode flip to check | 12 (native) |
| The "Agent resumes in 3 s" bar and the Keep control button | 22 (UI) |

The demo branch `abhay/node-21-demo` builds rules 1 to 5 in JS only, with no native change. It returns control, reads the page, and keeps control with the agent if the chore is not done. A later touch takes control again.
