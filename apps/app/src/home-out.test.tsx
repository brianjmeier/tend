import "../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, waitFor } from "@testing-library/react";

import { answered, fakeClient } from "../../../packages/client/src/fake";
import { FIXTURE_NOW, fixture } from "../../../packages/view/src/fake";
import { HomeOutScreen } from "./home-out";
import { renderOnTheMac } from "../test-support/reach";

afterEach(cleanup);

test("the screen for a Home that moved is planted under the Tend mark and headed like the first page", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "machines.links": () => answered([]) },
  });
  const view = renderOnTheMac(
    <HomeOutScreen
      client={client}
      data={fixture()}
      out={{ kind: "unheard" }}
      now={FIXTURE_NOW}
      every={() => () => {}}
      settings={null}
      outside={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      onSetUp={() => {}}
      onOpen={() => {}}
    />,
  );
  const section = await waitFor(() =>
    view.getByRole("region", {
      name: view.getByRole("heading", { level: 1 }).textContent!,
    }),
  );
  const mark = section.querySelector("[data-wordmark]");
  const heading = view.getByRole("heading", { level: 1 });
  expect([
    mark?.querySelector(".sr-only")?.textContent,
    mark?.parentElement?.className.split(" ").includes("text-accent-text"),
    heading.className.split(" ").includes("text-page-heading"),
    mark === null
      ? 0
      : mark.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
  ]).toEqual(["Tend", true, true, Node.DOCUMENT_POSITION_FOLLOWING]);
});
