import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import type { Client } from "../../../../packages/client/src/index";
import { cx, Icon, type IconName } from "../kit/icons";
import {
  CARRY_SLOP,
  FOCUS_RING,
  pressClass,
  type PressKind,
} from "../kit/primitives";
import { trapTabKey } from "../kit/use-overlay-focus";
import { Sprite } from "../face/sprite";
import { HOME_NAME, type Palette } from "../../../../packages/view/src/index";
import { noticeOf } from "../outcome";
import type { PushState } from "./surface";

export const SURFACE_EVERY_MS = 5_000;

type PushTold =
  | { readonly kind: "hosted" | "fcm" | "apns"; readonly token: string }
  | { readonly kind: "off" };

const toldOf = (push: PushState): PushTold | null => {
  if (push.kind === "pending" || push.kind === "offer") return null;
  if (push.kind === "hosted" || push.kind === "fcm" || push.kind === "apns")
    return { kind: push.kind, token: push.token };
  return { kind: "off" };
};

export const usePushTold = (
  client: Client,
  up: boolean,
  push: PushState | null,
  key: () => Promise<string>,
) => {
  const [failure, setFailure] = useState<string | null>();
  const registration = useRef<Promise<string | null> | null>(null);
  const wanted = push === null ? null : toldOf(push);
  const kind = wanted?.kind;
  const token = wanted !== null && wanted.kind !== "off" ? wanted.token : null;
  useEffect(() => {
    setFailure(token === null ? null : undefined);
    if (!up || kind === undefined) return;
    let current = true;
    const register = async () => {
      const body =
        token === null || kind === "off"
          ? ({ kind: "off" } as const)
          : { kind, token, key: await key() };
      if (!current) return null;
      return noticeOf(await client.call("phone.push", body));
    };
    const result = register().catch(
      () => "Could not update alerts on the computer.",
    );
    registration.current = result;
    void result.then((why) => {
      if (current) setFailure(why);
    });
    return () => {
      current = false;
      registration.current = null;
    };
  }, [client, up, kind, token, key]);
  return { failure, registration };
};

export type SheetPressShown = {
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  readonly kind: PressKind;
  readonly onPress: () => void;
};

function SheetPress({ press }: { readonly press: SheetPressShown }) {
  return (
    <button
      type="button"
      className={cx(pressClass(press.kind), "phone:justify-center")}
      onClick={press.onPress}
    >
      <Icon name={press.icon} size={14} />
      {press.label}
    </button>
  );
}

export function SheetPresses({
  presses,
}: {
  readonly presses: readonly SheetPressShown[];
}) {
  const leading = presses.filter((press) => press.kind === "primary");
  const rest = presses.filter((press) => press.kind !== "primary");
  return (
    <div className="flex flex-wrap gap-2 phone:flex-col phone:pt-1">
      {leading.map((press) => (
        <SheetPress key={press.key} press={press} />
      ))}
      <div className="contents phone:grid phone:auto-cols-fr phone:grid-flow-col phone:gap-2">
        {rest.map((press) => (
          <SheetPress key={press.key} press={press} />
        ))}
      </div>
    </div>
  );
}

export function BottomSheet({
  title,
  onDismiss,
  children,
}: {
  readonly title: string;
  readonly onDismiss: (() => void) | null;
  readonly children: ReactNode;
}) {
  const sheet = useRef<HTMLElement | null>(null);
  const heading = useId();
  useEffect(() => {
    const held = sheet.current;
    if (held === null) return;
    const before = held.ownerDocument.activeElement;
    held.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const keyed = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Tab") return trapTabKey(event, event.currentTarget);
    if (event.key !== "Escape" || onDismiss === null) return;
    event.stopPropagation();
    onDismiss();
  };
  const scrimPressed = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget && onDismiss !== null) onDismiss();
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-4 pb-[max(var(--safe-area-inset-bottom),16px)] sm:items-center touch:sheet-viewport"
      onClick={scrimPressed}
    >
      <section
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        tabIndex={-1}
        data-phone-offer=""
        onKeyDown={keyed}
        className="flex max-h-full w-full max-w-md flex-col gap-3 overflow-y-auto rounded-card border border-line-strong p-5 text-ink floating outline-none touch:bottom-sheet touch:gap-4 touch:border-x-0 touch:border-b-0 touch:pt-6 touch:[--sheet-padding:20px] tablet:max-w-md"
      >
        <h2
          id={heading}
          className="m-0 text-row-title font-semibold touch:text-pane-title"
        >
          {title}
        </h2>
        {children}
      </section>
    </div>
  );
}

