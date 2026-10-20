import type { ActionStatus, ApprovalKind, HandoffKind, TaskStatus } from '../../agent/agent-contracts'
import type { DockMark } from './agent-ui-dock'
import type { AskFamily, AskNotice, Choice, ComposerLock, HandBackView, ListingVerdict, PaymentFlag, StartFailure } from './agent-ui-model'

export interface CardCopy {
  readonly title: string
  readonly body: string
}

export const HANDOFF_COPY: { readonly [K in Exclude<HandoffKind, 'approval'>]: CardCopy } = {
  login: {
    title: 'Log in to the store',
    body: 'The store asks you to log in. Tap Take over and log in on the page. The agent cannot see what you type.',
  },
  otp: {
    title: 'Enter the code',
    body: 'The store sent you a one-time code. Tap Take over and type it on the page. The agent cannot see what you type.',
  },
  captcha: {
    title: 'Solve the check',
    body: 'The store shows a check for people. Tap Take over and solve it. The agent never solves one.',
  },
  location: {
    title: 'Set the delivery location',
    body: 'The store asks where to deliver. Tap Take over and pick your address or type your pincode.',
  },
  identity_check: {
    title: 'The store asks who acts',
    body: 'The page asks if a person or an agent acts. The agent was in control. Tap Take over to answer it yourself.',
  },
  cart_cta: {
    title: 'Tap the cart button',
    body: 'The cart button says that it places the order, but it opens checkout. Tap Take over and tap it yourself.',
  },
  stuck: {
    title: 'Tap one control',
    body: 'A control on the page does not respond to the agent. Tap Take over and tap it yourself.',
  },
  address: {
    title: 'Use this address?',
    body: 'The agent wants to choose or type a delivery address. Check the address on the page.',
  },
  outside_host: {
    title: 'Open another website?',
    body: 'The page leads to {host}. Allow the agent to work on {host} for this task?',
  },
}

export const APPROVAL_COPY: { readonly [K in ApprovalKind]: CardCopy } = {
  unit_price_over_cap: { title: 'The price is above your limit', body: 'The unit price is above ₹{max_unit_price_inr}.' },
  total_over_cap: { title: 'The total is above your limit', body: 'The total is above ₹{max_total_inr}.' },
  unexpected_cart_line: { title: 'The cart has an extra item', body: 'The cart has an item that you did not ask for.' },
  substitute: { title: 'The store offers a substitute', body: 'The store offers another item, pack or seller.' },
  coupon_side_effect: { title: 'The coupon changes your order', body: 'The coupon adds items or starts a subscription.' },
  commit_method_selected: {
    title: 'A payment method is already selected',
    body: 'Checkout has COD, a wallet, a saved card or UPI Reserve Pay selected. The agent does not tap Continue. Tap Take over to change the method or to tap Continue yourself. Then tap Resume.',
  },
}

export const VERDICT_COPY: { readonly [V in Exclude<ListingVerdict, 'exact'>]: CardCopy } = {
  different_pack: { title: 'The pack is different', body: 'The listing shows another pack size.' },
  different_product: { title: 'This can be another product', body: 'The listing does not match the product that you chose.' },
  unsure: { title: 'The agent is not sure', body: 'The agent cannot confirm that this listing is your product.' },
}

export const CHOICE_LABEL: { readonly [C in Choice]: string } = {
  accept: 'Use this listing',
  reject: 'Find another listing',
  end: 'End task',
  take_over: 'Take over',
  resume: 'Resume',
  cannot: 'I cannot do this',
  approve: 'Approve',
  decline: 'Decline',
  pay: 'I will pay',
  give_back: 'Give control back',
  do_not_buy: 'Do not buy',
  paid: 'I paid',
  not_paid: 'I did not pay',
}

const IN_CONTROL = 'You are in control.'
const PAY_ON_PAGE = 'Pay on the page.'
const STOPPED = 'The agent stopped.'
const KEPT = 'You keep control.'
const NEEDS_YOU = 'The agent needs you.'
const BACK_TO_CHAT = 'Back to chat'

