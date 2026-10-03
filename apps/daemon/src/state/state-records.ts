export const emptyRecord = <Value>(): Record<string, Value> =>
  Object.create(null) as Record<string, Value>
