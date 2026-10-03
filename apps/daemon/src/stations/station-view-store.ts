export type ViewStore = {
  get(stationId: string, fingerprint: string): string | undefined
}
