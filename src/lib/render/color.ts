const HEX = /^#([0-9a-f]{6})$/i

function channels(hex: string): [number, number, number] {
  const match = HEX.exec(hex)
  if (!match) throw new Error(`not a six-digit hex color: ${hex}`)
  const value = parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

const toHex = (n: number): string => Math.round(n).toString(16).padStart(2, '0')

export function mixColor(a: string, b: string, weightA: number): string {
  const [ar, ag, ab] = channels(a)
  const [br, bg, bb] = channels(b)
  const mix = (x: number, y: number): string => toHex(x * weightA + y * (1 - weightA))
  return `#${mix(ar, br)}${mix(ag, bg)}${mix(ab, bb)}`
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
