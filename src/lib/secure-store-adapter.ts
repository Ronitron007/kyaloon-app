import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'

/** Keychain items are about 2 KB. Supabase sessions are larger, so values are split. */
const CHUNK = 1800

function partKey(key: string, index: number): string {
  return `${key}.${index}`
}

const nativeSecureStoreAvailable = typeof SecureStore.getItemAsync === 'function'

function webGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function webSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode and quota failures leave the session in memory for this tab.
  }
}

function webRemove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Already gone.
  }
}

async function nativeGet(key: string): Promise<string | null> {
  if (!nativeSecureStoreAvailable) return webGet(key)
  return SecureStore.getItemAsync(key)
}

async function nativeSet(key: string, value: string): Promise<void> {
  if (!nativeSecureStoreAvailable) {
    webSet(key, value)
    return
  }
  await SecureStore.setItemAsync(key, value)
}

async function nativeRemove(key: string): Promise<void> {
  if (!nativeSecureStoreAvailable) {
    webRemove(key)
    return
  }
  await SecureStore.deleteItemAsync(key)
}

const useWebStorage = Platform.OS === 'web' || !nativeSecureStoreAvailable

export const secureStoreAdapter = {
  async getItem(key: string): Promise<string | null> {
    if (useWebStorage) return webGet(key)
    const countRaw = await nativeGet(`${key}.n`)
    if (!countRaw) return nativeGet(key)
    const count = Number(countRaw)
    if (!Number.isFinite(count) || count <= 0) return null
    const parts: string[] = []
    for (let index = 0; index < count; index++) {
      const part = await nativeGet(partKey(key, index))
      if (part == null) return null
      parts.push(part)
    }
    return parts.join('')
  },

  async setItem(key: string, value: string): Promise<void> {
    if (useWebStorage) {
      webSet(key, value)
      return
    }
    const previousCountRaw = await nativeGet(`${key}.n`)
    const previousCount = Number(previousCountRaw)
    const previousChunks = Number.isFinite(previousCount) && previousCount > 0 ? previousCount : 0

    if (value.length <= CHUNK) {
      await nativeSet(key, value)
      if (previousChunks > 0) {
        await Promise.all(Array.from({ length: previousChunks }, (_, index) => nativeRemove(partKey(key, index))))
        await nativeRemove(`${key}.n`)
      }
      return
    }

    const count = Math.ceil(value.length / CHUNK)
    for (let index = 0; index < count; index++) {
      await nativeSet(partKey(key, index), value.slice(index * CHUNK, (index + 1) * CHUNK))
    }
    await nativeSet(`${key}.n`, String(count))
    if (previousChunks > count) {
      await Promise.all(
        Array.from({ length: previousChunks - count }, (_, index) => nativeRemove(partKey(key, count + index))),
      )
    }
    try {
      await nativeRemove(key)
    } catch {
      // The unchunked key is absent when the previous value was already split.
    }
  },

  async removeItem(key: string): Promise<void> {
    if (useWebStorage) {
      webRemove(key)
      return
    }
    const countRaw = await nativeGet(`${key}.n`)
    if (countRaw) {
      const count = Number(countRaw)
      if (Number.isFinite(count) && count > 0) {
        await Promise.all(
          Array.from({ length: count }, (_, index) => nativeRemove(partKey(key, index))),
        )
      }
      await nativeRemove(`${key}.n`)
    }
    try {
      await nativeRemove(key)
    } catch {
      // The unchunked key is absent when the value was stored in parts.
    }
  },
}

export async function readDeviceValue(key: string): Promise<string | null> {
  try {
    return await secureStoreAdapter.getItem(key)
  } catch {
    return null
  }
}

export async function writeDeviceValue(key: string, value: string): Promise<void> {
  try {
    await secureStoreAdapter.setItem(key, value)
  } catch {
    // Ignore quota and availability failures.
  }
}

export async function removeDeviceValue(key: string): Promise<void> {
  try {
    await secureStoreAdapter.removeItem(key)
  } catch {
    // Already gone.
  }
}
