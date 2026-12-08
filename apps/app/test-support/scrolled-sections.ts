import type { FakeScroll } from "./scroll"

export const revealedSections = (scroll: FakeScroll): readonly string[] => scroll.revealed.splice(0).map((one) => one.element.getAttribute("data-settings-section") ?? "")
