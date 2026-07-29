// Shared-canvas PoC server. One scene, two authors: the person in the browser
// and a headless agent invoked per turn. Both speak the same element format;
// the agent perceives the board as a PNG plus scene JSON. No predefined
// vocabulary anywhere — meaning lives in the perceiver.
//
// Run: bun run server.ts   →   http://localhost:4747

import { join } from "node:path"
import { mkdirSync, existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs"

const ROOT = import.meta.dir
const STATE = join(ROOT, "state")
mkdirSync(STATE, { recursive: true })

const CANVAS = { width: 1200, height: 800 }
const PORT = Number(process.env.CANVAS_POC_PORT ?? 4747)

type ElementKind = "stroke" | "text" | "rect" | "ellipse" | "arrow"
interface SceneElement {
  id: string
  author: "user" | "agent"
  rev: number
  kind: ElementKind
  color: string
  // stroke
  points?: Array<[number, number]>
  width?: number
  // text
  x?: number
  y?: number
  text?: string
  size?: number
  // rect / ellipse
  w?: number
  h?: number
  // arrow
  x1?: number
  y1?: number
  x2?: number
  y2?: number
}

interface RemovedEntry {
  element: SceneElement
  atRev: number
  by: "user" | "agent"
}

interface Scene {
  revision: number
  elements: SceneElement[]
  // Erasures are part of the delta, not amnesia: the agent's next look must be
  // able to say "these marks existed and were removed, and by whom" — with an
  // add-only diff, erasing the agent's work would be invisible to it.
  removed: RemovedEntry[]
  // Persisted so a server restart doesn't silently reset the diff cursor.
  agentSeenRevision: number
}

const scenePath = join(STATE, "scene.json")
const loaded = existsSync(scenePath) ? (JSON.parse(readFileSync(scenePath, "utf8")) as Partial<Scene>) : {}
const scene: Scene = {
  revision: loaded.revision ?? 0,
  elements: loaded.elements ?? [],
  removed: loaded.removed ?? [],
  agentSeenRevision: loaded.agentSeenRevision ?? 0,
}

let agentBusy = false
// "Never reuse a deleted ID" — ids seed the delta log, so derive the counter
// from every id ever seen, not from the live element count.
let nextId =
  1 +
  Math.max(
    0,
    ...[...scene.elements, ...scene.removed.map((entry) => entry.element)].map((element) =>
      Number(element.id.replace(/^e/, "")) || 0,
    ),
  )

function persist() {
  writeFileSync(scenePath, JSON.stringify(scene, null, 2))
}

// --- SSE ---------------------------------------------------------------

const clients = new Set<ReadableStreamDefaultController<Uint8Array>>()
const encoder = new TextEncoder()

function broadcast(event: Record<string, unknown>) {
  const frame = encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
  for (const controller of clients) {
    try {
      controller.enqueue(frame)
    } catch {
      clients.delete(controller)
    }
  }
}

// --- element intake -----------------------------------------------------

const KINDS: ReadonlyArray<ElementKind> = ["stroke", "text", "rect", "ellipse", "arrow"]

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, Math.round(Number(value) || 0)))

// Accepts an untrusted candidate (browser or model output) and returns a
// normalized element, or null when it cannot be salvaged.
function normalizeElement(raw: unknown, author: "user" | "agent"): SceneElement | null {
  if (typeof raw !== "object" || raw === null) return null
  const candidate = raw as Record<string, unknown>
  const kind = candidate.kind as ElementKind
  if (!KINDS.includes(kind)) return null
  const element: SceneElement = {
    id: `e${nextId++}`,
    author,
    rev: 0,
    kind,
    color: typeof candidate.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(candidate.color)
      ? candidate.color
      : "#1a1a1a",
  }
  if (kind === "stroke") {
    if (!Array.isArray(candidate.points) || candidate.points.length < 2) return null
    element.points = candidate.points
      .slice(0, 4000)
      .map((point) =>
        Array.isArray(point)
          ? ([clamp(point[0], 0, CANVAS.width), clamp(point[1], 0, CANVAS.height)] as [number, number])
          : null,
      )
      .filter((point): point is [number, number] => point !== null)
    if (element.points.length < 2) return null
    element.width = clamp((candidate.width as number) ?? 3, 1, 24)
  } else if (kind === "text") {
    if (typeof candidate.text !== "string" || candidate.text.length === 0) return null
    element.text = candidate.text.slice(0, 500)
    element.x = clamp(candidate.x as number, 0, CANVAS.width)
    element.y = clamp(candidate.y as number, 0, CANVAS.height)
    element.size = clamp((candidate.size as number) ?? 18, 10, 72)
  } else if (kind === "rect" || kind === "ellipse") {
    element.x = clamp(candidate.x as number, 0, CANVAS.width)
    element.y = clamp(candidate.y as number, 0, CANVAS.height)
    element.w = clamp(candidate.w as number, 1, CANVAS.width)
    element.h = clamp(candidate.h as number, 1, CANVAS.height)
  } else {
    element.x1 = clamp(candidate.x1 as number, 0, CANVAS.width)
    element.y1 = clamp(candidate.y1 as number, 0, CANVAS.height)
    element.x2 = clamp(candidate.x2 as number, 0, CANVAS.width)
    element.y2 = clamp(candidate.y2 as number, 0, CANVAS.height)
  }
  return element
}

