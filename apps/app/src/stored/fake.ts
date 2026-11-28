import type { Stored } from "./stored"

export const fakeStored = (): Stored => ({
  read: async () => ({ kind: "refused", why: "not built" }),
  write: async () => "not built",
  follow: () => () => {},
})
