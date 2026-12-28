import { act } from "@testing-library/react";

import {
  NONCE_NAME,
  type PageAsks,
} from "../../src/descriptions/region-kinds/framing";

export const NONCE = "8641975320";

export const windowGives = (nonce: string | null): void => {
  document
    .querySelectorAll(`meta[name="${NONCE_NAME}"]`)
    .forEach((meta) => meta.remove());
  if (nonce === null) return;
  const meta = document.createElement("meta");
  meta.setAttribute("name", NONCE_NAME);
  meta.setAttribute("content", nonce);
  document.head.append(meta);
};

export const asks = (
  from: Window,
  asked: PageAsks["asked"],
  id: number,
): void => {
  const data: PageAsks = { kind: "asks", id, asked };
  window.dispatchEvent(
    new window.MessageEvent("message", { data, source: from }),
  );
};

export const sizes = (from: Window, width: number, height: number): void =>
  act(() => {
    window.dispatchEvent(
      new window.MessageEvent("message", {
        data: { kind: "size", width, height },
        source: from,
      }),
    );
  });

export const boxOf = (frame: HTMLElement): readonly string[] => [
  frame.style.width,
  frame.style.height,
];

export const runsTo = (
  frame: HTMLIFrameElement,
  width: number,
  room: number,
): void =>
  void Object.defineProperties(frame.contentDocument!.documentElement, {
    scrollWidth: { value: width, configurable: true },
    clientWidth: { value: room, configurable: true },
  });
