import lock from '../contracts/contracts.lock.json'
import { parseContract, type ContractId } from '../agent-contracts'

function readLock(): ContractId {
  const parsed = parseContract('ContractId', { name: lock.name, major: lock.major, hash: lock.hash })
  if (!parsed.ok) throw new Error('contracts.lock.json does not name a valid agent contract')
  return parsed.value
}

export const AGENT_CONTRACT: ContractId = Object.freeze(readLock())
