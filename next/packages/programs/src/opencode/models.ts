import type { Command, Exit, World } from "../../../world/src/index"
import type { ModelOffer, ModelsAnswer } from "../index"
import { lines } from "../lines"
import { listedOf, MODELS_BYTES_AT_MOST, MODELS_WITHIN_MS, offerOf, routeThrough, unavailable, unreadable, UNSAID } from "../models"
import { personsLayer } from "./launch"

export const MODELS_ARGS = ["--pure", "models"] as const

const WHO = "OpenCode"

const MODEL_ID = /^[^/\s]+\/\S+$/

const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `exit status ${exit.code}`
  if (exit.kind === "signal") return `signal ${exit.signal}`
  return exit.why
}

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

export const opencodeModels = async (world: World, command: Command, chosen: string | null, signal: AbortSignal): Promise<ModelsAnswer> => {
  const cancelledWords = `the ask for ${WHO}'s models was cancelled`
  if (signal.aborted) return unavailable(cancelledWords)
  const started = await world.processes.pipe(command)
  if (started.kind === "not-found") return unavailable(`${WHO} is not at ${started.program}`)
  if (started.kind === "denied") return unavailable(`${WHO} at ${started.program} may not be run`)
  if (started.kind === "other") return unavailable(`${WHO} did not start: ${started.why}`)
  const { piped } = started
  let read = 0
  const counted = piped.output.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        read += chunk.length
        if (read > MODELS_BYTES_AT_MOST) controller.error(new Error(`more than ${MODELS_BYTES_AT_MOST} bytes`))
        else controller.enqueue(chunk)
      },
    }),
  )
  const listing = async (): Promise<ModelsAnswer> => {
    const said: string[] = []
    try {
      for await (const line of lines(counted)) said.push(line)
    } catch {
      return unavailable(read > MODELS_BYTES_AT_MOST ? `${WHO} said more than 1 MiB without listing its models` : `${WHO}'s list of models could not be read`)
    }
    const exit = await piped.group.wait()
    if (exit.kind !== "code" || exit.code !== 0) return unavailable(`${WHO} did not list its models (${exitWords(exit)})`)
    return offersOf(said, chosen)
  }
  const over = new AbortController()
  const late = new Promise<ModelsAnswer>((resolve) => {
    const handle = world.clock.setTimeout(() => resolve(unavailable(`${WHO} did not list its models within ${MODELS_WITHIN_MS / 1000} s`)), MODELS_WITHIN_MS)
    over.signal.addEventListener("abort", () => world.clock.clearTimeout(handle), { once: true })
  })
  const cancelled = new Promise<ModelsAnswer>((resolve) => {
    const cancel = (): void => resolve(unavailable(cancelledWords))
    if (signal.aborted) cancel()
    signal.addEventListener("abort", cancel, { once: true, signal: over.signal })
  })
  try {
    return await Promise.race([listing(), late, cancelled])
  } finally {
    over.abort()
    await piped.input.close().catch(() => null)
    await piped.group.kill()
  }
}
