import { loadDurableFile, saveDurableFile } from "./lib/durable-file"

export type StoredFile<T> = { name: string; decode(value: unknown): T; encode(value: T): unknown; empty: T }

export type Stored<T> = {
  read(): Promise<T>
  update<V>(change: (standing: T) => { next: T; value: V }): Promise<V>
  record<V>(change: (standing: T) => { next: T; value: V }): Promise<V>
}

type Turn = <R>(run: () => Promise<R>) => Promise<R>

export const storedAt = <T>(path: string, file: StoredFile<T>, turns: { inTurn: Turn; always: Turn }): Stored<T> => {
  let held: T | null = null
  const read = async (): Promise<T> => {
    if (held !== null) return held
    const loaded = await loadDurableFile(path, { decode: file.decode, missing: () => file.empty })
    if (!loaded.ok) throw new Error(`${file.name} could not be read: ${loaded.error}`)
    held = loaded.value
    return held
  }
  const changing = (turn: Turn) => <V>(change: (standing: T) => { next: T; value: V }): Promise<V> => turn(async () => {
    const changed = change(await read())
    await saveDurableFile(path, file.encode(changed.next))
    held = changed.next
    return changed.value
  })
  return { read, update: changing(turns.inTurn), record: changing(turns.always) }
}
