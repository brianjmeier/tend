export const FILE_READ_CONCURRENCY = 32

export const mapConcurrent = async <Item, Result>(
  items: readonly Item[],
  concurrency: number,
  visit: (item: Item) => Promise<Result>,
): Promise<Result[]> => {
  let cursor = 0
  let failed = false
  const results = new Array<Result>(items.length)
  const worker = async (): Promise<void> => {
    while (!failed && cursor < items.length) {
      const index = cursor
      cursor += 1
      try { results[index] = await visit(items[index]!) } catch (error) {
        failed = true
        throw error
      }
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, items.length) },
      () => worker(),
    ),
  )
  return results
}
