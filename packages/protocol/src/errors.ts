
export const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const throwFailures = (failures: readonly unknown[], fallbackMessage: string): never => {
  if (failures.length === 1) throw failures[0]
  const first = failures[0]
  throw new AggregateError(failures, first instanceof Error ? first.message : fallbackMessage)
}
