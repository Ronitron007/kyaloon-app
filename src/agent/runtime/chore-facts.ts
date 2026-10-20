export const CHORE_FACTS = ['login_wall', 'otp_prompt', 'challenge', 'location_prompt', 'login_stage', 'payment_stage', 'modal_open'] as const

export type ChoreFact = (typeof CHORE_FACTS)[number]

export type ChoreFacts = { readonly [F in ChoreFact]: boolean }
