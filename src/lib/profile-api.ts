import { apiBase } from './api-base'
import type { UserProfile } from './chat-types'

export async function putProfile(token: string, profile: UserProfile): Promise<void> {
  const res = await fetch(`${apiBase()}/user/profile`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(profile),
  })
  if (!res.ok) throw Object.assign(new Error(`putProfile failed: ${res.status}`), { status: res.status })
}
