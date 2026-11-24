import type { SourceBinding, SourceCatalogue } from "./garden-template"

export const own = (name: string): SourceBinding => ({ name, params: {} })

export const CORE_SOURCES: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: [] },
  "garden.tendies": { shape: "tendies", params: [] },
  "garden.asks": { shape: "asks", params: [] },
  "garden.running": { shape: "running", params: [] },
  "garden.drawing": { shape: "drawing", params: ["drawing"] },
  "garden.conversation": { shape: "conversation", params: [] },
  "garden.canvas": { shape: "canvas", params: [] },
}

export const coreSourceOf = (name: string): SourceCatalogue[string] | null => (Object.hasOwn(CORE_SOURCES, name) ? CORE_SOURCES[name]! : null)
