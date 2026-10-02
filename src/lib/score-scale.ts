/** A v3 rubric score is out of 10. Every other rubric is out of 5. */
export function scaleFor(rubricVersion: string | null | undefined): 5 | 10 {
  return rubricVersion === 'v3' ? 10 : 5
}

export function scoreOutOf(score: number, rubricVersion: string | null | undefined): string {
  return `${score.toFixed(1)} out of ${scaleFor(rubricVersion)}`
}

export type ScoreTone = 'green' | 'gold' | 'orange' | 'red'

/**
 * Color band from the score as a fraction of its scale. Same bands as RealDose.
 * The theme classes score-<tone> and score-<tone>-ink hold the colors (spec 04c R8).
 */
export function scoreTone(score: number, rubricVersion: string | null | undefined): ScoreTone {
  const fraction = score / scaleFor(rubricVersion)
  if (fraction >= 0.7) return 'green'
  if (fraction >= 0.6) return 'gold'
  if (fraction >= 0.5) return 'orange'
  return 'red'
}
