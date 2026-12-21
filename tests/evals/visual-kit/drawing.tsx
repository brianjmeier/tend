import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "../../../apps/app/src/design-system.css";
import { browserScroll } from "../../../apps/app/src/browser-window";
import { Surface } from "../../../apps/app/src/descriptions/description";
import { pressingPorts } from "../../../apps/app/test-support/descriptions/seen";

const ports = pressingPorts(() => {});
const root = createRoot(document.querySelector("main")!);
Object.assign(window, {
  draw(text: string) {
    flushSync(() =>
      root.render(
        <Surface
          text={text}
          ports={{
            ...ports,
            window: { ...ports.window, scroll: browserScroll },
          }}
        />,
      ),
    );
  },
});
