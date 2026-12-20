import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import type { TendyId } from "../../../../packages/protocol/src/index";

export type TerminalHosts = {
  readonly hostOf: (tendy: TendyId) => HTMLDivElement;
  readonly keepOnly: (open: readonly TendyId[]) => void;
  readonly parking: { current: HTMLDivElement | null };
};

const HOST_CLASS = "flex min-h-0 flex-1 flex-col";

const terminalHosts = (): TerminalHosts => {
  const hosts = new Map<TendyId, HTMLDivElement>();
  const parking: { current: HTMLDivElement | null } = { current: null };
  const hostOf = (tendy: TendyId): HTMLDivElement => {
    const held = hosts.get(tendy);
    if (held !== undefined) return held;
    const made = document.createElement("div");
    made.className = HOST_CLASS;
    made.dataset.terminalHost = tendy;
    hosts.set(tendy, made);
    return made;
  };
  const keepOnly = (open: readonly TendyId[]): void => {
    const gone = [...hosts].filter(([tendy]) => !open.includes(tendy));
    gone.forEach(([tendy, host]) => {
      host.remove();
      hosts.delete(tendy);
    });
  };
  return { hostOf, keepOnly, parking };
};

export const useTerminalHosts = (): TerminalHosts => useState(terminalHosts)[0];

export const TERMINAL_SEATED = "tend:terminal-seated";

export function TerminalSeat({
  hosts,
  tendy,
}: {
  readonly hosts: TerminalHosts;
  readonly tendy: TendyId;
}) {
  const seat = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const here = seat.current;
    const host = hosts.hostOf(tendy);
    if (here === null) return;
    here.append(host);
    const SeatedEvent = host.ownerDocument.defaultView?.Event ?? Event;
    host.dispatchEvent(new SeatedEvent(TERMINAL_SEATED));
    return () => {
      if (host.parentElement === here) hosts.parking.current?.append(host);
    };
  }, [hosts, tendy]);
  return (
    <div
      ref={seat}
      className="flex min-h-0 flex-1 flex-col"
      data-terminal-seat={tendy}
    />
  );
}

export function TerminalKeep({
  hosts,
  open,
  panel,
}: {
  readonly hosts: TerminalHosts;
  readonly open: readonly TendyId[];
  readonly panel: (tendy: TendyId) => ReactNode;
}) {
  const { parking } = hosts;
  useLayoutEffect(() => {
    for (const tendy of open) {
      const host = hosts.hostOf(tendy);
      if (host.parentElement === null) parking.current?.append(host);
    }
  }, [hosts, open, parking]);
  useEffect(() => hosts.keepOnly(open), [hosts, open]);
  return (
    <div
      ref={(element) => {
        parking.current = element;
      }}
      hidden
      data-terminal-parking=""
    >
      {open.map((tendy) => (
        <Portal key={tendy} host={hosts.hostOf(tendy)}>
          {panel(tendy)}
        </Portal>
      ))}
    </div>
  );
}

function Portal({
  host,
  children,
}: {
  readonly host: HTMLDivElement;
  readonly children: ReactNode;
}) {
  return createPortal(children, host);
}
