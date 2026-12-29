import { expect, test } from "bun:test";
import { render } from "@testing-library/react";
import { useState } from "react";

import { NoticePlace, NoticesElsewhere, NoticesIn } from "./notice-place";
import { ScreenContext } from "./screen/on-screen";
import { DESKTOP, type Screen } from "./screen/screen";

const TABLET: Screen = { kind: "tablet", layout: "one" };

let drawn = 0;

function Notice() {
  const [number] = useState(() => (drawn += 1));
  return <p data-notice="">{number}</p>;
}

type Shown = {
  readonly screen: Screen;
  readonly boxes: readonly ("first" | "second")[];
  readonly elsewhere: boolean;
  readonly narrow?: boolean;
};

const screenOf = ({ screen, boxes, elsewhere, narrow = false }: Shown) => (
  <ScreenContext.Provider value={screen}>
    <NoticesIn notices={<Notice />} narrow={narrow}>
      <NoticePlace stands="over the page" className="page" />
      <NoticesElsewhere when={elsewhere} above={null}>
        {boxes.map((one) => (
          <NoticePlace
            key={one}
            stands="beside a message box"
            className={one}
          />
        ))}
      </NoticesElsewhere>
    </NoticesIn>
  </ScreenContext.Provider>
);

test("on touch and in narrow windows notices stand beside the message box drawn last, else over the page, and no move draws them anew", () => {
  const view = render(
    screenOf({ screen: TABLET, boxes: [], elsewhere: false }),
  );
  const first = view.container.querySelector("[data-notice]");
  const stood = () => {
    const all = [...view.container.querySelectorAll("[data-notice]")];
    return [
      all[0]!.closest("[data-notice-place]")!.className.split(" ").at(-1),
      all.length === 1 && all[0] === first,
      view.container.querySelectorAll("[data-notice-place]").length,
    ];
  };
  const seen = [stood()];
  for (const shown of [
    { screen: TABLET, boxes: ["first"], elsewhere: false },
    { screen: TABLET, boxes: ["first", "second"], elsewhere: false },
    { screen: DESKTOP, boxes: ["first", "second"], elsewhere: false },
    {
      screen: DESKTOP,
      boxes: ["first", "second"],
      elsewhere: false,
      narrow: true,
    },
    { screen: DESKTOP, boxes: ["first", "second"], elsewhere: false },
    { screen: TABLET, boxes: ["first", "second"], elsewhere: false },
    { screen: TABLET, boxes: ["first"], elsewhere: false },
    { screen: TABLET, boxes: ["first"], elsewhere: true },
    { screen: DESKTOP, boxes: ["first"], elsewhere: true },
    { screen: TABLET, boxes: [], elsewhere: false },
  ] as const) {
    view.rerender(screenOf(shown));
    seen.push(stood());
  }
  expect(seen).toEqual([
    ["page", true, 1],
    ["first", true, 2],
    ["second", true, 3],
    ["page", true, 1],
    ["second", true, 3],
    ["page", true, 1],
    ["second", true, 3],
    ["first", true, 2],
    ["page", true, 2],
    ["page", true, 1],
    ["page", true, 1],
  ]);
});
