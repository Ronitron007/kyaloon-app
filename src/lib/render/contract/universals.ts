export const UNIVERSALS = [
  'dosage', 'form', 'formulation_cofactors', 'additive_profile',
  'safety_interactions', 'communication',
] as const
export type UniversalId = (typeof UNIVERSALS)[number]
