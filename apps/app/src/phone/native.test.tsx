import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient, type Script } from "../../../../packages/client/src/fake"
import type { Client } from "../../../../packages/client/src/index"
import { keepPairing, keptPairing, memoryKeep, type MemoryKeep } from "../../../../packages/client/src/pairing"
import { sceneDaemon, type SceneDaemon } from "../../../../packages/client/test-support/relay-scene"
import { AskId, TendyId } from "../../../../packages/protocol/src/index"
import { phoneWordsFor } from "../../../../packages/view/src/phone-line"
import { pushKey, sealTicket } from "../../../../packages/protocol/src/notifications"
import { WIRE_MARK } from "../../../../packages/protocol/src/wire"
import { FIXTURE_NOW, fixture, fixtureBodies } from "../../../../packages/view/src/fake"
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history"
import { FAKE_START, fakeWorld, manualClock, seqIds, type FakeWorld } from "../../../../packages/world/src/fake"
import { NO_ALERTS, QUIET_NOTIFIER, type Alerts } from "../asks/alerts"
import { revealInBrowser } from "../files/downloads"
import { ARRIVED_ELSEWHERE, GardenApp, HOME_OPENING } from "../garden-app"
import { relayReach, WINDOW_REACH, type GardenReach } from "../kit/offered"
import { NOWHERE } from "../shell/tabs"
import { fakeStored } from "../stored/fake"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { pickingNothing } from "../../test-support/files"
import { answersBodies } from "../../test-support/pages"
import { heldScreens } from "../../test-support/screens"
import { fakeScroll } from "../../test-support/scroll"
import { memoryNotes } from "../../test-support/starts"
import { fakeVisibility } from "../../test-support/visibility"
import type { Shell } from "../shell-bridge"
import { PhoneApp, type Links } from "./phone-app"
import { SHARE_TITLE } from "./native"
import { openedOf, shellSurface, TICKET_LETTERS, type Surface, type SurfaceAsk, type SurfaceRead } from "./surface"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")
const SHARE_ID = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11"

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  "palette.history": () => answered(paletteHistoryOf([])),
  "phone.unpair": () => answered({ kind: "done", done: { unpaired: "d-1" } }),
  "phone.push": () => answered({ kind: "done", done: { push: "kept" } }),
  "shares.receive": () => answered({ kind: "done", done: { shared: "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11" } }),
}

const RESTING: SurfaceRead = { platform: "android", push: { kind: "off" }, pin: null, bubble: false, open: null, share: null }

type FakeSurface = Surface & { readonly asks: SurfaceAsk[]; open(link: string): void; change(read: Partial<SurfaceRead>): void; reads(): number }

const fakeSurface = (first: Partial<SurfaceRead>): FakeSurface => {
  let held: SurfaceRead = { ...RESTING, ...first }
  let read = 0
  const asks: SurfaceAsk[] = []
  return {
    asks,
    reads: () => read,
    open: (link) => {
      held = { ...held, open: link }
    },
    change: (changed) => {
      held = { ...held, ...changed }
    },
    read: async () => {
      read += 1
      const now = held
      held = { ...held, open: null }
      return now
    },
    ask: async (ask) => {
      asks.push(ask)
      if (ask.kind === "ack") held = { ...held, share: held.share?.id === ask.id ? null : held.share }
      if (ask.kind === "pin") held = { ...held, pin: { id: ask.id, name: ask.name } }
      if (ask.kind === "bubble") held = { ...held, bubble: ask.on }
      if (ask.kind === "push") held = { ...held, push: ask.on ? { kind: "fcm", token: "fcm-token-1" } : { kind: "off" } }
      if (ask.kind === "clear") held = RESTING
      return { kind: "done" }
    },
  }
}

type FakeLinks = Links & { front(): void }

const linksOver = (surface: Surface): FakeLinks => {
  const shown = new Set<() => void>()
  return {
    take: async () => null,
    shown: (again) => {
      shown.add(again)
      return () => {
        shown.delete(again)
      }
    },
    front: () => shown.forEach((again) => again()),
    surface,
  }
}

const gardenWith = (alerts: Alerts) => (client: Client, reach: GardenReach) => (
  <GardenApp
    stashes={() => NOWHERE}
    stored={fakeStored()}
    starts={memoryNotes().notes}
    client={client}
    clock={manualClock(FIXTURE_NOW)}
    every={() => () => {}}
    opening={HOME_OPENING}
    viewer={{ timeZone: "UTC", locale: "en-US" }}
    outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
    leaves={{ random: () => 0, still: () => false }}
    appearance={RESTING_APPEARANCE}
    ids={seqIds()}
    scroll={fakeScroll()}
    visibility={fakeVisibility()}
    files={pickingNothing}
    reveal={revealInBrowser}
    alerts={alerts}
    updates={null}
    overlay={null}
    screens={heldScreens("phone", "one")}
    reach={reach}
    platform="other"
  />
)

