export const errorCodeOf = (error: unknown): unknown =>
  error instanceof Error ? (error as { code?: unknown }).code : undefined

export const carriesCode = (error: unknown, code: string): boolean => errorCodeOf(error) === code
