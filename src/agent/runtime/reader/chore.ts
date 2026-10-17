import type { ChoreCall } from '../bridge'
import type { ChoreFacts } from '../chore-facts'
import { isModalOpen, readSignals } from './signals'
import { readStage, rememberPaymentHosts } from './stage'

export function readChore(call: ChoreCall): ChoreFacts {
  rememberPaymentHosts(call.payment_hosts)
  const signals = readSignals()
  const stage = readStage()
  return {
    login_wall: signals.login_wall === true,
    otp_prompt: signals.otp_prompt === true,
    challenge: signals.challenge === true,
    location_prompt: signals.location_prompt === true,
    login_stage: stage === 'login',
    payment_stage: stage === 'payment',
    modal_open: isModalOpen(),
  }
}
