import type { UniversalId } from './contract/projected-page-schema'

export const UNIVERSAL_QUESTION: Record<UniversalId, string> = {
  dosage: 'Is there enough of it?',
  form: 'Is it the right form?',
  formulation_cofactors: 'Does the format carry the dose?',
  additive_profile: 'What else is in it?',
  safety_interactions: 'Can it hurt you?',
  communication: 'Is the label honest with you?',
}

export const UNIVERSAL_NAME: Record<UniversalId, string> = {
  dosage: 'Dose',
  form: 'Form',
  formulation_cofactors: 'Formulation',
  additive_profile: 'Additives',
  safety_interactions: 'Safety',
  communication: 'Label honesty',
}
