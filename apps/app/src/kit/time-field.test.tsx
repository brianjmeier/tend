import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { MomentField, TimeOfDay } from "./time-field";

afterEach(cleanup);

test("a time of day shows its HH:MM under its label and hands on the time chosen", () => {
  const set: string[] = [];
  const view = render(
    <TimeOfDay
      label="Resets daily at"
      value="07:30"
      onSet={(value) => set.push(value)}
    />,
  );
  const field = view.getByLabelText("Resets daily at") as HTMLInputElement;
  expect([field.type, field.value]).toEqual(["time", "07:30"]);
  fireEvent.change(field, { target: { value: "21:05" } });
  expect(set).toEqual(["21:05"]);
});

test("a moment shows the time in its zone and hands on the moment chosen there, or none when emptied", () => {
  const set: (number | null)[] = [];
  const at = Date.parse("2026-12-01T09:00:00.000Z");
  const view = render(
    <MomentField
      label="Until"
      value={at}
      timeZone="Europe/Zurich"
      onSet={(value) => set.push(value)}
    />,
  );
  const field = view.getByLabelText("Until") as HTMLInputElement;
  expect([field.type, field.value]).toEqual([
    "datetime-local",
    "2026-12-01T10:00",
  ]);
  fireEvent.change(field, { target: { value: "2026-12-02T08:15" } });
  fireEvent.change(field, { target: { value: "" } });
  expect(set).toEqual([Date.parse("2026-12-02T07:15:00.000Z"), null]);
});

test("a moment with none shows an empty field", () => {
  const view = render(
    <MomentField label="Until" value={null} timeZone="UTC" onSet={() => {}} />,
  );
  expect((view.getByLabelText("Until") as HTMLInputElement).value).toBe("");
});
