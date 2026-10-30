type LoadGenerations = {
  begin(chatId: string): number
  isCurrent(chatId: string, gen: number): boolean
  end(chatId: string, gen: number): void
}

export function createLoadGenerations(): LoadGenerations {
  const issued = new Map<string, number>()
  const current = new Map<string, number | null>()
  return {
    begin(chatId) {
      const gen = (issued.get(chatId) ?? 0) + 1
      issued.set(chatId, gen)
      current.set(chatId, gen)
      return gen
    },
    isCurrent(chatId, gen) {
      return current.get(chatId) === gen
    },
    end(chatId, gen) {
      if (current.get(chatId) !== gen) return
      current.set(chatId, null)
    },
  }
}

export function applyIfCurrent(gens: LoadGenerations, chatId: string, gen: number, apply: () => void): void {
  if (gens.isCurrent(chatId, gen)) apply()
}
