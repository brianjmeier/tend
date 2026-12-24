import { useEffect, useRef } from "react";

import type { Call } from "../../../../packages/protocol/src/index";
import type { WindowFocus } from "./alerts";

const pageOpenedAtOnce = (ask: Call): string | null =>
  ask.wants.kind === "secret" && ask.wants.signIn?.opens === "atOnce"
    ? ask.wants.signIn.url
    : null;

export function SignInPages({
  asks,
  connected,
  focus,
  open,
}: {
  readonly asks: readonly Call[];
  readonly connected: boolean;
  readonly focus: WindowFocus;
  readonly open: (href: string) => void;
}) {
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!connected) {
      known.current = null;
      return;
    }
    const before = known.current;
    known.current = new Set([...(before ?? []), ...asks.map((one) => one.id)]);
    if (before === null || !focus.focused()) return;
    asks
      .filter((one) => !before.has(one.id))
      .flatMap((one) => pageOpenedAtOnce(one) ?? [])
      .forEach(open);
  }, [asks, connected, focus, open]);
  return null;
}
