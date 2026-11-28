import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { fakeClient } from "../../../../../../packages/client/src/fake"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { homeOf } from "../../../../../../packages/view/src/index"
import { seqIds } from "../../../../../../packages/world/src/fake"
import { portsFor } from "../../../../test-support/descriptions/ports"
import { answersOn } from "../../../answers"
import { SETTINGS } from "../../../shipped/settings"
import { pressesOf } from "../../acts"
import { Surface } from "../../description"
import { GARDEN_IN_VIEW } from "../../live"
import { SETTINGS_ELSEWHERE } from "./settings"

afterEach(cleanup)

test("drawn where Tend's settings do not open, Settings says where they do, draws no tab and asks the daemon nothing", () => {
  const client = fakeClient({ live: [], reachable: true, stream: [], script: {} })
  const data = fixture()
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds())
  const view = render(<Surface text={SETTINGS} ports={{ ...portsFor({ data, now: FIXTURE_NOW, here: homeOf(data)!.id, inView: GARDEN_IN_VIEW }, presses, () => {}), writer: "tend" }} />)
  expect([view.container.textContent, view.queryByRole("tablist"), client.calls]).toEqual([SETTINGS_ELSEWHERE, null, []])
})