function addElements(rawList: unknown[], author: "user" | "agent"): number {
  const accepted: SceneElement[] = []
  for (const raw of rawList.slice(0, 200)) {
    const element = normalizeElement(raw, author)
    if (element) accepted.push(element)
  }
  if (accepted.length === 0) return 0
  scene.revision += 1
  for (const element of accepted) {
    element.rev = scene.revision
    scene.elements.push(element)
  }
  persist()
  broadcast({ type: "scene", revision: scene.revision })
  return accepted.length
}

function deleteElements(ids: unknown[], by: "user" | "agent"): number {
  const wanted = new Set(ids.filter((id): id is string => typeof id === "string"))
  const removedElements = scene.elements.filter((element) => wanted.has(element.id))
  if (removedElements.length === 0) return 0
  scene.revision += 1
  scene.elements = scene.elements.filter((element) => !wanted.has(element.id))
  for (const element of removedElements) {
    scene.removed.push({ element, atRev: scene.revision, by })
  }
  persist()
  broadcast({ type: "scene", revision: scene.revision })
  return removedElements.length
}

// --- the agent turn -------------------------------------------------------
// Perception = scene.png (the whole board, as pixels) + look.json (element
// data, with what's new since the agent last looked). Reply = elements in the
// same format the user draws with. The editable half of the prompt lives in
// agent-prompt.md; the output contract below is fixed plumbing.

function outputContract(): string {
  return [
    `The board is ${CANVAS.width}x${CANVAS.height}, origin top-left, y grows downward.`,
    "",
    "Reply with ONLY a JSON array (no prose, no code fences). Each entry is one of:",
    `  {"kind":"stroke","points":[[x,y],...],"width":3,"color":"#1a1a1a"}`,
    `  {"kind":"text","x":100,"y":100,"text":"...","size":18,"color":"#1a1a1a"}`,
    `  {"kind":"rect","x":100,"y":100,"w":200,"h":120,"color":"#1a1a1a"}`,
    `  {"kind":"ellipse","x":100,"y":100,"w":200,"h":120,"color":"#1a1a1a"}   (x,y = top-left of bounding box)`,
    `  {"kind":"arrow","x1":0,"y1":0,"x2":100,"y2":100,"color":"#1a1a1a"}`,
    `  {"kind":"delete","ids":["e12","e13"]}   (erase elements, e.g. to redo your own earlier marks)`,
    "",
    "Text renders in a plain font at the given pixel size — prefer text elements over",
    "drawing letterforms with strokes. An empty array [] means you choose to add nothing.",
  ].join("\n")
}

function parseAgentReply(raw: string): { adds: unknown[]; deleteIds: string[] } {
  let body = raw.trim()
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence) body = fence[1].trim()
  const start = body.indexOf("[")
  const end = body.lastIndexOf("]")
  if (start === -1 || end <= start) throw new Error(`no JSON array in reply: ${raw.slice(0, 200)}`)
  const parsed = JSON.parse(body.slice(start, end + 1)) as unknown[]
  const adds: unknown[] = []
  const deleteIds: string[] = []
  for (const entry of parsed) {
    const record = entry as Record<string, unknown>
    if (record?.kind === "delete" && Array.isArray(record.ids)) {
      deleteIds.push(...record.ids.filter((id): id is string => typeof id === "string"))
    } else {
      adds.push(entry)
    }
  }
  return { adds, deleteIds }
}

