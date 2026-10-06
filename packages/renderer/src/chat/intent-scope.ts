const scopes = new WeakMap<object, number>()
let nextScope = 0

export const intentScopeKey = (scope: object): number => {
  const held = scopes.get(scope)
  if (held !== undefined) return held
  const key = ++nextScope
  scopes.set(scope, key)
  return key
}
