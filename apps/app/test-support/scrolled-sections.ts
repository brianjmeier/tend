import type { FakeScroll } from "./scroll";

export const revealedSections = (scroll: FakeScroll): readonly string[] =>
  scroll.revealed.splice(0).flatMap(({ element }) => {
    const section = element.getAttribute("data-settings-section");
    return section === null ? [] : [section];
  });
