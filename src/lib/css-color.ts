/** Uniwind returns a CSS variable as a string or a number. A React Native color must be a string. */
export function cssColor(value: string | number | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}
