import { bindsSource, decodeWith, list, madeOrUnknown, maker, PageId, pageBody, RegionId, struct, view as viewCodec, decodeView, whole, type Answer, type Decoder, type GardenBoard, type Json, type Maker, type PageBody, type PageRead, type Refusal, type TendyId, type View } from "../../../../packages/protocol/src/index"
import { done, doneAll, refusal, refused } from "../../../../packages/tend/src/answers"
import { heldPress, type InputOf, type PressHeld, type Sent } from "../../../../packages/tend/src/press"
import type { Drawn, DrawnPage } from "../../../../packages/view/src/index"
import { shownBoard, type Place } from "../boards/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { Doc, PartKey, Writer } from "../state/index"

export const PAGE_CHARS = 131_072

export const VIEW_CHARS = 131_072

export const TENDY_BYTES = 2 * 1024 * 1024

const FILLED_BY_TENDY = ["garden.canvas", "garden.drawing"]

export type DrawsOptions = {
  readonly writer: Writer
  readonly place: (tendy: TendyId) => Place
  readonly live: () => readonly TendyId[]
  readonly touched: () => void
  readonly report: Report
}

export type Draws = {
  draw(tendy: TendyId, region: RegionId, view: View, made: Maker): Promise<Answer>
  page(tendy: TendyId, region: RegionId, page: PageId, body: PageBody): Promise<Answer>
  drawn(): readonly Drawn[]
  pages(): readonly DrawnPage[]
  read(tendy: TendyId, page: PageId): PageHeld
  press(tendy: TendyId, sent: Sent, inputOf: InputOf): PressHeld
}

export type PageHeld = { readonly kind: "held"; readonly read: PageRead } | { readonly kind: "refused"; readonly refusal: Refusal }

type Fill = { readonly region: RegionId; readonly view: View; readonly made: Maker }

type Kept = { readonly page: PageId; readonly body: PageBody; readonly revision: number }

type Part = { readonly revision: number; readonly draws: readonly Fill[]; readonly pages: readonly Kept[] }

type Held = { readonly kind: "kept"; readonly part: Part } | { readonly kind: "unread" }

type Change = (part: Part) => Part | Answer

const partCodec: Decoder<Part> = struct<Part>({ revision: whole, draws: list(madeOrUnknown(struct<Fill>({ region: RegionId, view: viewCodec, made: maker }))), pages: list(struct<Kept>({ page: PageId, body: pageBody, revision: whole })) })

const EMPTY: Part = { revision: 0, draws: [], pages: [] }

export const drawsKey = (tendy: TendyId): PartKey => partKey(["draws", tendy])

const heldAt = (doc: Doc, tendy: TendyId): Held => {
  const part = doc.part(drawsKey(tendy))
  if (part === null) return { kind: "kept", part: EMPTY }
  const read = decodeWith(partCodec, part)
  return read.kind === "decoded" ? { kind: "kept", part: read.value } : { kind: "unread" }
}

const fillable = (board: GardenBoard): readonly RegionId[] => board.template.regions.filter(bindsSource).filter((one) => FILLED_BY_TENDY.includes(one.source.name)).map((one) => one.id as RegionId)

const pointsAt = (view: View, tendy: TendyId, page: PageId): boolean => view.kind === "page" && view.tendy === tendy && view.page === page

const filled = (part: Part, fill: Fill): readonly Fill[] =>
  part.draws.some((one) => one.region === fill.region) ? part.draws.map((one) => (one.region === fill.region ? fill : one)) : [...part.draws, fill]

const pruned = (tendy: TendyId, part: Part): Part => ({ ...part, pages: part.pages.filter((kept) => part.draws.some((one) => pointsAt(one.view, tendy, kept.page))) })

const bytesOf = (part: Part): number => new TextEncoder().encode(JSON.stringify(part)).length

const isAnswer = (made: Part | Answer): made is Answer => "kind" in made

const sameBody = (left: PageBody, right: PageBody): boolean => JSON.stringify(left) === JSON.stringify(right)

const written = (part: Part, page: PageId, body: PageBody): Part => {
  const kept = part.pages.find((one) => one.page === page)
  if (kept !== undefined && sameBody(kept.body, body)) return part
  const revision = part.revision + 1
  const next: Kept = { page, body, revision }
  return { revision, draws: part.draws, pages: kept === undefined ? [...part.pages, next] : part.pages.map((one) => (one.page === page ? next : one)) }
}

const unreadWords = (name: string): string => `${name}'s board keeps what it drew in a shape this version cannot read, so it is left as it is`

