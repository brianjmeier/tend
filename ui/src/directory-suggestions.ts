import { invoke } from "@tauri-apps/api/core"

export interface DirectorySuggestionsPort {
  readonly suggest: (prefix: string) => Promise<readonly string[]>
}

export const createTauriDirectorySuggestionsPort =
  (): DirectorySuggestionsPort => ({
    suggest: (prefix) =>
      invoke<string[]>("native_directory_suggestions", { prefix }),
  })
