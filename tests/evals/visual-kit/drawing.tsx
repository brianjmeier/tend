import type { Call } from "../../../packages/protocol/src/index";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../../../apps/app/src/design-system.css";
import { browserScroll } from "../../../apps/app/src/browser-window";
import { Surface } from "../../../apps/app/src/descriptions/description";
import { pressingPorts } from "../../../apps/app/test-support/descriptions/seen";

const ports = pressingPorts(() => {});
const root = createRoot(document.querySelector("main")!);
Object.assign(window, {
  draw(input: string | Call) {
    const live = ports.live;
    const ask =
      typeof input === "string" ? null : { ...input, from: live.here };
    flushSync(() =>
      root.render(
        <Surface
          text={
            typeof input === "string"
              ? input
              : `root = Stack("stack", [Decision(${JSON.stringify(input.id)}, [])])`
          }
          ports={{
            ...ports,
            live:
              ask === null
                ? live
                : {
                    ...live,
                    now: Date.parse(ask.raisedAt),
                    data: { ...live.data, asks: [ask] },
                  },
            window: { ...ports.window, scroll: browserScroll },
          }}
        />,
      ),
    );
  },
});
