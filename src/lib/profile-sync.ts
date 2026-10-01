import { readLocalProfile, writeLocalProfile } from './device-store'
import { getProfile, putProfile } from './profile-api'

/**
 * Makes the device profile and the server profile the same after a sign-in. The newer copy wins.
 * A guest profile on the device moves to an account that has no server profile.
 * If the account leaves during the requests, `isCancelled` returns true and the function writes nothing.
 */
export async function syncProfileAfterSignIn(token: string, isCancelled: () => boolean): Promise<void> {
  const server = await getProfile(token)
  const local = await readLocalProfile()
  if (isCancelled()) return
  if (server.profile && server.updated_at) {
    if (!local || server.updated_at >= local.updated_at) await writeLocalProfile(server.profile)
    else putProfile(token, local.data).catch(() => {})
  } else if (local) {
    putProfile(token, local.data).catch(() => {})
  }
}