export const draws = ({ writer, place, live, touched, report }: DrawsOptions): Draws => {
  const reported = new Set<TendyId>()

  const unread = (tendy: TendyId, name: string): string => {
    const words = unreadWords(name)
    if (!reported.has(tendy)) {
      reported.add(tendy)
      report(words, new Error(`${drawsKey(tendy)} does not read as a Tendy's draws`))
    }
    return words
  }

  const boardOf = (doc: Doc, tendy: TendyId): { readonly name: string; readonly board: GardenBoard } | null => {
    const placed = place(tendy)
    return placed.kind === "here" ? { name: placed.name, board: shownBoard(doc, tendy, placed.starter) } : null
  }

  const regionRefusal = (name: string, board: GardenBoard, region: RegionId): Answer | null => {
    const open = fillable(board)
    if (open.includes(region)) return null
    if (open.length === 0) return refused("invalid", `${name}'s board leaves no region to ${name} to fill, so "${region}" cannot be filled: a region bound to garden.canvas or garden.drawing is one a Tendy fills`)
    return refused("invalid", `${name}'s board has no region "${region}" left to ${name} to fill: ${name} can fill ${open.join(", ")}`)
  }

  const fill = async (tendy: TendyId, region: RegionId, change: Change, answer: Answer): Promise<Answer> => {
    const outcome: { answer: Answer; wrote: boolean } = { answer, wrote: false }
    await writer.commit((doc) => {
      const placed = place(tendy)
      if (placed.kind === "ended") outcome.answer = refused("gone", `${placed.name} has ended, so its board is not filled`)
      if (placed.kind === "unknown") outcome.answer = refused({ kind: "unknown", closest: [] }, `no Tendy ${tendy} is kept here, so it has no board to fill`)
      if (placed.kind !== "here") return new Map()
      const name = placed.name
      const wrong = regionRefusal(name, shownBoard(doc, tendy, placed.starter), region)
      if (wrong !== null) {
        outcome.answer = wrong
        return new Map()
      }
      const held = heldAt(doc, tendy)
      if (held.kind === "unread") {
        outcome.answer = refused("invalid", unread(tendy, name))
        return new Map()
      }
      const made = change(held.part)
      if (isAnswer(made)) {
        outcome.answer = made
        return new Map()
      }
      const next = pruned(tendy, made)
      const size = bytesOf(next)
      if (size > TENDY_BYTES) {
        outcome.answer = refused("invalid", `${name}'s board would keep ${size} bytes, and a Tendy keeps at most ${TENDY_BYTES} (2 MiB): split the page, or fill a region with something smaller`)
        return new Map()
      }
      if (JSON.stringify(next) === JSON.stringify(held.part)) return new Map()
      outcome.wrote = true
      return new Map([[drawsKey(tendy), next as unknown as Json]])
    })
    if (outcome.wrote) touched()
    return outcome.answer
  }

  const viewRefusal = (region: RegionId, view: View): Answer | null => {
    const chars = JSON.stringify(view).length
    return chars > VIEW_CHARS ? refused("invalid", `the view for ${region} has ${chars} characters as JSON, and a view holds at most ${VIEW_CHARS}: split it across regions, or into pages`) : null
  }

  const sent = (): readonly { readonly tendy: TendyId; readonly part: Part }[] => {
    const doc = writer.doc()
    return live().flatMap((tendy) => {
      const shown = boardOf(doc, tendy)
      if (shown === null) return []
      const held = heldAt(doc, tendy)
      if (held.kind === "unread") {
        unread(tendy, shown.name)
        return []
      }
      const open = fillable(shown.board)
      const draws = held.part.draws.filter((one) => open.includes(one.region))
      return [{ tendy, part: { revision: held.part.revision, draws, pages: held.part.pages.filter((kept) => draws.some((one) => pointsAt(one.view, tendy, kept.page))) } }]
    })
  }

  return {
    draw: async (tendy, region, drawn, made) => {
      const view = decodeView(drawn)
      return fill(tendy, region, (part) => viewRefusal(region, view) ?? { ...part, draws: filled(part, { region, view, made }) }, done("drawn", region))
    },
    page: async (tendy, region, page, given) => {
      const read = decodeWith(pageBody, given)
      if (read.kind === "refused") return refused("invalid", `page ${page} is not a page body: ${read.why}`)
      const body = read.value
      const chars = body.kind === "html" ? body.html.length : body.markdown.length
      if (chars > PAGE_CHARS) return refused("invalid", `page ${page} has ${chars} characters, and a page holds at most ${PAGE_CHARS}: split the page into smaller ones`)
      const view: View = { kind: "page", tendy, page }
      return fill(
        tendy,
        region,
        (part) => ({ ...written(part, page, body), draws: filled(part, { region, view, made: { kind: "tendy", tendy } }) }),
        doneAll({ drawn: page, region }),
      )
    },
    drawn: () => sent().flatMap(({ tendy, part }) => part.draws.map((one) => ({ by: tendy, region: one.region, view: one.view, made: one.made }))),
    pages: () => sent().flatMap(({ tendy, part }) => part.pages.map((one) => ({ tendy, page: one.page, format: one.body.kind, revision: one.revision }))),
    press: (tendy, given, inputOf) => {
      const placed = place(tendy)
      if (placed.kind === "unknown") return { kind: "refused", answer: refused({ kind: "unknown", closest: [] }, `no Tendy ${tendy} is kept here, so it has no board to press on`) }
      if (placed.kind === "ended") return { kind: "refused", answer: refused("gone", `${placed.name} has ended, so its board holds no press`) }
      const fill = sent()
        .filter((one) => one.tendy === tendy)
        .flatMap((one) => one.part.draws)
        .find((one) => one.region === given.region)
      return heldPress(placed.name, fill === undefined ? null : { view: fill.view, drawnBy: fill.made }, given, inputOf)
    },
    read: (tendy, page) => {
      const placed = place(tendy)
      if (placed.kind === "unknown") return { kind: "refused", refusal: refusal({ kind: "unknown", closest: [] }, `no Tendy ${tendy} is listed here`) }
      if (placed.kind === "ended") return { kind: "refused", refusal: refusal("gone", `${placed.name} has ended, so it shows no page "${page}"`) }
      if (heldAt(writer.doc(), tendy).kind === "unread") return { kind: "refused", refusal: refusal("invalid", unread(tendy, placed.name)) }
      const kept = sent()
        .filter((one) => one.tendy === tendy)
        .flatMap((one) => one.part.pages)
        .find((one) => one.page === page)
      if (kept === undefined) return { kind: "refused", refusal: refusal({ kind: "unknown", closest: [] }, `${placed.name} does not show a page "${page}" now`) }
      return { kind: "held", read: { revision: kept.revision, body: kept.body } }
    },
  }
}