async function agentTurn(pngDataUrl: string): Promise<void> {
  const snapshotRevision = scene.revision
  const base64 = pngDataUrl.replace(/^data:image\/png;base64,/, "")
  writeFileSync(join(STATE, "scene.png"), Buffer.from(base64, "base64"))

  // The delta carries facts only — additions, removals (with author and
  // remover), and what happened to the agent's own marks. Interpretation of
  // all of it stays with the perceiver.
  const removedSince = scene.removed
    .filter((entry) => entry.atRev > scene.agentSeenRevision)
    .map((entry) => ({ ...entry.element, removedBy: entry.by }))
  writeFileSync(
    join(STATE, "look.json"),
    JSON.stringify(
      {
        canvas: CANVAS,
        fromThePersonSinceYourLastLook: scene.elements.filter(
          (element) => element.rev > scene.agentSeenRevision && element.author === "user",
        ),
        fromYouLastTurn: scene.elements.filter(
          (element) => element.rev > scene.agentSeenRevision && element.author === "agent",
        ),
        removedSinceYourLastLook: removedSince,
        yourMarks: {
          stillOnTheBoard: scene.elements.filter((element) => element.author === "agent").length,
          erasedByThePersonSinceYourLastLook: removedSince.filter(
            (element) => element.author === "agent" && element.removedBy === "user",
          ).length,
        },
        allElements: scene.elements,
      },
      null,
      2,
    ),
  )

  const persona = readFileSync(join(ROOT, "agent-prompt.md"), "utf8")
  const prompt = [
    persona.trim(),
    "",
    "Look at the board: read state/scene.png (the whole board as it looks right now)",
    "and state/look.json (the same board as element data; `fromThePersonSinceYourLastLook`,",
    "`fromYouLastTurn`, and `removedSinceYourLastLook` are the changes since you last",
    "looked, and `yourMarks` tells you what became of your own). Both files are in",
    "your working directory.",
    "",
    outputContract(),
  ].join("\n")

  appendFileSync(join(STATE, "turns.log"), `\n--- turn @rev ${snapshotRevision} ${new Date().toISOString()}\n`)

  const child = Bun.spawn(
    ["claude", "-p", prompt, "--output-format", "text", "--allowedTools", "Read", "--max-turns", "8"],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  )
  const timer = setTimeout(() => child.kill(), 300_000)
  const [reply, errors] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  const exitCode = await child.exited
  clearTimeout(timer)
  appendFileSync(join(STATE, "turns.log"), `exit ${exitCode}\nstdout:\n${reply}\nstderr:\n${errors}\n`)
  if (exitCode !== 0) throw new Error(`claude exited ${exitCode}: ${errors.slice(0, 300)}`)

  const { adds, deleteIds } = parseAgentReply(reply)
  scene.agentSeenRevision = snapshotRevision
  if (deleteIds.length > 0) deleteElements(deleteIds, "agent")
  if (adds.length > 0) addElements(adds, "agent")
  persist()
}

// --- http ----------------------------------------------------------------

const indexHtml = readFileSync(join(ROOT, "index.html"))

Bun.serve({
  port: PORT,
  idleTimeout: 120,
  async fetch(request) {
    const url = new URL(request.url)

    if (url.pathname === "/") {
      return new Response(indexHtml, { headers: { "content-type": "text/html; charset=utf-8" } })
    }

    if (url.pathname === "/scene") {
      return Response.json({ ...scene, agentBusy })
    }

    if (url.pathname === "/events") {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          clients.add(controller)
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "hello" })}\n\n`))
        },
        cancel() {
          // controller reference is dropped on enqueue failure in broadcast()
        },
      })
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        },
      })
    }

    if (url.pathname === "/elements" && request.method === "POST") {
      const body = (await request.json()) as { elements?: unknown[] }
      const added = addElements(body.elements ?? [], "user")
      return Response.json({ added, revision: scene.revision })
    }

    if (url.pathname === "/delete" && request.method === "POST") {
      const body = (await request.json()) as { ids?: unknown[] }
      return Response.json({ removed: deleteElements(body.ids ?? [], "user"), revision: scene.revision })
    }

    if (url.pathname === "/clear" && request.method === "POST") {
      scene.elements = []
      scene.removed = []
      scene.revision += 1
      scene.agentSeenRevision = 0
      persist()
      broadcast({ type: "scene", revision: scene.revision })
      return Response.json({ ok: true })
    }

    if (url.pathname === "/turn" && request.method === "POST") {
      if (agentBusy) return Response.json({ error: "agent already looking" }, { status: 409 })
      const body = (await request.json()) as { png?: string }
      if (!body.png?.startsWith("data:image/png;base64,")) {
        return Response.json({ error: "png data url required" }, { status: 400 })
      }
      agentBusy = true
      broadcast({ type: "agent", status: "thinking" })
      agentTurn(body.png)
        .catch((error: Error) => {
          appendFileSync(join(STATE, "turns.log"), `turn failed: ${error.message}\n`)
          broadcast({ type: "agent", status: "error", message: error.message.slice(0, 200) })
        })
        .finally(() => {
          agentBusy = false
          broadcast({ type: "agent", status: "idle" })
        })
      return Response.json({ ok: true })
    }

    return new Response("not found", { status: 404 })
  },
})

console.log(`shared-canvas PoC → http://localhost:${PORT}`)
