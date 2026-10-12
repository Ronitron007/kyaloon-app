export type Language = 'ts' | 'swift'

export type Comment = {
  line: number
  text: string
  start: number
  end: number
  removeStart: number
  removeEnd: number
}
