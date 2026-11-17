export type ProcessMemory = {
  readonly memoryUsage: () => { readonly heapUsed: number }
}

export const heapBytesOf = (memory: ProcessMemory): (() => number | null) => () => {
  try { return memory.memoryUsage().heapUsed }
  catch { return null }
}
