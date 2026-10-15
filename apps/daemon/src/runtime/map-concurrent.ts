export const FILE_READ_CONCURRENCY = 32

export const mapConcurrent = async <Item, Result>(
  items: readonly Item[],
  concurrency: number,
  visit: (item: Item) => Promise<Result>,
): Promise<Result[]> => {
  let cursor = 0
  const results = new Array<Result>(items.length)
  const worker = async (): Promise<void> => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      results[index] = await visit(items[index]!)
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