type Mounted = { readonly fake: FakeWorld; readonly daemon: SceneDaemon; readonly keep: MemoryKeep; readonly links: FakeLinks; readonly surface: FakeSurface }

const paired = async (fake: FakeWorld, script: Script): Promise<{ readonly daemon: SceneDaemon; readonly keep: MemoryKeep }> => {
  const daemon = await sceneDaemon(fake, { reachable: true, script: { ...SCRIPT, ...script }, stream: [fixture()], live: [] }, [])
  const keep = memoryKeep()
  keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" })
  return { daemon, keep }
}

const drawn = (fake: FakeWorld, keep: MemoryKeep, links: FakeLinks) =>
  render(<PhoneApp keep={keep} reach={{ lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock }} ours={{ wire: WIRE_MARK, version: "0.1.1" }} named={{ name: "iPhone", device: "phone" }} links={links} clock={fake.clock} every={() => () => {}} garden={gardenWith(NO_ALERTS)} />)

const mounted = async (first: Partial<SurfaceRead>, script: Script = {}, before: (fake: FakeWorld, keep: MemoryKeep, surface: FakeSurface) => Promise<void> = async () => {}): Promise<Mounted> => {
  const fake = fakeWorld(FAKE_START)
  const { daemon, keep } = await paired(fake, script)
  const surface = fakeSurface(first)
  await before(fake, keep, surface)
  const links = linksOver(surface)
  drawn(fake, keep, links)
  await waitFor(() => expect(document.querySelector('[role="tabpanel"]')).not.toBeNull())
  return { fake, daemon, keep, links, surface }
}

const body = () => within(document.body)

const gardenShown = (): boolean => body().queryByRole("tabpanel", { name: "Home" }) !== null

const tabShown = (name: string): boolean => body().queryByRole("tabpanel", { name }) !== null

const ticketFor = async (fake: FakeWorld, keep: MemoryKeep, tendy: TendyId, device: string): Promise<string> => {
  const kept = keptPairing(keep)
  if (kept.kind !== "kept") throw new Error("nothing is kept")
  const key = await pushKey(fake.world.crypto, kept.pairing.key.secret, device)
  return sealTicket({ crypto: fake.world.crypto, random: fake.world.random }, key, tendy)
}

const rpcBodies = (daemon: SceneDaemon, name: string): readonly unknown[] => daemon.asked.filter((one) => one.path === `/v1/rpc/${name}`).map((one) => JSON.parse(one.body))

describe("what the phone's shell says about its native surfaces", () => {
  const shellAnswering = (answer: (request: unknown) => unknown) => {
    const asked: unknown[] = []
    const shell: Shell = {
      invoke: async (command, args) => {
        if (command !== "phone_surface") throw new Error(`${command} is not allowed`)
        asked.push(args)
        return answer(args["request"])
      },
      lines: () => ({ id: 0, channel: null }),
    }
    return { surface: shellSurface(shell), asked }
  }

  test("a read is taken whole only when every field is what the app promised; anything else is no surface at all", async () => {
    const reads = [
      RESTING,
      { ...RESTING, platform: "ios", push: { kind: "apns", token: "ab12" }, pin: { id: "t-moss", name: "Moss" }, bubble: true, open: "tend://pinned", share: { id: SHARE_ID, text: "a link" } },
      { ...RESTING, share: { id: "not-a-uuid", text: "a link" } },
      { ...RESTING, share: { id: SHARE_ID, text: "" } },
      { ...RESTING, share: { id: SHARE_ID, text: "a".repeat(32_769) } },
      { ...RESTING, pin: { id: "not an id", name: "Moss" } },
      { ...RESTING, platform: "windows" },
      { ...RESTING, push: { kind: "fcm" } },
      { ...RESTING, extra: true },
    ]
    const shown = await Promise.all(reads.map((read) => shellAnswering(() => read).surface.read()))
    expect(shown.map((one) => one !== null)).toEqual([true, true, false, false, false, false, false, false, false])
  })

  test("a refused read is no surface, and every ask sends the request as an object and is done only on an empty answer", async () => {
    const refused = shellAnswering(() => {
      throw new Error("Plugin not found")
    })
    const empty = shellAnswering(() => ({}))
    const odd = shellAnswering(() => ({ ok: true }))
    expect([await refused.surface.read(), await empty.surface.ask({ kind: "bubble", on: true }), (await odd.surface.ask({ kind: "clear" })).kind, (await refused.surface.ask({ kind: "push", on: true })).kind, empty.asked]).toEqual([
      null,
      { kind: "done" },
      "refused",
      "refused",
      [{ request: { kind: "bubble", on: true } }],
    ])
  })

  test("only the pinned link and an ask link with one sealed ticket open anything", () => {
    const ticket = "a".repeat(TICKET_LETTERS)
    expect(
      [
        "tend://pinned",
        `tend://ask?ticket=${ticket}`,
        `tend://ask?ticket=${ticket}a`,
        `tend://ask?ticket=${ticket}&tendy=t-moss`,
        `tend://ask?ticket=${"a".repeat(TICKET_LETTERS - 1)}+`,
        "tend://ask?tendy=t-moss",
        "tend://share?text=hello",
        "tend://pinned/extra",
        null,
      ].map((link) => openedOf(link).kind),
    ).toEqual(["pinned", "ask", "none", "none", "none", "none", "none", "none", "none"])
  })
})

