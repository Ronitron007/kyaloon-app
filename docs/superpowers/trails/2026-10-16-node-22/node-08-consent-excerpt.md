# Node 08 consent spec v2: the parts node 22 uses (Notion copy, read 2026-10-16)

Source: "Spec v2 · 08 Consent, privacy, legal · 2026-10-01", https://bedecked-ring-e12.notion.site/Spec-v2-08-Consent-privacy-legal-2026-10-01-3ec0f33f442e819a9fc3ecf713813791
Status on the page: draft v2 for owner review. The node 08 board row says "Done (owner). Node 22 shows the consent copy before the first task. Node 34 builds the DPDP processing log."
Node 08 trap: Apple guideline 5.1.2(i) needs explicit permission before personal data goes to a third-party AI. The consent screen must come before the first model call that sees a page.

The text below is a verbatim copy. Do not restyle it. The notice copy is load-bearing.

## 3.1 Consent purposes and gates

08-R1 Two purposes. The iOS app asks for two separate consents: ai_chat (the chat and its AI model) and buying_agent (the browser agent). Each has its own notice, version, grant, and withdrawal.
08-R2 AI chat before the first message (changed). The app sends no chat message, no tool result, and no write to the user-details store before the user grants ai_chat.
08-R3 Agent before the first page read (changed). The phone runs no browser tool before the user grants buying_agent at the required version. It also uploads no page text, screenshot, step record, or order evidence before that grant.
08-R4 Proxy gate (changed). The proxy checks consent on every connection, from every client. Without ai_chat, it refuses user_msg frames. Without buying_agent, it refuses start_purchase_task results and every browser-tool result. It sends the error consent_required and does not forward the frame.
08-R5 Worker check (changed). On each connect, the proxy gives the Worker a consent snapshot (section 4.6). The Worker puts the user-details store into a model call only if the snapshot has ai_chat. It puts page content into a model call only if the snapshot has buying_agent.
08-R6 Provider lock. The Worker calls only the model providers that the snapshot names. It never falls back to a provider that the user did not see on the notice.
08-R7 Upload gate. Each endpoint that takes page-derived data (screenshots, step records, order evidence) checks buying_agent before it stores anything.
08-R8 (material change list, partial copy): a new processor or model provider; a new data category that leaves the phone or goes to the model, for example a new field in the user-details store; an item that leaves the secret list (08-R51); a new purpose; a longer retention; a new storage country. Wording, layout, and translation changes raise only the minor version.
08-R9 New consent after a material change. When the required major version rises, the gates treat older grants as consent_outdated. The app shows the new notice before the next task (agent) or the next message (chat). A task that already runs finishes under its grant.

## 3.2 Notice content and presentation

08-R10 Exact copy. The notices use the text in sections 4.1 and 4.2. The API serves each notice by purpose, version, and locale, with its SHA-256 hash. The app shows the served text with nothing added or removed. The grant carries the version and the hash. The API refuses a pair that it did not publish.
08-R11 Clear yes. Only the "I agree" button grants consent. No box is pre-checked. "Not now" has the same size and weight as "I agree".
08-R12 Decline keeps the rest. If the user declines buying_agent, chat and plain store links still work. If the user declines ai_chat, the app sends nothing and shows how to agree later. The app shows a notice again only when the user taps a feature that needs it, never at app launch.
08-R13 (notice items, partial copy): each item of personal data and its purpose (the user-details store appears group by group: profile, contact details, and saved addresses with map pins); who gets the data, and where; how long we keep it; how to withdraw, and how to change or delete saved details; how to ask for access, correction, or erasure; the contact; how to complain to the Data Protection Board of India.
08-R14 Age. The agent notice says that the user must be 18 or older.
08-R15 Language. English at launch. Hindi by 2027-05-13 at the latest (Q9).
08-R16 Readable. The notice is one scroll view with the two buttons pinned at the bottom. Body text is 16 pt or larger, with WCAG AA contrast and Dynamic Type.

## 3.3 Consent records (server side, not built anywhere today)

08-R17 Table. RealDose keeps consent records in agent_consents, with the shape in section 4.4.
08-R18 One row per grant. A withdrawal sets withdrawn_at on every open row of that user and purpose.
08-R19 RLS. A signed-in user reads only their own rows. Only the API, with the service role, writes.
08-R20 Safe retry. The app makes the row id. A retry with the same id returns the first row and inserts nothing.

## 3.4 Withdrawal

