import { expect, test } from "bun:test";
import { ownerAdmission, programAdmission } from "./admission";

function program() {
  const state = {
    loaded: true,
    aborted: false,
    rested: false,
    gone: false,
    stopped: false,
    draining: false,
    stops: 0,
    stoppedThrough: 0,
  };
  return {
    state,
    programAdmission: () => programAdmission(() => ({ ...state })),
  };
}

test("a reply that arrives after two Stops cannot use the old permission", () => {
  const { state, programAdmission } = program();
  const before = programAdmission();
  state.stops++;
  const during = programAdmission();
  state.stops++;
  state.stoppedThrough++;
  expect(programAdmission()()).toBe(false);
  state.stoppedThrough++;
  state.stopped = true;
  expect(programAdmission()()).toBe(false);
  state.draining = true;
  state.stopped = false;
  const draining = programAdmission();
  expect(draining()).toBe(false);
  state.draining = false;
  expect(programAdmission()()).toBe(true);
  expect(before()).toBe(false);
  expect(during()).toBe(false);
  expect(draining()).toBe(false);
});

test("a replacement cannot inherit a check even when both programs are eligible", () => {
  let current = program();
  const capture = () => ownerAdmission(() => current);
  const before = capture();
  expect(before()).toBe(true);
  current = program();
  expect(capture()()).toBe(true);
  expect(before()).toBe(false);
});

test("a call without a local program keeps the exemption it captured", () => {
  let current: ReturnType<typeof program> | null = null;
  const capture = () => ownerAdmission(() => current);
  const remote = capture();
  current = program();
  current.state.loaded = false;
  const loading = capture();
  expect(remote()).toBe(true);
  expect(loading()).toBe(false);
  current.state.loaded = true;
  expect(loading()).toBe(false);
  expect(capture()()).toBe(true);
});