describe("an alert the phone was opened by", () => {
  test("on a cold start, a ticket sealed for this pairing opens its Tendy once the garden is ready, and only once", async () => {
    const { links, surface } = await mounted({}, {}, async (fake, keep, surface) => surface.open(`tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-1")}`))
    await waitFor(() => expect(tabShown("Moss")).toBe(true))
    fireEvent.click(within(document.querySelector("[data-shell-side]") as HTMLElement).getByRole("button", { name: "Settings" }))
    await waitFor(() => expect(tabShown("Settings")).toBe(true))
    await act(async () => links.front())
    expect([tabShown("Settings"), surface.reads() > 1]).toEqual([true, true])
  })

  test("while the garden is open, a ticket that arrives opens its Tendy when the phone comes to the front", async () => {
    const { fake, keep, links, surface } = await mounted({})
    surface.open(`tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-1")}`)
    await act(async () => links.front())
    await waitFor(() => expect(tabShown("Moss")).toBe(true))
  })

  test("a ticket sealed for another pairing opens no Tendy and says so", async () => {
    const { fake, keep, links, surface } = await mounted({})
    surface.open(`tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-other")}`)
    await act(async () => links.front())
    await waitFor(() => expect(body().getByText(ARRIVED_ELSEWHERE)).toBeDefined())
    expect([tabShown("Moss"), gardenShown()]).toEqual([false, true])
  })

  test("the pinned link opens the pinned Tendy, and Home when none is pinned", async () => {
    const { links, surface } = await mounted({ pin: { id: MOSS, name: "Moss" } })
    surface.open("tend://pinned")
    await act(async () => links.front())
    await waitFor(() => expect(tabShown("Moss")).toBe(true))
    surface.change({ pin: null })
    surface.open("tend://pinned")
    await act(async () => links.front())
    await waitFor(() => expect(gardenShown()).toBe(true))
  })

  test("with no pairing, an alert opens nothing and a pin left from an earlier pairing is cleared", async () => {
    const fake = fakeWorld(FAKE_START)
    const surface = fakeSurface({ pin: { id: MOSS, name: "Moss" }, open: "tend://pinned" })
    drawn(fake, memoryKeep(), linksOver(surface))
    await waitFor(() => expect(surface.asks).toEqual([{ kind: "clear" }]))
    expect(body().getByRole("heading", { level: 1 }).textContent).toBe("Pair this phone with Tend")
  })
})

