export const glassBlur = {
  regular: { light: { tint: 'systemUltraThinMaterialLight', intensity: 60 }, dark: { tint: 'systemUltraThinMaterialDark', intensity: 70 } },
  strong: { light: { tint: 'systemThinMaterialLight', intensity: 80 }, dark: { tint: 'systemThinMaterialDark', intensity: 85 } },
} as const

export const GLASS_LAYER_BUDGET = 4
