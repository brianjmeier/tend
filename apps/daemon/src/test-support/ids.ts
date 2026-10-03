export const testIds = (startsAt: number): (() => string) => {
  let next = startsAt
  return () => `${(++next).toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`
}
