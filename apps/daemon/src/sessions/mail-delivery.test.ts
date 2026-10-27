import { describe, expect, test } from "bun:test"

import { mailDeliveryMessage } from "./mail-delivery"
import {
  MAIL_DELIVERY_HEADER,
  mailHeaderLine,
  readMail,
  type StationTitles,
} from "../../../../packages/protocol/src/conversation-pages"
import { MAIL_DELIVERY_HEADER as SDK_MAIL_HEADER, type SessionMessage } from "../../../../packages/tend/src/index"


const message = (
  revision: number,
  from: SessionMessage["from"],
  body: string,
): SessionMessage => ({
  id: `msg-${revision}`,
  from,
  body,
  createdAt: "2026-09-11T00:00:00.000Z",
  when: "now", meta: { delivery: "queue" },
  revision,
})

const stamped = (
  revision: number,
  from: SessionMessage["from"],
  body: string,
  meta: SessionMessage["meta"],
): SessionMessage => ({ ...message(revision, from, body), meta })

const CALLSIGNS: Readonly<Record<string, string>> = { "sess-judge": "brisk-heron", "sess-w": "amber-otter", "sess-b": "calm-lynx" }
const callsignOf = (sessionId: string): string => CALLSIGNS[sessionId]!
const STATION_TITLES: Readonly<Record<string, string>> = { day: "Day" }
const TITLES: StationTitles = { station: (stationId) => STATION_TITLES[stationId]!, action: (_stationId, action) => ACTION_TITLES[action] ?? action }
const ACTION_TITLES: Readonly<Record<string, string>> = { squash: "Squash" }

