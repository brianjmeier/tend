export const testIds = (startsAt: number): (() => string) => {
  let next = startsAt
  return () => `${(++next).toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`
}

export const testRandom = (startsAt: number): ((size: number) => Uint8Array) => {
  let next = startsAt >>> 0
  return size => Uint8Array.from({ length: size }, () => {
    next = (Math.imul(next, 1_664_525) + 1_013_904_223) >>> 0
    return next >>> 24
  })
}
