export function cssColor(value: string | number | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}
