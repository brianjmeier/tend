import "../../test-support/dom";

import { expect, test } from "bun:test";
import { renderHook } from "@testing-library/react";

import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import type { SurfaceRead } from "../phone/surface";
import {
  designScriptsOn,
  NO_NATIVE,
  useDesignScripts,
  type NativePhone,
} from "./offered";

const RESTING: SurfaceRead = {
  platform: "android",
  push: { kind: "off" },
  pin: null,
  bubble: false,
  open: null,
  share: null,
  talk: null,
  assistant: "unavailable",
  update: true,
};

const on = (platform: SurfaceRead["platform"]): NativePhone => ({
  kind: "native",
  pushFailure: null,
  read: { ...RESTING, platform },
  ask: async () => ({ kind: "done" }) as never,
});

test("a design's scripts run on an iPhone and an iPad, where the seal ran green, and are held on Android and on a phone with no native side", () => {
  const words = phoneWordsFor("phone");
  const held = { kind: "held", said: words.scriptsHeld } as const;
  expect([
    designScriptsOn(on("ios"), words),
    designScriptsOn(on("android"), words),
    designScriptsOn(NO_NATIVE, words),
  ]).toEqual([{ kind: "run" }, held, held]);
});

test("a design drawn where no reach was handed in keeps its scripts held", () => {
  expect(renderHook(() => useDesignScripts()).result.current.kind).toBe("held");
});