export const BANNER_COPY = {
  resolve: `${IN_CONTROL} The agent cannot see the page. Tap Resume when you finish.`,
  commit: `${IN_CONTROL} Change the payment method or tap Continue on the page. Then tap Resume.`,
  payment: `${IN_CONTROL} ${PAY_ON_PAGE}`,
  free: `${IN_CONTROL} The agent waits.`,
  stopped: `${STOPPED} The page stays open. Tap Close when you finish.`,
  handingBack: 'The page goes back to the agent.',
} as const satisfies Record<string, string>

type HandBackCopy = {
  readonly [K in HandBackView['kind']]: { readonly line: K extends 'countdown' ? (seconds: number) => string : string | null; readonly keep: boolean }
}

export const HAND_BACK_COPY: HandBackCopy = {
  watching: { line: null, keep: true },
  countdown: { line: (seconds) => `The agent continues in ${seconds} s.`, keep: true },
  kept: { line: `${KEPT} Tap Resume when you are done.`, keep: false },
  returning: { line: null, keep: false },
  spent: { line: null, keep: false },
}

export const KEEP_CONTROL = 'Keep control'

export const RESUME_AGENT = 'Resume agent'
export const CLOSE_PAGE = 'Close'
export const UPI_FALLBACK = 'If no UPI app opens, choose the QR code or UPI ID option on the page.'
export const TAP_PAY = 'Tap Pay on the page. Kyaloon never pays for you.'

const RECOVERED_ELSEWHERE = 'The app restarted while this was open. Check the page, then answer again.'

export const RECOVERED_COPY: { readonly [F in AskFamily]: string } = {
  listing: RECOVERED_ELSEWHERE,
  resolve: RECOVERED_ELSEWHERE,
  commit: RECOVERED_ELSEWHERE,
  approve: RECOVERED_ELSEWHERE,
  payment: 'The app restarted during payment. Did you pay?',
}

export const NOTICE_COPY: { readonly [N in AskNotice]: string } = {
  browser_not_ready: 'The browser is not ready. Try again.',
}

export const PAYMENT_FLAG_COPY: { readonly [F in PaymentFlag]: string } = {
  total_over_limit: 'The total is above your limit of ₹{max_total_inr}.',
  unit_over_cap: 'A unit price is above ₹{max_unit_price_inr}.',
  extra_lines: 'The cart has an item that you did not ask for.',
  quantity_differs: 'The quantity is not {quantity}.',
  total_differs_from_lines: 'The total does not match the lines, fees and discount. Check the total on the page.',
}

export type ReviewKey = 'caption' | 'fees' | 'discount' | 'coupon' | 'total' | 'address' | 'slot'

export const REVIEW_COPY: Readonly<Record<ReviewKey, string>> = {
  caption: 'The agent read these values from the page.',
  fees: 'Fees',
  discount: 'Discount',
  coupon: 'Coupon',
  total: 'Total',
  address: 'Address',
  slot: 'Delivery slot',
}

export type SheetKey = 'agentSays' | 'youChose' | 'onPage' | 'website' | 'unitLimit' | 'totalLimit' | 'elsewhere' | 'openChat'

export const SHEET_COPY: Readonly<Record<SheetKey, string>> = {
  agentSays: 'The agent says:',
  youChose: 'You chose',
  onPage: 'On the page (the agent read this)',
  website: 'Website: {host}',
  unitLimit: 'Unit price limit: ₹{max_unit_price_inr}',
  totalLimit: 'Total limit: ₹{max_total_inr}',
  elsewhere: 'Another chat needs you.',
  openChat: 'Open chat',
}

export type StartCardKey =
  | 'title'
  | 'product'
  | 'pack'
  | 'store'
  | 'price'
  | 'quantity'
  | 'unitLimit'
  | 'totalLimit'
  | 'estimate'
  | 'deadline'
  | 'start'
  | 'cancel'
  | 'starting'
  | 'cancelling'
  | 'consent'
  | 'waiting'
  | 'started'
  | 'cancelLate'
  | 'cancelled'
  | 'gone'
  | 'noAgent'
  | 'halted'

export const START_CARD_COPY: Readonly<Record<StartCardKey, string>> = {
  title: 'Buy with the agent',
  product: 'Product',
  pack: 'Pack',
  store: 'Store',
  price: 'Price',
  quantity: 'Quantity',
  unitLimit: 'Unit price limit',
  totalLimit: 'Total limit',
  estimate: '(estimate)',
  deadline: 'This request closes at {time}.',
  start: 'Start',
  cancel: 'Cancel',
  starting: 'Starting',
  cancelling: 'Cancelling',
  consent: 'Read the notice to continue.',
  waiting: 'The app waits for the order details.',
  started: 'The agent works in the store.',
  cancelLate: 'The cancel came too late. The agent works in the store.',
  cancelled: 'You cancelled this order.',
  gone: 'This order request is closed.',
  noAgent: 'The buying agent is not available on this connection.',
  halted: 'The agent stopped. Restart the app to continue.',
}

