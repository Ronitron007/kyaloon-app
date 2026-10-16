import type { ApprovalKind, ConfirmListingInput, HandoffKind, RequestHandoffInput, StopAtPaymentInput } from '../../agent-contracts'

export const HANDOFF_SEEDS: { readonly [K in HandoffKind]: RequestHandoffInput } = {
  login: { status_line: 'Sign in to the store', kind: 'login', reason: 'The store asks for a sign-in before checkout.' },
  otp: { status_line: 'Enter the OTP', kind: 'otp', reason: 'The store sent a one-time code to your phone.' },
  captcha: { status_line: 'Solve the check', kind: 'captcha', reason: 'The store shows a human check.' },
  location: { status_line: 'Set your location', kind: 'location', reason: 'The store asks for a delivery location.' },
  address: { status_line: 'Choose an address', kind: 'address', reason: 'The store asks which saved address to use.' },
  approval: { status_line: 'Approve the price', kind: 'approval', reason: 'The unit price is above your cap.', approval: 'unit_price_over_cap' },
  identity_check: { status_line: 'Confirm your identity', kind: 'identity_check', reason: 'The store asks you to confirm who you are.' },
  outside_host: { status_line: 'Open another site', kind: 'outside_host', reason: 'Checkout moves to a payment site.', host: 'secure.payu.in' },
  cart_cta: { status_line: 'Tap the cart button', kind: 'cart_cta', reason: 'The cart button needs your tap.', target_ref: 7 },
  stuck: { status_line: 'The page is stuck', kind: 'stuck', reason: 'The page does not respond to the agent.', target_ref: 9 },
}

export const APPROVAL_SEEDS: { readonly [A in ApprovalKind]: RequestHandoffInput } = {
  unit_price_over_cap: { status_line: 'Approve the price', kind: 'approval', reason: 'The unit price is above your cap.', approval: 'unit_price_over_cap' },
  total_over_cap: { status_line: 'Approve the total', kind: 'approval', reason: 'The total is above your cap.', approval: 'total_over_cap' },
  unexpected_cart_line: { status_line: 'Check the cart', kind: 'approval', reason: 'The cart has a line that you did not ask for.', approval: 'unexpected_cart_line' },
  substitute: { status_line: 'Approve a substitute', kind: 'approval', reason: 'The store offers a substitute product.', approval: 'substitute' },
  coupon_side_effect: { status_line: 'Approve the coupon', kind: 'approval', reason: 'The coupon changes the cart.', approval: 'coupon_side_effect' },
  commit_method_selected: {
    status_line: 'Check the payment method',
    kind: 'approval',
    reason: 'The store selected a payment method that can place the order.',
    approval: 'commit_method_selected',
    target_ref: 11,
  },
}

export const LISTING_SEEDS: { readonly [V in ConfirmListingInput['verdict']]: ConfirmListingInput } = {
  exact: { status_line: 'Check the listing', verdict: 'exact', evidence: 'The title, pack and seller match the task.' },
  different_pack: {
    status_line: 'Check the pack',
    verdict: 'different_pack',
    evidence: 'The listing shows a 2 kg pack, not 1 kg.',
    observed: { title: 'Whey Protein 2 kg', pack: '2 kg' },
  },
  different_product: {
    status_line: 'Check the product',
    verdict: 'different_product',
    evidence: 'The listing shows a different product.',
    observed: { title: 'Mass Gainer 1 kg', pack: '1 kg' },
  },
  unsure: {
    status_line: 'Check the listing',
    verdict: 'unsure',
    evidence: 'The page does not show the pack size.',
    observed: { title: 'Whey Protein' },
  },
}

export const PAYMENT_SEEDS: { readonly plain: StopAtPaymentInput; readonly flagged: StopAtPaymentInput } = {
  plain: {
    summary_line: 'Ready to pay',
    lines: [{ title: 'Whey Protein 1 kg', pack: '1 kg', quantity: 1, unit_price_inr: 2499, line_total_inr: 2499 }],
    total_inr: 2499,
    address_label: 'Home',
    delivery_slot: 'Today, 10 minutes',
  },
  flagged: {
    summary_line: 'Ready to pay',
    lines: [{ title: 'Whey Protein 1 kg', pack: '1 kg', quantity: 2, unit_price_inr: 1700, line_total_inr: 3400 }],
    fees_inr: 40,
    total_inr: 3500,
    address_label: 'Home',
    delivery_slot: 'Today, 10 minutes',
  },
}

function sized(seed: string, length: number): string {
  return `${`${seed} `.repeat(Math.ceil(length / (seed.length + 1))).slice(0, length - 1)}.`
}

const TALL_LINES = 10

export const TALL_SEEDS: { readonly listing: ConfirmListingInput; readonly payment: StopAtPaymentInput } = {
  listing: {
    status_line: sized('Check the listing', 60),
    verdict: 'different_product',
    evidence: sized('The title names another flavour, the pack shows 2 kg, and the seller is not the brand store', 300),
    observed: {
      title: sized('MuscleBlaze Biozyme Performance Whey Protein Isolate Rich Chocolate', 200),
      pack: sized('2 kg tub with scoop', 60),
      strength: sized('25 g protein in each 33 g serving', 60),
      seller: sized('Cloudtail Retail Marketplace Seller, Karnal Fulfilment Centre', 80),
    },
  },
  payment: {
    summary_line: sized('Ready to pay for ten cart lines', 60),
    lines: Array.from({ length: TALL_LINES }, (_, index) => ({
      title: sized(`Line ${index + 1}: Whey Protein Isolate 1 kg Unflavoured with Digestive Enzymes`, 120),
      pack: sized('1 kg jar, 33 servings', 60),
      seller: sized('Kyaloon Lab Seller Private Limited, Karnal warehouse', 80),
      quantity: 2,
      unit_price_inr: 2999.5,
      line_total_inr: 5999,
    })),
    fees_inr: 49,
    discount_inr: 150,
    total_inr: 60000,
    address_label: sized('Home, Sector 12', 40),
    delivery_slot: sized('Tomorrow, 7 am to 9 am, leave at the door', 60),
    coupon: sized('SAVE150', 40),
  },
}
