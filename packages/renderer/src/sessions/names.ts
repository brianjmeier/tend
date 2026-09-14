/**
 * The short spellings the drawings print (h3 crumb line, the composer's
 * model chip, h6 archive titles): a machine by its host name, a model by
 * its name alone. Pure; the wire's strings go in.
 */

/** `brian_theoai@dev-brian` → `dev-brian`: the pin's spelling (ledger 46). */
export const shortMachine = (machine: string): string => {
  const at = machine.lastIndexOf("@")
  return at === -1 ? machine : machine.slice(at + 1)
}

/** `moonshot/Kimi K3` → `Kimi K3`; `Kimi K3 US Modal (litellm)` → `Kimi K3
 *  US Modal`: the route path and the provider suffix go, the name stays. */
export const shortModel = (model: string): string =>
  model
    .slice(model.lastIndexOf("/") + 1)
    .replace(/\s*\([^()]*\)\s*$/, "")
    .trim()
