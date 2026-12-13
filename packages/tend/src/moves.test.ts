import { expect, test } from "bun:test"

import { TendyId, type Hand } from "../../protocol/src/index"
import { done, refused } from "./answers"
import { moveToolkits, MOVES_BY_A_TENDY, ONLY_A_TENDYS_PRESS, type Moves } from "./moves"
import type { Tend } from "./tend"

const HOME = TendyId.spelled("t-juniper")
const FERN = TendyId.spelled("t-fern")
const MOSS = TendyId.spelled("t-moss")
const MOVE = { tendy: FERN, parent: MOSS, why: "the seed beds are Moss's work now" }
const ANSWER = { tendy: FERN, head: HOME, answer: "agree", words: "yes" }

const PERSON = { kind: "person", who: { kind: "person" }, role: null, garden: HOME }

const pressed = (drawnBy: unknown): Tend => ({ caller: PERSON, madeBy: { kind: "pressed", pressed: { label: "Move", tool: "garden.move", input: MOVE, region: "canvas", drawnBy, at: "2026-12-06T12:00:00.000Z" } } }) as never

const byToolkitCode: Tend = { caller: { kind: "toolkit", who: { kind: "tend" }, role: null, garden: HOME }, madeBy: { kind: "caller" } } as never

const byPage: Tend = { caller: PERSON, madeBy: { kind: "caller" } } as never

const handsOf = async (tend: Tend): Promise<{ readonly hands: readonly Hand[]; readonly answers: readonly unknown[] }> => {
  const hands: Hand[] = []
  const moves: Moves = {
    ask: async (by) => {
      hands.push(by)
      return done("move", "asked")
    },
    answer: async (by) => {
      hands.push(by)
      return done("move", "answered")
    },
    seen: async () => {},
  }
  const [asking, answering] = moveToolkits(() => moves)
  const answers = [await asking!.tools.move!.call(tend, MOVE as never), await answering!.tools.answerMove!.call(tend, ANSWER as never)]
  return { hands, answers }
}

test("a press a Tendy drew asks and answers a move as that Tendy, never as the person; a press no Tendy drew asks and answers nothing; the person's own call is the person's", async () => {
  const drawn = await handsOf(pressed({ kind: "tendy", tendy: MOSS }))
  const byToolkit = await handsOf(pressed({ kind: "toolkit", toolkit: "notes" }))
  const unknown = await handsOf(pressed({ kind: "unknown" }))
  const own = await handsOf(byPage)
  expect([drawn.hands, byToolkit, unknown, own.hands]).toEqual([
    [{ kind: "tendy", tendy: MOSS }, { kind: "tendy", tendy: MOSS }],
    { hands: [], answers: [refused("denied", ONLY_A_TENDYS_PRESS), refused("denied", ONLY_A_TENDYS_PRESS)] },
    { hands: [], answers: [refused("denied", ONLY_A_TENDYS_PRESS), refused("denied", ONLY_A_TENDYS_PRESS)] },
    [{ kind: "person" }, { kind: "person" }],
  ])
})

test("a toolkit's own code asks and answers no move", async () => {
  expect(await handsOf(byToolkitCode)).toEqual({ hands: [], answers: [refused("denied", MOVES_BY_A_TENDY), refused("denied", MOVES_BY_A_TENDY)] })
})
