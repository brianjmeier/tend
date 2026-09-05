export interface DirectorySuggestionsPort {
  readonly suggest: (prefix: string) => Promise<readonly string[]>
}
