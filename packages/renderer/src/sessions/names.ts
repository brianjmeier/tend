/**
 * The short spellings the drawings print (h3 crumb line, the composer's
 * model chip, h6 archive titles): a machine by its host name, a model by
 * its name alone. Pure; the wire's strings go in.
 */

/** `brian@dev-brian` → `dev-brian`: the pin's spelling (ledger 46). */
export const shortMachine = (machine: string): string => {
  const at = machine.lastIndexOf("@")
  return at === -1 ? machine : machine.slice(at + 1)
}

/** A word that says where a model is served rather than what it is: a bare
 *  country or market code (`US`, `EU`, `APAC` — upper-case only, so `in`
 *  the preposition is never one) or a cloud region id (`us-east-1`,
 *  `eu-west`, `us-central1`, `ap-southeast-2`). */
const REGION_WORD = /^(?:US|EU|UK|GB|CA|JP|KR|CN|IN|AU|SG|DE|FR|BR|APAC|EMEA|LATAM)$/
const REGION_ID = /^(?:us|eu|ap|ca|sa|me|af|asia|europe|northamerica|southamerica|australia)-?(?:east|west|central|north|south|northeast|northwest|southeast|southwest)\d*(?:-\d+)?$/i
const isRegion = (word: string): boolean => REGION_WORD.test(word) || REGION_ID.test(word)

/** `moonshot/Kimi K3` → `Kimi K3`; `Kimi K3 US Modal (litellm)` → `Kimi K3`;
 *  `openai/us/gpt-5.6-sol` → `gpt-5.6-sol`. The route path and the
 *  provider suffix go, and so do the region and whatever follows it (the
 *  endpoint): a model is shown by its name, never by where it is served
 *  (Brian, 2026-09-23). A name that opens with its region keeps it — there
 *  is nothing else to print. */
export const shortModel = (model: string): string => {
  const name = model
    .slice(model.lastIndexOf("/") + 1)
    .replace(/\s*\([^()]*\)\s*$/, "")
    .trim()
  const words = name.split(/\s+/)
  const region = words.findIndex((word, index) => index > 0 && isRegion(word))
  return region === -1 ? name : words.slice(0, region).join(" ")
}