08-R23 Entry points. Settings → Privacy shows both consents, each with a "Turn off" button. A withdrawal takes one confirm tap. It works offline: the phone acts at once and sends the request when it can.
08-R24 (effects, partial copy): It stops a running task through the Stop signal (node 10). It ends the Live Activity. It puts the plain store link in place of "Buy with agent". The server gates refuse agent frames within 60 seconds.
08-R25 Phone deletions (changed). At once, the phone deletes the task ledger, journals, step feed, cached step records, and queued uploads. By default, it also removes the store logins in the Kyaloon browser store, as sign-out does (#30). The user can untick that default.
08-R29 Turn on again. After a withdrawal, the next use shows the full notice again and makes a new row.

## 4.1 Buying agent notice, English, version 1.0

Version 1.0 never shipped, so this text replaces the v1 draft and keeps the number 1.0 (08-D30). Two values stay open until spike S4 picks the model provider: MODEL_PROVIDER and PROVIDER_RETENTION. The notice cannot ship with a placeholder (Q13). User copy says "map pin" for the delivery pin (08-D31).

Let Kyaloon shop for you
Kyaloon can open a store's website in this app, add the product you chose to your cart, and fill in checkout for you. You check the order and tap Pay yourself. Kyaloon never pays for you.
What the agent uses, and why
- Your saved details: your name, phone number, email, and delivery addresses with their map pins. The agent types them into the store's checkout form.
- The store pages that the agent works on. They can show your name, address, and phone number. Our AI reads them to find your product and to fill in checkout.
- Sometimes a picture of the page, with private fields hidden.
- The product, pack, price, and what is in your cart.
- Your map pin, to check which quick-delivery stores deliver to you.
- A record of each step, with the store pages. We use it to fix problems and to test and improve the agent.
- Your order details after you pay: the store, order number, items, total, and the text of the confirmation page. We use them to show your orders, to help you if something goes wrong, and to check store commissions.
What Kyaloon never gets
- Your store passwords and OTPs.
- Your card number, expiry date, CVV, UPI PIN, and UPI ID.
- Your PAN and Aadhaar numbers.
You type these yourself when the store asks for them. Our AI never sees them. Your store logins stay on your phone, and Kyaloon never saves a payment method.
Who gets this data
- Cloudflare runs our servers and the agent.
- MODEL_PROVIDER runs the AI model. It reads the store pages and your saved details.
- TypeSafe checks each step against what you asked for. It sees the step, the product, and short button labels. It also sees a detail that a step types, such as your address. It does not see the whole page.
- Supabase and Railway store and move our data.
- The store gets your checkout details and uses them under its own privacy policy.
- When we check stock, Blinkit and Zepto get your map pin, without your name, through a proxy company.
These companies can process data outside India, for example in Singapore or the US.
How long we keep it
- Your saved details: until you delete them.
- Step records: 90 days during the beta, then 1 year.
- A short log of each step, with no page text: 1 year, because the law asks for it.
- Order records: until you delete them or turn off the agent.
- MODEL_PROVIDER keeps page text for PROVIDER_RETENTION.
Your choices
- Change or delete your saved details at any time in Settings → Your details.
- Turn off the agent at any time in Settings → Privacy. It stops at once. We delete your agent data within 30 days, except what the law makes us keep.
- Ask for a copy of your data, or ask us to correct or delete it: support@kyaloon.com.
- If we do not solve a problem, you can complain to the Data Protection Board of India.
You must be 18 or older to use the agent.
Buttons: I agree · Not now. Links: Read our privacy policy · हिन्दी में पढ़ें (when the Hindi text exists).

## 4.3 Withdrawal sheet (agent)

Turn off the agent?
The agent stops now, even in the middle of a task.
We delete your agent data within 30 days: step records, page text, and your order records.
We keep your consent record and a short step log with no page text, because the law asks us to.
What the agent did before stays lawful. You can turn the agent on again later.
☑ Also delete my phone number, email, and saved addresses from Kyaloon (on by default). Untick this to keep them for the chat, for example for delivery checks.
☑ Also sign me out of stores in Kyaloon (on by default)
Buttons: Turn off the agent · Cancel

## 4.5 Types (partial copy, the names are binding per node 06)

```ts
export type ConsentPurpose = 'ai_chat' | 'buying_agent';
export type NoticeBlock =
  | { kind: 'title'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; heading: string; items: string[] }
  | { kind: 'note'; text: string };            // for example the 18+ line
export type ConsentNotice = {
  purpose: ConsentPurpose;
  version: string;                             // '1.0'
  locale: 'en' | 'hi';
  sha256: string;                              // hex SHA-256 of the canonical JSON of `blocks`
  processors: ProcessorId[];
  sub_purposes: SubPurpose[];
  blocks: NoticeBlock[];                       // the app shows them in order, unchanged
  links: { privacy_policy_url: string; contact_email: string };
};
export type ConsentState = 'none' | 'granted' | 'outdated' | 'withdrawn';
export type GrantRequest = { id: string; purpose: ConsentPurpose; version: string; locale: 'en' | 'hi'; sha256: string; app_version: string; platform: 'ios' };
```

## 5.2 First agent task (the flow the spec draws)

In chat, the user taps "Buy with agent" on a tool card (node 22). If buying_agent is not granted, the app shows the agent notice (GET /api/consents). The user taps I agree. The app posts the grant (POST /api/consents) and reconnects, so the Worker gets a fresh snapshot. If the store has no address, the agent asks for one. The task continues: get_buy_targets with the delivery pin, then the Start card, then the browser tools. Expected result: the first page read leaves the phone only after the grant.

## What exists today (explorer C, 2026-10-16)

No agent_consents table, no /api/consents route, no proxy gate, no Worker snapshot check, and no consent copy in any of the three repos. On the direct transport the RealDose proxy is not in the path at all.