describe("alerts on this phone", () => {
  test("the push token is told to the computer with this pairing's key once the line is up, and off once it is turned off", async () => {
    const { fake, keep, daemon, links, surface } = await mounted({ push: { kind: "fcm", token: "fcm-token-1" } })
    const kept = keptPairing(keep)
    const key = kept.kind === "kept" ? await pushKey(fake.world.crypto, kept.pairing.key.secret, "d-1") : ""
    await waitFor(() => expect(rpcBodies(daemon, "phone.push")).toEqual([{ kind: "fcm", token: "fcm-token-1", key }]))
    surface.change({ push: { kind: "denied" } })
    await act(async () => links.front())
    await waitFor(() => expect(rpcBodies(daemon, "phone.push")).toEqual([{ kind: "fcm", token: "fcm-token-1", key }, { kind: "off" }]))
  })

  test("a token waiting on the phone's permission is not told", async () => {
    const { daemon, links } = await mounted({ push: { kind: "pending" } })
    await act(async () => links.front())
    expect(rpcBodies(daemon, "phone.push")).toEqual([])
  })

  test("Settings turns alerts on through the phone, picks the Tendy the widget opens, and turns the bubble on", async () => {
    const { surface } = await mounted({})
    fireEvent.click(within(document.querySelector("[data-shell-side]") as HTMLElement).getByRole("button", { name: "Settings" }))
    const section = await waitFor(() => within(body().getByRole("region", { name: "This phone" })))
    fireEvent.click(section.getByRole("button", { name: "Turn on alerts" }))
    await waitFor(() => expect(section.getByRole("button", { name: "Turn off alerts" })).toBeDefined())
    fireEvent.change(section.getByRole("combobox", { name: "Tendy the widget and bubble open" }), { target: { value: MOSS } })
    fireEvent.click(section.getByRole("switch", { name: "Tendy bubble over other apps" }))
    await waitFor(() => expect(surface.asks).toEqual([{ kind: "push", on: true }, { kind: "pin", id: MOSS, name: "Moss" }, { kind: "bubble", on: true }]))
  })

  test("Settings shows the Tendy the widget and bubble open: Home until another is pinned", async () => {
    const { surface, links } = await mounted({})
    fireEvent.click(within(document.querySelector("[data-shell-side]") as HTMLElement).getByRole("button", { name: "Settings" }))
    const region = await waitFor(() => body().getByRole("region", { name: "This phone" }))
    await waitFor(() => expect(region.querySelector('[data-sprite="home"]')).not.toBeNull())
    surface.change({ pin: { id: MOSS, name: "Moss" } })
    await act(async () => links.front())
    await waitFor(() => expect([region.querySelector('[data-sprite="home"]'), region.querySelector('[data-sprite="role-1"]') !== null]).toEqual([null, true]))
  })

  test("forgetting the pairing clears what the phone holds natively", async () => {
    const { surface } = await mounted({ pin: { id: MOSS, name: "Moss" } })
    fireEvent.click(within(document.querySelector("[data-shell-side]") as HTMLElement).getByRole("button", { name: "Settings" }))
    fireEvent.click(await waitFor(() => body().getByRole("button", { name: "Forget this pairing" })))
    await waitFor(() => expect(surface.asks).toContainEqual({ kind: "clear" }))
  })
})

describe("the Tendy bubble", () => {
  test("on an iPhone with the bubble on, Tend draws it, and pressing it opens the pinned Tendy", async () => {
    const { links } = await mounted({ platform: "ios", bubble: true, pin: { id: MOSS, name: "Moss" } })
    await act(async () => links.front())
    fireEvent.click(await waitFor(() => body().getByRole("button", { name: "Open Moss" })))
    await waitFor(() => expect(tabShown("Moss")).toBe(true))
  })

  test("on Android the bubble is the system's, so Tend draws none", async () => {
    const { links } = await mounted({ platform: "android", bubble: true })
    await act(async () => links.front())
    expect(document.querySelector("[data-tendy-bubble]")).toBeNull()
  })
})

