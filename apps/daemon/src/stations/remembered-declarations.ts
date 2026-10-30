type Source = "session" | "props"
type Read = readonly [source: Source, key: string | symbol | null, value: string]
type Remembered = { readonly reads: readonly Read[]; readonly answer: unknown }

const isPlain = (value: unknown): boolean => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isPlain)
  if (typeof value !== "object") return false
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  return Object.values(value).every((field) => field === undefined || isPlain(field))
}

const valueOf = (value: unknown): string | undefined => {
  if (value === undefined) return "absent"
  return isPlain(value) ? JSON.stringify(value) : undefined
}

const keysOf = (target: object): string => JSON.stringify(Reflect.ownKeys(target).map(String))

const watched = <T extends object>(target: T, source: Source, reads: Map<string, Read>, unremembered: () => void): T => {
  const note = (id: string, key: string | symbol | null, value: string | undefined): void => {
    if (value === undefined) unremembered()
    else if (!reads.has(id)) reads.set(id, [source, key, value])
  }
  const noteField = (key: string | symbol): void =>
    note(`${source}:${String(key)}`, key, valueOf(Reflect.get(target, key)))
  return new Proxy(target, {
    get: (object, key) => { noteField(key); return Reflect.get(object, key) },
    has: (object, key) => { noteField(key); return Reflect.has(object, key) },
    getOwnPropertyDescriptor: (object, key) => { noteField(key); return Reflect.getOwnPropertyDescriptor(object, key) },
    ownKeys: (object) => {
      note(`${source}:keys`, null, keysOf(object))
      return Reflect.ownKeys(object)
    },
  })
}

const isThenable = (value: unknown): boolean =>
  value !== null && (typeof value === "object" || typeof value === "function") && typeof Reflect.get(value, "then") === "function"

const currentOf = (target: object, key: string | symbol | null): string | undefined =>
  key === null ? keysOf(target) : valueOf(Reflect.get(target, key))

export const rememberedDeclarations = () => {
  const held = new WeakMap<object, Map<string, Remembered>>()
  return {
    ask: async <Session extends object, Props extends object, Answer>(
      version: object,
      key: string,
      session: Session,
      props: () => Props,
      declare: (session: Session, props: Props) => Answer | Promise<Answer>,
    ): Promise<Answer> => {
      const answers = held.get(version) ?? new Map<string, Remembered>()
      held.set(version, answers)
      const standing = answers.get(key)
      let built: Props | undefined
      const propsNow = (): Props => built ??= props()
      if (standing !== undefined && standing.reads.every(([source, read, value]) =>
        currentOf(source === "session" ? session : propsNow(), read) === value)) {
        return standing.answer as Answer
      }
      answers.delete(key)
      const reads = new Map<string, Read>()
      let isRememberable = true
      const unremembered = (): void => { isRememberable = false }
      const answer = declare(watched(session, "session", reads, unremembered), watched(propsNow(), "props", reads, unremembered))
      if (isThenable(answer)) return await answer
      if (isRememberable) answers.set(key, { reads: [...reads.values()], answer })
      return answer as Answer
    },
  }
}
