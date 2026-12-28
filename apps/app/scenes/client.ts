import {
  answered,
  fakeClient,
  type FakeClient,
} from "../../../packages/client/src/fake";
import {
  refusal,
  type Call,
  type Client,
} from "../../../packages/client/src/index";
import type { TendyId } from "../../../packages/protocol/src/index";
import type { Clock } from "../../../packages/world/src/index";
import type { Scene, Stage } from "./timeline";

export const NOT_IN_THIS_PREVIEW = "Not in this preview.";

export type SceneClient = {
  readonly client: Client;
  readonly stage: Stage;
  readonly breaks: (why: string) => void;
};

const PRESS_TRY_MS = 50;

const PRESS_TRIES = 60;

type Focusable = {
  readonly focus: (options: FocusOptions) => void;
  readonly blur: () => void;
};

const focusable = (element: Element | null | undefined): Focusable | null =>
  element !== null &&
  element !== undefined &&
  "focus" in element &&
  "blur" in element
    ? (element as unknown as Focusable)
    : null;

const quietly = (page: Document, press: () => void): void => {
  if (page.hasFocus()) return press();
  const frame = page.defaultView?.frameElement ?? null;
  const before = frame?.ownerDocument.activeElement ?? null;
  press();
  focusable(page.activeElement)?.blur();
  if (
    before === null ||
    before === frame ||
    before === frame?.ownerDocument.body
  )
    return focusable(frame)?.blur();
  focusable(before)?.focus({ preventScroll: true });
};

type Pressing = (names: readonly string[], after: () => void) => void;
type Scope = () => ParentNode | null;

const pressedOn = (page: Document, clock: Clock, scope: Scope): Pressing => {
  const presses = (): readonly HTMLElement[] => [
    ...(scope()?.querySelectorAll<HTMLElement>(
      '[role="tab"], [role="treeitem"], button',
    ) ?? []),
  ];
  const walked = (
    names: readonly string[],
    tries: number,
    after: () => void,
  ): void => {
    const shown = presses();
    const named = (one: HTMLElement, name: string): boolean =>
      one.textContent?.trim() === name ||
      (one.getAttribute("aria-label") ?? "").startsWith(name);
    const at = names
      .map((name) => shown.some((one) => named(one, name)))
      .lastIndexOf(true);
    if (at >= 0)
      quietly(page, () => shown.find((one) => named(one, names[at]!))!.click());
    const left = at >= 0 ? names.slice(at + 1) : names;
    if (left.length > 0 && tries < PRESS_TRIES)
      clock.setTimeout(
        () => walked(left, at >= 0 ? 0 : tries + 1, after),
        PRESS_TRY_MS,
      );
    else clock.setTimeout(after, PRESS_TRY_MS);
  };
  return (names: readonly string[], after: () => void): void =>
    walked(names, 0, after);
};

const PHONE_WIDEST_PX = 640;

const broughtOn = (
  page: Document,
  clock: Clock,
  pressed: Pressing,
  scope: Scope,
) => {
  const brought = (note: string, tries: number): void => {
    const card = [
      ...(scope()?.querySelectorAll<HTMLElement>("[data-card]") ?? []),
    ].find((one) => one.dataset.card === note);
    if (card === undefined) {
      if (tries < PRESS_TRIES)
        clock.setTimeout(() => brought(note, tries + 1), PRESS_TRY_MS);
      return;
    }
    quietly(page, () => card.click());
    clock.setTimeout(() => letGo(card, 0), PRESS_TRY_MS);
  };
  const letGo = (card: HTMLElement, tries: number): void => {
    if (card.dataset.selected !== undefined)
      return quietly(page, () =>
        card.dispatchEvent(
          new page.defaultView!.KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        ),
      );
    if (tries < PRESS_TRIES)
      clock.setTimeout(() => letGo(card, tries + 1), PRESS_TRY_MS);
  };
  return (
    note: string,
    first: readonly string[],
    where: "phone" | "everywhere",
  ): void => {
    if (
      where === "phone" &&
      (page.defaultView?.innerWidth ?? PHONE_WIDEST_PX + 1) > PHONE_WIDEST_PX
    )
      return;
    pressed(first, () => brought(note, 0));
  };
};

export const sceneClient = (
  scene: Pick<Scene, "first" | "heard" | "script">,
  clock: Clock,
  page: Document,
  scope: Scope,
): SceneClient => {
  const talks = new Map<TendyId, FakeClient>();
  const talkOf = (tendy: TendyId): FakeClient => {
    const held = talks.get(tendy);
    if (held !== undefined) return held;
    const made = fakeClient({
      live: [scene.heard(tendy)],
      reachable: true,
      script: {},
      stream: [],
    });
    talks.set(tendy, made);
    return made;
  };
  const pressing = pressedOn(page, clock, scope);
  const stage: Stage = {
    show: (data) => board.show(data),
    tell: (tendy, line) => talkOf(tendy).tell(line),
    press: (names) => pressing(names, () => {}),
    bring: broughtOn(page, clock, pressing, scope),
  };
  const script = {
    "words.find": (input: { readonly texts: readonly string[] }) =>
      answered({ found: [], plain: input.texts }),
    ...scene.script(stage, clock),
  };
  const board = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [scene.first],
  });
  const call: Call = async (name, input) =>
    name in script
      ? board.call(name, input)
      : refusal("unknown", NOT_IN_THIS_PREVIEW);
  return {
    client: {
      asksAtOnce: board.asksAtOnce,
      call,
      terminal: board.terminal,
      data: board.data,
      live: (ask, signal, seen) => talkOf(ask.tendy).live(ask, signal, seen),
    },
    stage,
    breaks: board.breaks,
  };
};
