/** A v3 rubric score is out of 10. Every other rubric is out of 5. */
export function scaleFor(rubricVersion: string | null | undefined): 5 | 10 {
  return rubricVersion === 'v3' ? 10 : 5
}

export function scoreOutOf(score: number, rubricVersion: string | null | undefined): string {
  return `${score.toFixed(1)} out of ${scaleFor(rubricVersion)}`
}

/** Badge color from the score as a fraction of its scale. */
export function scoreColor(score: number, rubricVersion: string | null | undefined): string {
  const fraction = score / scaleFor(rubricVersion)
  if (fraction >= 0.7) return '#769B37'
  if (fraction >= 0.6) return '#d4a843'
  if (fraction >= 0.5) return '#EA7A0D'
  return '#B42625'
}