describe("mailDeliveryMessage", () => {
  test("the SDK exports the marker the daemon writes, so station code can tell mail in a transcript", () => {
    const text = mailDeliveryMessage([message(1, { kind: "user" }, "hello")], callsignOf)

    expect(SDK_MAIL_HEADER).toBe("[tend mail]")
    expect(text.startsWith(`${SDK_MAIL_HEADER} Coordination messages`)).toBe(true)
  })

  test("it is a coordination message, not ordinary human chat — and says so to the agent", () => {
    const text = mailDeliveryMessage([
      message(3, { kind: "user" }, "ship it"),
    ], callsignOf)

    expect(text.startsWith(MAIL_DELIVERY_HEADER)).toBe(true)
    expect(text).toContain("Coordination messages delivered to this session")
    expect(text).toContain("not ordinary human chat in this conversation")
    expect(text).toContain("from the user · message 3")
    expect(text).toContain("ship it")
  })

  test("a session author is spoken of by its callsign, never by a display name", () => {
    const text = mailDeliveryMessage([
      message(1, { kind: "agent", sessionId: "sess-judge" }, "lane one green"),
      message(2, { kind: "station", stationId: "workers" }, "wave 0 is ready"),
    ], callsignOf)

    expect(text).toContain("from session brisk-heron · message 1")
    expect(text).toContain("from station workers · message 2")
  })

  test("mail from a session on another machine is signed with the callsign it was sent under and the station it came through", () => {
    const text = mailDeliveryMessage([
      stamped(1, { kind: "agent", sessionId: "sess-on-the-mac", callsign: "steady-whale" }, "correction", { delivery: "steer", via: { stationId: "upkeep" } }),
    ], callsignOf)

    expect(text).toContain("from session steady-whale · via upkeep · message 1")
  })

  test("mail committed together arrives as one turn, in revision order", () => {
    const text = mailDeliveryMessage([
      message(1, { kind: "user" }, "first"),
      message(2, { kind: "user" }, "second"),
    ], callsignOf)

    expect(text.indexOf("first")).toBeLessThan(text.indexOf("second"))
    expect(text.split(MAIL_DELIVERY_HEADER)).toHaveLength(2)
  })

  test("the transcript reads back the mail without Tend's own line", () => {
    const text = mailDeliveryMessage([
      message(4, { kind: "user" }, "carry on"),
    ], callsignOf)

    expect(readMail(text, TITLES)).toEqual({ letters: [{ from: { kind: "user" }, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words", body: "carry on" } }] })
  })

  test("each message opens with one header line written from its meta, tags prefixed by the station that declared them", () => {
    const text = mailDeliveryMessage([
      stamped(7, { kind: "agent", sessionId: "sess-w" }, "Done; PR #12 is green.", {
        delivery: "queue", via: { stationId: "workers" }, tags: ["report"],
      }),
      stamped(8, { kind: "user" }, "Yes", {
        delivery: "steer", via: { stationId: "workers", action: "reply", pressedBy: { kind: "user" } }, tags: ["answer", "brief"],
      }),
    ], callsignOf)

    expect(text).toContain("from session amber-otter · via workers · tags workers/report · message 7\nDone; PR #12 is green.")
    expect(text).toContain("from the user · via workers/reply · pressed by the user · tags workers/answer workers/brief · message 8\nYes")
  })

  test("a station's mail sent on a press says who pressed, and reads back as the station on that press, by the action's title", () => {
    const text = mailDeliveryMessage([
      stamped(4, { kind: "station", stationId: "day" }, "Squash #3902.", {
        delivery: "queue", via: { stationId: "day", action: "squash", pressedBy: { kind: "user" } }, tags: ["brief"],
      }),
      stamped(5, { kind: "station", stationId: "day" }, "Report filed.", {
        delivery: "queue", via: { stationId: "day", action: "report", pressedBy: { kind: "agent", sessionId: "sess-w" } },
      }),
    ], callsignOf)

    expect(text).toContain("from station day · via day/squash · pressed by the user · tags day/brief · message 4\nSquash #3902.")
    expect(text).toContain("from station day · via day/report · pressed by session amber-otter · message 5\nReport filed.")
    expect(readMail(text, TITLES)?.letters.map((letter) => [letter.from, letter.mail?.via])).toEqual([
      [{ kind: "press", stationId: "day", title: "Day", action: "Squash", by: { kind: "user" } }, null],
      [{ kind: "press", stationId: "day", title: "Day", action: "report", by: { kind: "session", name: "amber-otter" } }, null],
    ])
  })

  test("somebody else's words relayed on a press read as theirs, the action it went through beside them", () => {
    const text = mailDeliveryMessage([
      stamped(6, { kind: "agent", sessionId: "sess-w" }, "Rebase it.", {
        delivery: "queue", via: { stationId: "day", action: "squash", pressedBy: { kind: "user" } },
      }),
    ], callsignOf)

    expect(readMail(text, TITLES)?.letters).toEqual([
      { from: { kind: "session", name: "amber-otter" }, mail: { via: "day/squash", tags: [], revision: 6 }, content: { kind: "words", body: "Rebase it." } },
    ])
  })

  test("a header is written from typed fields and the line agents read is the same text", () => {
    const line = mailHeaderLine({
      from: { kind: "station", stationId: "prs" },
      via: { kind: "press", stationId: "prs", action: "squash", pressedBy: { kind: "session", name: "ruby-pelican" } },
      tags: ["prs/brief"],
      revision: 7,
    })

    expect(line).toBe("from station prs · via prs/squash · pressed by session ruby-pelican · tags prs/brief · message 7")
  })

  test("an action's mail delivered before presses were stamped reads back as its sender, by the action it went through", () => {
    expect(readMail(`${MAIL_DELIVERY_HEADER}\nfrom station day · via day/squash · message 4\nSquash #3902.`, TITLES)?.letters).toEqual([
      { from: { kind: "station", stationId: "day", title: "Day" }, mail: { via: "day/squash", tags: [], revision: 4 }, content: { kind: "words", body: "Squash #3902." } },
    ])
  })

  test("the transcript reads each message back apart: its header, then its body verbatim", () => {
    const text = mailDeliveryMessage([
      stamped(1, { kind: "station", stationId: "day" }, "Claim d-1.\n\nRead what changed.", {
        delivery: "queue", via: { stationId: "day" }, tags: ["double-claim"],
      }),
      message(2, { kind: "agent", sessionId: "sess-b" }, "from memory · message 3 is not a header here"),
    ], callsignOf)

    expect(readMail(text, TITLES)?.letters).toEqual([
      { from: { kind: "station", stationId: "day", title: "Day" }, mail: { via: "day", tags: ["day/double-claim"], revision: 1 }, content: { kind: "words", body: "Claim d-1.\n\nRead what changed." } },
      { from: { kind: "session", name: "calm-lynx" }, mail: { via: null, tags: [], revision: 2 }, content: { kind: "words", body: "from memory · message 3 is not a header here" } },
    ])
  })

  test("a delivery written before metadata still reads back by its old header", () => {
    expect(readMail(`${MAIL_DELIVERY_HEADER}\nfrom session sess-x · message 4\nold words`, TITLES)?.letters).toEqual([
      { from: { kind: "session", name: "sess-x" }, mail: { via: null, tags: [], revision: 4 }, content: { kind: "words", body: "old words" } },
    ])
  })

  test("the person's own words are not mail", () => {
    expect(readMail("ship it", TITLES)).toBeUndefined()
    expect(readMail("a note about [tend mail] in passing", TITLES)).toBeUndefined()
  })
})
