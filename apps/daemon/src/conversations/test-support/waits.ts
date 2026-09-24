/** The waits the conversation tests share, written once. */

/** Polls `read` until it answers a value: for state a real child process
 *  reaches on its own time, where no event says so. The deadline only turns
 *  a hang into a named failure. */
export const until = async <Value>(
  read: () => Value | undefined,
  what: string,
  timeoutMs = 8_000,
): Promise<Value> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

/** Everything a subscription hands over, kept in order, and the first item
 *  a predicate accepts — already seen, or the next to arrive. */
export const collector = <Item>(subscribe: (listener: (item: Item) => void) => unknown, what = "item") => {
  const seen: Item[] = []
  const waiters: { predicate: (item: Item) => boolean; resolve: (item: Item) => void }[] = []
  subscribe(item => {
    seen.push(item)
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index]!.predicate(item)) waiters.splice(index, 1)[0]!.resolve(item)
    }
  })
  return {
    seen,
    next: (predicate: (item: Item) => boolean): Promise<Item> => {
      const already = seen.find(predicate)
      if (already !== undefined) return Promise.resolve(already)
      return new Promise<Item>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`the awaited ${what} never arrived`)), 5_000)
        waiters.push({ predicate, resolve: item => { clearTimeout(timer); resolve(item) } })
      })
    },
  }
}
