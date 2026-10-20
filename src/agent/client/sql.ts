export type SqlValue = string | number | null

export interface SqlPort {
  run(sql: string, params?: readonly SqlValue[]): Promise<{ readonly changes: number }>
  all(sql: string, params?: readonly SqlValue[]): Promise<ReadonlyArray<Readonly<Record<string, unknown>>>>
}
