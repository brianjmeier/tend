/** Every gog command for one Day connection selects the same client and home.
 * The managed runner may not inherit a changed daemon environment at spawn. */
export type GogIdentity = { client?: string; home?: string }

export const gogClientArgs = (identity: GogIdentity): string[] => {
  const client = identity.client?.trim()
  return client ? ["--client", client] : []
}

export const gogHomeOverride = (identity: GogIdentity): { env?: { GOG_HOME: string } } => {
  const home = identity.home?.trim()
  return home ? { env: { GOG_HOME: home } } : {}
}
