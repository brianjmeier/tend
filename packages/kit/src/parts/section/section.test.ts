import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Section has a name", () => {
  expect(said(inStack('Section("", "stack", [Text("Under no name")])'))).toEqual(['root Section: "name": Too small: expected string to have >=1 characters'])
})
