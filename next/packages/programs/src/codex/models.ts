import type { Command, Exit, World } from "../../../world/src/index"
import type { ModelOffer, ModelsAnswer } from "../index"
import { lines } from "../lines"
import { imagesOf, listedOf, MODELS_AT_MOST, MODELS_BYTES_AT_MOST, MODELS_WITHIN_MS, offerOf, unavailable, unreadable, UNSAID } from "../models"
import { CONFIG_CWD } from "./launch"
import { rpcOver, type Answered, type Rpc } from "./rpc"
import { fieldsOf, parsed, type Fields } from "../fields"

export const PAGES_AT_MOST = 19

export const CLIENT = { name: "tend", title: "Tend", version: "0" }

const WHO = "Codex"

const exitWords = (exit: Exit): string => {
  if (exit.kind === "code") return `exit status ${exit.code}`
  if (exit.kind === "signal") return `signal ${exit.signal}`
  return exit.why
}

type Step = { readonly kind: "answer"; readonly answer: ModelsAnswer } | { readonly kind: "result"; readonly result: Fields } | { readonly kind: "gone" }

const stepOf = (asked: string, answered: Answered): Step => {
  if (answered.kind === "gone") return { kind: "gone" }
  if (answered.kind === "error") return { kind: "answer", answer: unavailable(`${WHO} refused ${asked}: ${answered.why}`) }
  return { kind: "result", result: answered.result }
}

const effortsOf = (model: Fields): readonly unknown[] =>
  (Array.isArray(model.supportedReasoningEfforts) ? model.supportedReasoningEfforts : []).map((option) => fieldsOf(option).reasoningEffort)

type Chosen = { readonly model: string | null; readonly effort: string | null }

const chosenOf = (config: Fields): Chosen => {
  const { model, model_reasoning_effort: effort } = fieldsOf(config.config)
  return { model: typeof model === "string" && model !== "" ? model : null, effort: typeof effort === "string" && effort !== "" ? effort : null }
}

const offered = (row: Fields, chosen: Chosen, offers: readonly ModelOffer[]): ModelOffer | string => {
  const id = row.id
  if (typeof id !== "string" || id === "") return `model ${offers.length + 1} has no usable id`
  if (offers.some((one) => one.id === id)) return `${WHO} listed ${id} twice`
  const preferred = chosen.model !== null && (id === chosen.model || row.model === chosen.model)
  const efforts = effortsOf(row)
  const usual = preferred && chosen.effort !== null && efforts.includes(chosen.effort) ? chosen.effort : row.defaultReasoningEffort
  const made = offerOf(id, row.displayName, efforts, usual, preferred, { ...UNSAID, images: imagesOf(row.inputModalities) })
  return made.kind === "refused" ? made.why : made.offer
}

const listing = async (rpc: Rpc, ended: () => Promise<ModelsAnswer>): Promise<ModelsAnswer> => {
  const hello = stepOf("initialize", await rpc.request("initialize", { clientInfo: CLIENT, capabilities: {} }))
  if (hello.kind !== "result") return hello.kind === "gone" ? ended() : hello.answer
  await rpc.notify("initialized")
  const config = stepOf("config/read", await rpc.request("config/read", { cwd: CONFIG_CWD }))
  if (config.kind !== "result") return config.kind === "gone" ? ended() : config.answer
  const chosen = chosenOf(config.result)
  const offers: ModelOffer[] = []
  const cursors = new Set<string>()
  let cursor: string | null = null
  for (let page = 1; page <= PAGES_AT_MOST; page += 1) {
    const params = cursor === null ? { limit: MODELS_AT_MOST, includeHidden: false } : { limit: MODELS_AT_MOST, includeHidden: false, cursor }
    const listed = stepOf("model/list", await rpc.request("model/list", params))
    if (listed.kind !== "result") return listed.kind === "gone" ? ended() : listed.answer
    const data = listed.result.data
    if (!Array.isArray(data)) return unreadable(WHO, `page ${page} carries no list of models`)
    for (const row of data.map(fieldsOf).filter((model) => model.hidden !== true)) {
      const offer = offered(row, chosen, offers)
      if (typeof offer === "string") return unreadable(WHO, offer)
      offers.push(offer)
    }
    const next = listed.result.nextCursor
    if (next === undefined || next === null) return listedOf(WHO, offers)
    if (typeof next !== "string" || next === "") return unreadable(WHO, "it carried a page cursor Tend cannot use")
    if (cursors.has(next)) return unreadable(WHO, "it repeated a page")
    cursors.add(next)
    cursor = next
  }
  return unavailable(`${WHO}'s list of models ran past ${PAGES_AT_MOST} pages`)
}

export const codexModels = async (world: World, command: Command, signal: AbortSignal): Promise<ModelsAnswer> => {
  const cancelledWords = `the ask for ${WHO}'s models was cancelled`
  if (signal.aborted) return unavailable(cancelledWords)
  const started = await world.processes.pipe(command)
  if (started.kind === "not-found") return unavailable(`${WHO} is not at ${started.program}`)
  if (started.kind === "denied") return unavailable(`${WHO} at ${started.program} may not be run`)
  if (started.kind === "other") return unavailable(`${WHO} did not start: ${started.why}`)
  const { piped } = started
  const rpc = rpcOver(piped.input)
  let read = 0
  let asked = false
  const counted = piped.output.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        read += chunk.length
        if (read > MODELS_BYTES_AT_MOST) controller.error(new Error(`more than ${MODELS_BYTES_AT_MOST} bytes`))
        else controller.enqueue(chunk)
      },
    }),
  )
  const reading = (async () => {
    for await (const line of lines(counted)) {
      const frame = parsed(line)
      if (frame !== null && typeof frame.method === "string" && Object.hasOwn(frame, "id")) {
        asked = true
        rpc.end()
      } else if (frame !== null) {
        rpc.heard(frame)
      }
    }
  })().catch(() => null).finally(() => rpc.end())
  const ended = async (): Promise<ModelsAnswer> => {
    if (read > MODELS_BYTES_AT_MOST) return unavailable(`${WHO} said more than 1 MiB without listing its models`)
    if (asked) return unavailable(`${WHO} asked Tend a question while listing its models`)
    await reading
    return unavailable(`${WHO} ended before it listed its models (${exitWords(await piped.group.wait())})`)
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
    return await Promise.race([listing(rpc, ended), late, cancelled])
  } finally {
    over.abort()
    await piped.input.close().catch(() => null)
    await piped.group.kill()
  }
}
