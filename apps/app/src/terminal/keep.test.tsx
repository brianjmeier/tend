import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { useState } from "react";

import { TendyId } from "../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { TerminalKeep, TerminalSeat, useTerminalHosts } from "./keep";
import { QUIET_TERMINAL_OUTSIDE, TerminalPanel } from "./panel";
import { leases, OPENS, scriptedPort, type ScriptedPort } from "./test-port";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

const MOSS = TendyId.spelled("t-moss");

type Shown =
  | { readonly kind: "board" }
  | { readonly kind: "terminal"; readonly tendy: TendyId };

function Tabs({
  open,
  shown,
  ports,
}: {
  readonly open: readonly TendyId[];
  readonly shown: Shown;
  readonly ports: ReadonlyMap<TendyId, ScriptedPort>;
}) {
  const hosts = useTerminalHosts();
  const [mint] = useState(leases);
  return (
    <>
      <main>
        {shown.kind === "terminal" ? (
          <TerminalSeat hosts={hosts} tendy={shown.tendy} />
        ) : (
          <p>A board</p>
        )}
      </main>
      <TerminalKeep
        hosts={hosts}
        open={open}
        panel={(tendy) => (
          <TerminalPanel
            port={ports.get(tendy)!}
            lease={mint}
            appearance={RESTING_APPEARANCE}
            still={false}
            machine="mac"
            outside={QUIET_TERMINAL_OUTSIDE}
          />
        )}
      />
    </>
  );
}

const shownIn = (tendy: TendyId): Element | null =>
  document.querySelector(
    `main [data-terminal-host="${tendy}"] [data-terminal-state]`,
  );

describe("a terminal lasts as long as its tab", () => {
  test("switching to another tab and back keeps the same terminal: nothing closes and nothing opens again", async () => {
    const fern = scriptedPort(OPENS);
    const ports = new Map([[FERN, fern]]);
    const view = render(
      <Tabs
        open={[FERN]}
        shown={{ kind: "terminal", tendy: FERN }}
        ports={ports}
      />,
    );
    await waitFor(() =>
      expect(shownIn(FERN)?.getAttribute("data-terminal-state")).toBe("ready"),
    );
    const panel = shownIn(FERN);

    view.rerender(
      <Tabs open={[FERN]} shown={{ kind: "board" }} ports={ports} />,
    );
    expect(shownIn(FERN)).toBeNull();
    expect(
      document.querySelector(
        '[data-terminal-parking] [data-terminal-host="t-fern"]',
      ),
    ).not.toBeNull();
    view.rerender(
      <Tabs
        open={[FERN]}
        shown={{ kind: "terminal", tendy: FERN }}
        ports={ports}
      />,
    );

    expect(shownIn(FERN)).toBe(panel);
    expect(fern.calls.map((call) => call.kind)).toEqual(["open"]);
  });

  test("closing a terminal's tab closes its lease and leaves the other terminals open", async () => {
    const fern = scriptedPort(OPENS);
    const moss = scriptedPort(OPENS);
    const ports = new Map([
      [FERN, fern],
      [MOSS, moss],
    ]);
    const view = render(
      <Tabs
        open={[FERN, MOSS]}
        shown={{ kind: "terminal", tendy: MOSS }}
        ports={ports}
      />,
    );
    await waitFor(() =>
      expect([fern, moss].map((port) => port.calls.length)).toEqual([1, 1]),
    );

    view.rerender(
      <Tabs
        open={[MOSS]}
        shown={{ kind: "terminal", tendy: MOSS }}
        ports={ports}
      />,
    );

    await waitFor(() =>
      expect(fern.calls.map((call) => call.kind)).toEqual(["open", "close"]),
    );
    expect(moss.calls.map((call) => call.kind)).toEqual(["open"]);
    expect(document.querySelector('[data-terminal-host="t-fern"]')).toBeNull();
  });
});