type Dragging = {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly from: Offset;
  readonly room: Room;
  moved: boolean;
};

type Offset = { readonly x: number; readonly y: number };

type Room = {
  readonly left: number;
  readonly right: number;
  readonly up: number;
  readonly down: number;
};

const NOT_MOVED: Offset = { x: 0, y: 0 };

const within = (value: number, least: number, most: number): number =>
  Math.min(Math.max(value, least), most);

const roomOf = (bubble: HTMLElement): Room => {
  const box = bubble.getBoundingClientRect();
  const page = bubble.ownerDocument.documentElement;
  return {
    left: -box.left,
    right: page.clientWidth - box.right,
    up: -box.top,
    down: page.clientHeight - box.bottom,
  };
};

const EDGE = 16;

const atEdge = (bubble: HTMLElement, at: Offset): Offset => {
  const box = bubble.getBoundingClientRect();
  const width = bubble.ownerDocument.documentElement.clientWidth;
  const nearLeft = box.left + box.width / 2 < width / 2;
  return {
    x: at.x + (nearLeft ? EDGE - box.left : width - EDGE - box.right),
    y: at.y,
  };
};

export const pinnedPalette = (name: string): Palette =>
  name === HOME_NAME ? "home" : "role-1";

const STEPS_ASIDE =
  "[:root:has([aria-modal=true],textarea:focus,input:focus)_&]:hidden";

export function TendyBubble({
  name,
  onOpen,
}: {
  readonly name: string;
  readonly onOpen: () => void;
}) {
  const [offset, setOffset] = useState<Offset>(NOT_MOVED);
  const [carried, setCarried] = useState(false);
  const dragging = useRef<Dragging | null>(null);
  const wasDragged = useRef(false);
  const down = (event: PointerEvent<HTMLButtonElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    wasDragged.current = false;
    dragging.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: offset,
      room: roomOf(event.currentTarget),
      moved: false,
    };
  };
  const move = (event: PointerEvent<HTMLButtonElement>): void => {
    const drag = dragging.current;
    if (drag === null || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < CARRY_SLOP) return;
    drag.moved = true;
    setCarried(true);
    setOffset({
      x: drag.from.x + within(dx, drag.room.left, drag.room.right),
      y: drag.from.y + within(dy, drag.room.up, drag.room.down),
    });
  };
  const up = (event: PointerEvent<HTMLButtonElement>): void => {
    const drag = dragging.current;
    wasDragged.current = drag !== null && drag.moved;
    dragging.current = null;
    if (!wasDragged.current) return;
    setCarried(false);
    setOffset(atEdge(event.currentTarget, offset));
  };
  const pressed = (): void => {
    if (wasDragged.current) {
      wasDragged.current = false;
      return;
    }
    onOpen();
  };
  return (
    <button
      type="button"
      data-tendy-bubble=""
      aria-label={`Open ${name}`}
      title={`Open ${name}`}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      className={cx(
        "fixed top-1/2 right-[max(var(--safe-area-inset-right),16px)] z-40 flex size-14 touch-none items-center justify-center rounded-full border border-line text-ink floating select-none",
        carried
          ? ""
          : "motion-safe:transition-transform motion-safe:duration-(--duration-glide)",
        STEPS_ASIDE,
        FOCUS_RING,
      )}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={pressed}
    >
      <Sprite
        palette={pinnedPalette(name)}
        pose="quiet"
        size="asker"
        ahead={null}
      />
    </button>
  );
}
