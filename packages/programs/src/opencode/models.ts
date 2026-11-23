import type { Command, World } from "../../../world/src/index"
import type { ModelOffer, ModelsAnswer } from "../index"
import { lines } from "../lines"
import { exitWords, listedOf, listModels, offerOf, routeThrough, unavailable, unreadable, UNSAID } from "../models"
import { personsLayer } from "./launch"

export const MODELS_ARGS = ["--pure", "models"] as const

export const WHO = "OpenCode"

const MODEL_ID = /^[^/\s]+\/\S+$/

export const chosenModel = (raw: string | null): string | null => {
  const person = personsLayer(raw)
  const model = person.kind === "layer" ? person.layer.model : undefined
  return typeof model === "string" && MODEL_ID.test(model) ? model : null
}

export const offersOf = (said: readonly string[], chosen: string | null): ModelsAnswer => {
  const offers: ModelOffer[] = []
  for (const [at, line] of said.map((one) => one.trim()).filter((one) => one !== "").entries()) {
    if (!MODEL_ID.test(line)) return unreadable(WHO, `line ${at + 1} is not a provider/model`)
    if (offers.some((one) => one.id === line)) return unreadable(WHO, `${WHO} listed ${line} twice`)
    const made = offerOf(line, line, [], null, line === chosen, { ...UNSAID, route: routeThrough(line) })
    if (made.kind === "refused") return unreadable(WHO, made.why)
    offers.push(made.offer)
  }
  return listedOf(WHO, offers)
}

export const opencodeModels = (world: World, command: Command, chosen: string | null, signal: AbortSignal): Promise<ModelsAnswer> =>
  listModels(world, WHO, command, signal, async (piped, counted, tooMuch) => {
    const said: string[] = []
    try {
      for await (const line of lines(counted)) said.push(line)
    } catch {
      return unavailable(tooMuch() ? `${WHO} said more than 1 MiB without listing its models` : `${WHO}'s list of models could not be read`)
    }
    const exit = await piped.group.wait()
    if (exit.kind !== "code" || exit.code !== 0) return unavailable(`${WHO} did not list its models (${exitWords(exit)})`)
    return offersOf(said, chosen)
  })
