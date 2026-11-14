export const heapBytesOf = (read: () => number): (() => number | null) => () => {
  try { return read() }
  catch { return null }
}
