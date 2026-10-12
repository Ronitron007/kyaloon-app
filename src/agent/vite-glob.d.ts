interface ImportMeta {
  glob<T>(pattern: string, options: { eager: true; import: 'default'; query: '?raw' }): Record<string, T>
}
