import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Done } from "../../description";
import { drawnPressing } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a MomentField shows its moment in its zone and hands on the moment chosen, or emptied", () => {
  const heard: [string, Done][] = [];
  const view = drawnPressing(
    'root = Stack("stack", [MomentField("Until", "2026-12-01T09:00:00.000Z", "Europe/Zurich", @Do("Keep the decision until the moment the person chose."))])',
    ({ what, done }) => heard.push([what, done]),
  );
  const field = view.getByLabelText("Until", {
    selector: "input",
  }) as HTMLInputElement;
  expect(field.value).toBe("2026-12-01T10:00");
  fireEvent.change(field, { target: { value: "2026-12-02T08:15" } });
  fireEvent.change(field, { target: { value: "" } });
  expect(heard.map(([, done]) => done)).toEqual([
    { kind: "set", value: "2026-12-02T07:15:00.000Z" },
    { kind: "set", value: "" },
  ]);
});
