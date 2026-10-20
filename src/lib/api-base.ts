export function apiBase(): string {
  const value = process.env.EXPO_PUBLIC_API_URL
  if (value && value.length > 0) return value
  return 'http://localhost:3001/api'
}