export const STATUS_COPY: { readonly [S in TaskStatus]: string } = {
  created: 'The order waits for you to start it.',
  running: 'The agent works in the store.',
  needs_user: 'The agent needs you.',
  at_payment: 'Ready to pay.',
  user_paying: 'You pay on the page.',
  awaiting_confirmation: 'Check your order in the store app. Kyaloon does not track orders yet.',
  ordered: 'Order placed.',
  abandoned: 'The purchase ended.',
  aborted: 'The purchase stopped.',
  expired: 'The purchase timed out.',
  failed: 'The agent could not finish this purchase.',
}

export const ACTION_STATUS_COPY: { readonly [S in ActionStatus]: string } = {
  ok: 'Done',
  no_effect: 'The page did not change.',
  refused_user_control: 'Waited while you were in control.',
  not_run: 'Not done.',
  commit_blocked: 'Stopped before a checkout button.',
  scope_blocked: 'Stopped at a page outside the store.',
  timeout: 'Timed out.',
  outcome_unknown: 'Not sure if this happened.',
  aborted: 'Stopped.',
}

export type RunKey = 'working' | 'takeOver' | 'back' | 'halted' | 'noTask'

export const RUN_COPY: Readonly<Record<RunKey, string>> = {
  working: 'Working in the store',
  takeOver: 'Take over',
  back: BACK_TO_CHAT,
  halted: 'The agent stopped. Restart the app to continue.',
  noTask: 'No task in this chat.',
}

export const DOCK_COPY = {
  circle: 'Agent controls',
  you: IN_CONTROL,
  stopped: STOPPED,
  kept: KEPT,
  pay: PAY_ON_PAGE,
  steps: 'Last steps',
} as const satisfies Record<string, string>

export const DOCK_MARK_COPY: { readonly [M in DockMark]: { readonly glyph: string; readonly value: string } } = {
  agent: { glyph: 'Agent', value: 'The agent works.' },
  you: { glyph: 'You', value: IN_CONTROL },
  needs_you: { glyph: '?', value: NEEDS_YOU },
}

export const RETURN_COPY = {
  open: 'Show the page',
  elsewhere: 'The task is in another chat.',
} as const satisfies Record<string, string>

export const PAGE_SWITCH_COPY = {
  back: BACK_TO_CHAT,
  held: 'You hold the page.',
  needs_you: NEEDS_YOU,
  answer: 'Answer',
  see_page: 'See the page',
  show_question: 'Show the question',
} as const satisfies Record<string, string>

export const COMPOSER_LOCK_COPY: { readonly [L in ComposerLock]: string } = {
  start_open: 'Start or cancel the order above.',
  shopping: 'The agent works in the store. Wait until it stops.',
}

export type ConsentKey = 'agree' | 'notNow' | 'privacy'

export const CONSENT_COPY: Readonly<Record<ConsentKey, string>> = {
  agree: 'I agree',
  notNow: 'Not now',
  privacy: 'Read our privacy policy',
}

const UNAVAILABLE_COPY: { readonly [R in Extract<StartFailure, { readonly kind: 'unavailable' }>['reason']]: string } = {
  not_ready: 'The phone is not connected. Try again.',
  no_open_start: 'This order request is closed.',
  stopped: 'The agent stopped. Restart the app to continue.',
}

export function startFailureCopy(failure: StartFailure): string {
  switch (failure.kind) {
    case 'refused':
      return 'The store could not start this purchase. Try again.'
    case 'unavailable':
      return UNAVAILABLE_COPY[failure.reason]
    case 'cancel_failed':
      return 'The cancel did not go through. Try again.'
    case 'consent_unavailable':
      return 'The agent is not ready yet.'
    case 'consent_save_failed':
      return 'The app could not save your agreement. Try again.'
  }
}

export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (field: string, name: string) => (Object.hasOwn(values, name) ? (values[name] ?? field) : field))
}
