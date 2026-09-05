import { expect, test } from "bun:test"

import { phoneHomePlacement } from "./phone-home-placement"

test("phone-home placement defaults to the Mac and moves only to the selected devbox", () => {
  const remote = "brian@dev.internal"

  expect(phoneHomePlacement({ machineId: "local" })).toBe("local-and-relay")
  expect(phoneHomePlacement({ machineId: remote })).toBe("off")

  expect(
    phoneHomePlacement({
      machineId: "local",
      selectedRemoteMachineId: remote,
    }),
  ).toBe("off")
  expect(
    phoneHomePlacement({
      machineId: remote,
      selectedRemoteMachineId: remote,
    }),
  ).toBe("relay-only")
  expect(
    phoneHomePlacement({
      machineId: "ada@another.internal",
      selectedRemoteMachineId: remote,
    }),
  ).toBe("off")
})
