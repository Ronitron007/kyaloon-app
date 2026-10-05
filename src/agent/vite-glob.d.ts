// Vitest (Vite) loads every matching file as text with import.meta.glob and the ?raw query.
interface ImportMeta {
  glob<T>(pattern: string, options: { eager: true; import: 'default'; query: '?raw' }): Record<string, T>
}
