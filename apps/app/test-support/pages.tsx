import type { ReactNode } from "react";

import type { Call } from "../../../packages/client/src/index";
import {
  answered,
  failed,
  type Frame,
} from "../../../packages/client/src/fake";
import { formatOf, type PageAsked } from "../../../packages/protocol/src/index";
import type { FixtureBody } from "../../../packages/view/src/fake";
import type { DrawnPage } from "../../../packages/view/src/index";
import { PagesContext, usePageBook } from "../src/pages/context";
import { WHOLE_PAGES } from "../src/pages/book";

export const answersBodies =
  (bodies: readonly FixtureBody[]) =>
  (asked: PageAsked): Frame => {
    const held = bodies.find(
      (one) => one.tendy === asked.tendy && one.page === asked.page,
    );
    return held === undefined
      ? failed(
          404,
          "unknown",
          `${asked.tendy} does not show a page "${asked.page}" now`,
        )
      : answered({ revision: held.revision, body: held.body });
  };

export const namedBy = (bodies: readonly FixtureBody[]): readonly DrawnPage[] =>
  bodies.map(({ tendy, page, revision, body }) => ({
    tendy,
    page,
    format: formatOf(body),
    revision,
  }));

export function PagesGiven({
  call,
  named,
  children,
}: {
  readonly call: Call;
  readonly named: readonly DrawnPage[];
  readonly children: ReactNode;
}) {
  return (
    <PagesContext.Provider value={usePageBook(call, WHOLE_PAGES, named)}>
      {children}
    </PagesContext.Provider>
  );
}
