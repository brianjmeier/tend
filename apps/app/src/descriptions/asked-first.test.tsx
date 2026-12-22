import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";

import type { AskedChange, AsksFirst } from "../settings/asked-change";
import { useAskedFirst } from "./asked-first";
import { IN_THE_GARDEN, OverlaysIn } from "./place";

afterEach(cleanup);

function Held({ onAsks }: { readonly onAsks: (asks: AsksFirst) => void }) {
  const { asks, asking } = useAskedFirst("asks first");
  onAsks(asks);
  return <>{asking}</>;
}

const critical = (label: string) => async (): Promise<AskedChange> => ({
  title: `Change ${label} in Home?`,
  why: "it matters",
});

test("an ask that a newer ask replaces, and one left open when its board goes, each settle as not changed", async () => {
  const given: AsksFirst[] = [];
  const view = render(
    <OverlaysIn place={IN_THE_GARDEN}>
      <Held onAsks={(asks) => void given.push(asks)} />
    </OverlaysIn>,
  );
  const asks = given[0]!;
  const answers: string[] = [];
  const first = asks(critical("Safety")).then(
    (go) => void answers.push(`Safety ${go}`),
  );
  await act(async () => {});
  const second = asks(critical("Fallbacks")).then(
    (go) => void answers.push(`Fallbacks ${go}`),
  );
  await act(async () => {});
  const shown = view
    .getAllByRole("alertdialog")
    .map((one) => one.getAttribute("aria-label"));
  view.unmount();
  await Promise.all([first, second]);
  expect([shown, answers]).toEqual([
    ["Change Fallbacks in Home?"],
    ["Safety false", "Fallbacks false"],
  ]);
});
