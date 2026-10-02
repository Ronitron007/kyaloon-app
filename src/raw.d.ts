// Vitest (Vite) loads a file as text when the import path ends in ?raw.
declare module '*?raw' {
  const content: string
  export default content
}
