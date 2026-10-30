type Source = "session" | "props"
type Read = readonly [source: Source, key: string | symbol, value: string]
type Remembered = { readonly reads: readonly Read[]; readonly answer: unknown }

const valueOf = (value: unknown): string => JSON.stringify(value) ?? "undefined"

const watched = <T extends object>(target: T, source: Source, reads: Map<string, Read>): T => {
  const note = (key: string | symbol): void => {
    const id = `${source}:${String(key)}`
    if (!reads.has(id)) reads.set(id, [source, key, valueOf(Reflect.get(target, key))])
  }
  return new Proxy(target, {
    get: (object, key) => { note(key); return Reflect.get(object, key) },
    has: (object, key) => { note(key); return Reflect.has(object, key) },
    getOwnPropertyDescriptor: (object, key) => { note(key); return Reflect.getOwnPropertyDescriptor(object, key) },
    ownKeys: (object) => {
      const keys = Reflect.ownKeys(object)
      for (const key of keys) note(key)
      return keys
    },
  })
}

const isThenable = (value: unknown): boolean =>
  value !== null && (typeof value === "object" || typeof value === "function") && typeof Reflect.get(value, "then") === "function"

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
        valueOf(Reflect.get(source === "session" ? session : propsNow(), read)) === value)) {
        return standing.answer as Answer
      }
      answers.delete(key)
      const reads = new Map<string, Read>()
      const answer = declare(watched(session, "session", reads), watched(propsNow(), "props", reads))
      if (isThenable(answer)) return await answer
      answers.set(key, { reads: [...reads.values()], answer })
      return answer as Answer
    },
  }
}