describe("coming back to the garden after an ask arrived away", () => {
  const cameBack = async (reach: GardenReach): Promise<void> => {
    const client = fakeClient({ live: [], reachable: true, script: SCRIPT, stream: [fixture()] })
    const listeners = new Set<() => void>()
    let focused = true
    const alerts: Alerts = {
      kind: "main",
      notifier: QUIET_NOTIFIER,
      focus: {
        focused: () => focused,
        onFocus: (listener) => {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      },
    }
    render(gardenWith(alerts)(client, reach))
    await waitFor(() => expect(gardenShown()).toBe(true))
    focused = false
    const asked = fixture()
    await act(async () => client.show({ ...asked, asks: [...asked.asks, { ...asked.asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS, questions: [{ question: "Ship it?", options: [], several: false, ownWords: "shown", settings: null }] }] }))
    focused = true
    await act(async () => listeners.forEach((listener) => listener()))
  }

  test("on the phone it stays where it was, so an alert's own link decides which Tendy opens", async () => {
    await cameBack(relayReach({ name: "iPhone", relay: "https://relay.test", words: phoneWordsFor("phone"), forget: async () => {} }))
    expect([gardenShown(), tabShown("Moss")]).toEqual([true, false])
  })

  test("on the computer's window it opens the Tendy that asked", async () => {
    await cameBack(WINDOW_REACH)
    await waitFor(() => expect(tabShown("Moss")).toBe(true))
  })
})

describe("a share from another app", () => {
  const share = { id: SHARE_ID, text: "https://example.test/notes" }
  const sheet = () => within(document.querySelector("[data-phone-share]") as HTMLElement)

  test("is shown in full before anything is sent, and Send sends it once and puts it away", async () => {
    const { daemon, surface } = await mounted({ share })
    await waitFor(() => expect(sheet().getByRole("heading", { name: SHARE_TITLE })).toBeDefined())
    expect([sheet().getByText(share.text) !== null, rpcBodies(daemon, "shares.receive")]).toEqual([true, []])
    fireEvent.click(sheet().getByRole("button", { name: "Send" }))
    await waitFor(() => expect(document.querySelector("[data-phone-share]")).toBeNull())
    expect([rpcBodies(daemon, "shares.receive"), surface.asks]).toEqual([[share], [{ kind: "ack", id: SHARE_ID }]])
  })

  test("a refusal is said and kept for another try, and nothing is put away", async () => {
    const { daemon, surface } = await mounted({ share }, { "shares.receive": () => failed(500, "machine", "the disk is full") })
    fireEvent.click(await waitFor(() => sheet().getByRole("button", { name: "Send" })))
    await waitFor(() => expect(sheet().getByRole("alert").textContent).toContain("the disk is full"))
    fireEvent.click(sheet().getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(rpcBodies(daemon, "shares.receive").length).toBe(2))
    expect(surface.asks).toEqual([])
  })

  test("a link is shown by its host above the whole link, and words are shown whole with no host", async () => {
    await mounted({ share })
    await waitFor(() => expect(sheet().getByText(share.text)).toBeDefined())
    expect(sheet().getByText("example.test")).toBeDefined()
    cleanup()
    await mounted({ share: { id: SHARE_ID, text: "Ask Moss about example.test\nbefore Friday" } })
    await waitFor(() => expect(document.querySelector("[data-phone-share-text]")?.textContent).toBe("Ask Moss about example.test\nbefore Friday"))
    expect(sheet().queryByText("example.test")).toBeNull()
  })

  test("is a dialog that takes the focus, and Escape is Later", async () => {
    const { links, surface } = await mounted({ share })
    const dialog = await waitFor(() => body().getByRole("dialog", { name: SHARE_TITLE }))
    expect(document.activeElement).toBe(dialog)
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect([document.querySelector("[data-phone-share]"), surface.asks]).toEqual([null, []])
    await act(async () => links.front())
    await waitFor(() => expect(sheet().getByText(share.text)).toBeDefined())
  })

  test("on an iPhone the bubble steps aside while a share is asked about", async () => {
    const { links } = await mounted({ platform: "ios", bubble: true, share })
    await act(async () => links.front())
    await waitFor(() => expect(document.querySelector("[data-phone-share]")).not.toBeNull())
    expect(document.querySelector("[data-tendy-bubble]")).toBeNull()
    fireEvent.click(sheet().getByRole("button", { name: "Later" }))
    expect(document.querySelector("[data-tendy-bubble]")).not.toBeNull()
  })

  test("Discard puts it away unsent, and Later hides it without putting it away", async () => {
    const later = await mounted({ share })
    fireEvent.click(await waitFor(() => sheet().getByRole("button", { name: "Later" })))
    expect([document.querySelector("[data-phone-share]"), later.surface.asks]).toEqual([null, []])
    await act(async () => later.links.front())
    await waitFor(() => expect(sheet().getByText(share.text)).toBeDefined())
    cleanup()
    const discarded = await mounted({ share })
    fireEvent.click(await waitFor(() => sheet().getByRole("button", { name: "Discard" })))
    await waitFor(() => expect(document.querySelector("[data-phone-share]")).toBeNull())
    expect([discarded.surface.asks, rpcBodies(discarded.daemon, "shares.receive")]).toEqual([[{ kind: "ack", id: SHARE_ID }], []])
  })
})

test("a daemon without push credentials never leaves a phone reporting alerts are on", async () => {
  await mounted({ push: { kind: "fcm", token: "unregistered" } }, { "phone.push": () => failed(409, "invalid", "Push is not configured on the computer.") })
  fireEvent.click(within(document.querySelector("[data-shell-side]") as HTMLElement).getByRole("button", { name: "Settings" }))
  await waitFor(() => expect(body().getByRole("region", { name: "This phone" }).textContent).toContain("Push is not configured on the computer."))
})
