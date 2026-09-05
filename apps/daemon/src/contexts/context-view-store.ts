/** Built context views are owned by hosting and read by its transports.
 * A fingerprint addresses immutable source for the lifetime of its lease. */
export type ViewStore = {
  get(contextId: string, fingerprint: string): string | undefined
}
