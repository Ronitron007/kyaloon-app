export function scaleFor(rubricVersion: string | null | undefined): 5 | 10 {
  return rubricVersion === 'v3' ? 10 : 5
}

function shownScore(score: number): string {
  return score.toFixed(1)
}

export function scoreOutOf(score: number, rubricVersion: string | null | undefined): string {
  return `${shownScore(score)} out of ${scaleFor(rubricVersion)}`
}

export type ScoreTone = 'green' | 'gold' | 'orange' | 'red'

export function scoreTone(score: number, rubricVersion: string | null | undefined): ScoreTone {
  const fraction = Number(shownScore(score)) / scaleFor(rubricVersion)
  if (fraction >= 0.7) return 'green'
  if (fraction >= 0.6) return 'gold'
  if (fraction >= 0.5) return 'orange'
  return 'red'
}

export const SCORE_INK: Readonly<Record<ScoreTone, string>> = {
  green: 'text-score-green-ink',
  gold: 'text-score-gold-ink',
  orange: 'text-score-orange-ink',
  red: 'text-score-red-ink',
}
