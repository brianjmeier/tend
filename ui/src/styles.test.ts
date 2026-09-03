/**
 * The stylesheet's own promises, read as text.
 *
 * A string gate cannot see a rendered pixel, so this file holds only the
 * rules a browser pass proved and a future edit could silently undo: what
 * the drawn box of a control is, and what it may cost the layout around it.
 * Everything here was measured in a real browser first — `elementFromPoint`
 * at the drawn corners, and the chip's clamped width — and is pinned here so
 * it stays measured.
 */

import { describe, expect, test } from "bun:test"

import { declaration, rule } from "./stylesheet-reading"

describe("the drawn box is the target", () => {
  /* The card is drawn as one tile and reads as one button. Before this, the
     take-over button stopped at the text — 13px of drawn card above and
     below it, 19px to its left, all of it dead to a click. */
  test("the take-over target reaches the card's whole drawn box", () => {
    expect(declaration(".session-card", "position")).toBe("relative")
    expect(declaration(".session-card__open::before", "position")).toBe(
      "absolute",
    )
    expect(declaration(".session-card__open::before", "inset")).toBe("0")
  })

  test("everything else on the card rides above that reach", () => {
    expect(
      declaration(".session-card > :not(.session-card__open)", "z-index"),
    ).toBe("1")
    expect(
      declaration(".session-card > :not(.session-card__open)", "position"),
    ).toBe("relative")
  })

  /* Both text controls wear the same box, and the box is on the element that
     answers the click — no wrapper draws a pill bigger than its button. */
  test("a CTA and a link out carry their own padding", () => {
    for (const selector of [".action-button", ".quiet-link"]) {
      expect(declaration(selector, "display")).toBe("inline-flex")
      expect(declaration(selector, "padding")).toBe("7px 16px")
      expect(declaration(selector, "min-height")).toBe("34px")
    }
  })
})

describe("the chat composer", () => {
  test("grows with wrapped text through six lines, then scrolls", () => {
    expect(declaration(".chat-composer__input", "field-sizing")).toBe(
      "content",
    )
    expect(declaration(".chat-composer__input", "max-height")).toBe(
      "calc(9em + 4px)",
    )
    expect(declaration(".chat-composer__input", "overflow-y")).toBe("auto")
  })
})

describe("a context desk fits beneath the app bar", () => {
  /* A desk may place Conversation below its own PR or ticket furniture, so
     the chat panel is not the stage's direct child. Its stage still spends
     the board scroll box — never the full viewport hidden behind the bar. */
  test("uses the board's available height instead of the viewport", () => {
    expect(declaration(".stage--desk", "height")).toBe("100%")
  })
})

describe("quiet lifecycle and archive marks", () => {
  test("an idle agent is a dot, never a circled completion check", () => {
    expect(rule(".session-card__liveness--settled")).not.toContain("border")
    expect(rule(".session-card__liveness--settled::before")).toContain(
      "rounded-full",
    )
    expect(declaration(".session-card__liveness--settled::before", "content")).toBe(
      '""',
    )
  })

  test("archive rows group with whitespace instead of dashed boxes", () => {
    expect(rule(".archived-sessions__body li")).not.toContain("border")
  })
})

describe("a chip is a glance token", () => {
  /* An authored chip can be a whole CI check name; it truncates rather than
     setting the width of the card it sits on. */
  /* 140px was measured in the browser: "adr approval gate" needs 129px to
     print whole, DOCKER-BUILD-APPS-AND-PUSH needs 193px and still yields. */
  test("clamps its width and ends in an ellipsis", () => {
    expect(declaration(".tend-chip", "max-width")).toBe("140px")
    expect(declaration(".tend-chip", "overflow")).toBe("hidden")
    expect(declaration(".tend-chip", "text-overflow")).toBe("ellipsis")
    expect(declaration(".tend-chip", "white-space")).toBe("nowrap")
  })

  test("gives the clamp room by keeping its tracking tight", () => {
    expect(declaration(".tend-chip", "letter-spacing")).toBe("0.08em")
  })

  /* Every context's list is the one grid: tiles at least 440px wide that
     fill the list's own width — one column in a board column, two or three
     on a wide stage — so a list never stretches its rows across a stage. */
  test("the list packs tiles against its own width, never the window's", () => {
    expect(rule(".session-grid, .card-stack__items")).toContain(
      "grid-cols-[repeat(auto-fill,minmax(min(440px,100%),1fr))]",
    )
    /* The folder body shares the law rather than restating it. */
    expect(rule(".card-stack__items")).not.toContain("grid-cols")
  })

  /* A list dealt inside a stack (prs: a plate of sessions under a section
     title) spans the stack's row; otherwise the stack hands the plate one
     440px track and the list inside it never tiles past one column. */
  test("a list inside a stack takes the whole row, and tiles itself", () => {
    expect(rule(".card-stack__item:has(> .card-stack__press > .session-grid)")).toContain(
      "col-span-full",
    )
  })

  /* A folder is one frame: the holder's card lists what it holds in its own
     foot, and the summary's own border gives way to the folder's — never a
     box in a box, never a spine or a sheet beside the card. */
  test("a folder is one frame, and its rows step in by depth", () => {
    expect(rule(".disclosure")).toContain("rounded-card border border-card-border bg-card-bg")
    expect(declaration(".disclosure > :first-child", "border-color")).toBe("transparent")
    expect(declaration(".disclosure[data-open=\"true\"] .disclosure__chevron", "transform")).toBe(
      "rotate(90deg)",
    )
    expect(declaration(".session-row", "padding-left")).toBe(
      "calc(10px + var(--row-depth, 0) * 14px)",
    )
    /* Folded, the rows really go: the grid rule would otherwise outrank the
       `hidden` attribute (an author display beats the UA's [hidden]). */
    expect(declaration(".disclosure__rows[hidden]", "display")).toBe("none")
    /* A tile stretches to its grid row; its lines pack at the top so a short
       card beside a tall holder never spreads apart (live, 2026-09-02). */
    expect(rule(".session-card")).toContain("content-start")
    expect(rule(".session-grid, .card-stack__items")).toContain("items-start")
    expect(rule(".session-row__actions")).toContain("opacity-0")
    expect(
      rule(".session-row:hover .session-row__actions,\n.session-row:focus-within .session-row__actions"),
    ).toContain("opacity-100")
  })

  /* The rail keeps a row to its dot and name: the hand, the fact, the quiet
     actions and the tree's verb wait on the stage like the rest of a card. */
  test("the rail folds a row and a folder's verb away", () => {
    const hidden = rule(
      [
        ".board-scroll--focus .context-board .session-card__side",
        ".board-scroll--focus .context-board .session-card__trailing",
        ".board-scroll--focus .context-board .session-card__chips",
        ".board-scroll--focus .context-board .session-card .tend-chip",
        ".board-scroll--focus .context-board .session-card .chip-row",
        ".board-scroll--focus .context-board .session-card__agent-status",
        ".board-scroll--focus .context-board .session-card__context-status",
        ".board-scroll--focus .context-board .session-card__liveness",
        ".board-scroll--focus .context-board .session-row__hand",
        ".board-scroll--focus .context-board .session-row__fact",
        ".board-scroll--focus .context-board .session-row__actions",
        ".board-scroll--focus .context-board .disclosure__verb",
      ].join(",\n"),
    )
    expect(hidden).toContain("hidden")
  })

  /* A row of chips is one line: a second row would push every card under it
     down the column. What did not fit waits behind the row's +N. */
  test("a row of them never wraps to a second line", () => {
    expect(declaration(".tend-chip-row", "flex-wrap")).toBe("nowrap")
    expect(declaration(".tend-chip-row", "overflow")).toBe("hidden")
    expect(declaration(".session-card__chips", "flex-wrap")).toBe("nowrap")
  })

  /* The measuring pass asks the chips how wide they want to be; flex must
     not answer by squeezing them into the room the row already has. */
  test("lets the chips state their own width while the row measures", () => {
    expect(declaration(".tend-chip-row--measuring .tend-chip", "flex")).toBe(
      "0 0 auto",
    )
  })

  /* A column scrolls its interior, so the revealed list is placed against
     the viewport — inside the card it would be cut off at the column's
     edge. */
  test("the revealed overflow list escapes the column that scrolls", () => {
    expect(declaration(".tend-chip-overflow", "position")).toBe("fixed")
    expect(declaration(".tend-chip-overflow", "z-index")).toBe("var(--z-menu)")
  })
})

describe("a region closed into its title bar", () => {
  test("glides between nothing and its measured height", () => {
    expect(declaration(".context-region__fold-slot", "height")).toBe("0")
    expect(declaration(".context-region__fold-slot", "overflow")).toBe("hidden")
    expect(
      declaration(
        ".context-region:not(.context-region--collapsed) > .context-region__fold-slot",
        "height",
      ),
    ).toBe("var(--region-height, auto)")
  })

  /* Two things fold on this board and they fold as one: the same slot
     grammar, the same duration token, so a future edit cannot leave a region
     and a stack of cards gliding at two different speeds. */
  test("folds for exactly as long as a stack of cards does", () => {
    for (const slot of [".context-region__fold-slot", ".card-stack__body-slot"]) {
      expect(declaration(slot, "transition")).toContain("var(--fold-duration)")
    }
    expect(declaration(":root", "--fold-duration")).toBe("340ms")
  })

  /* The gap under the title bar is inside the thing that collapses, which is
     why a closed region needs no override rule to take it back. */
  test("keeps its header gap inside the collapsing slot", () => {
    expect(declaration(".context-region__fold-body", "padding-top")).toBe("12px")
    expect(() => declaration(".context-region__header", "margin-bottom")).toThrow()
  })
})

describe("a column's title bar holds one line", () => {
  /* "Toolwrights" broke to "Toolwright / s" in a narrow column. A name is a
     name: it shortens, it never breaks. */
  test("the name shortens instead of breaking mid-word", () => {
    expect(declaration(".context-region h2", "white-space")).toBe("nowrap")
    expect(declaration(".context-region h2", "overflow")).toBe("hidden")
    expect(declaration(".context-region h2", "text-overflow")).toBe("ellipsis")
  })

  /* And the count is what pays for it: the deficit lands there first, all
     of it, before the name is asked for a pixel. */
  test("the count yields the header's width before the name does", () => {
    expect(declaration(".context-region__count", "overflow")).toBe("hidden")
    expect(declaration(".context-region__count", "text-overflow")).toBe(
      "ellipsis",
    )
    expect(declaration(".context-region__count", "font-variant-numeric")).toBe(
      "tabular-nums",
    )
  })

  /* The ranking only exists because the name and the count are siblings of
     the pin and the caret rather than a block beside them — a wrapper with
     a box of its own would rank the pair against the pin as one item, and
     the count would keep a slice of the bar while the name shortened. */
  test("the name and the count are items on the bar, not a block on it", () => {
    expect(declaration(".context-region__title", "display")).toBe("contents")
  })

  /* The name's floor: what it keeps whatever else is on the bar. */
  test("the name keeps a name's worth of width", () => {
    expect(declaration(".context-region__title-line", "min-width")).toBe("96px")
    expect(
      declaration(".context-region--stub .context-region__title-line", "min-width"),
    ).toBe("0")
  })

  /* An empty + slot used to spend 14px of the line on air, which is what
     put "Workers" into an ellipsis on a crowded board. */
  test("an empty action slot costs the line nothing", () => {
    expect(declaration(".context-region__title-actions:empty", "display")).toBe(
      "none",
    )
  })

  /* A view may portal a whole action row into the title bar. On the Board's
     wide bars it rides beside the name; in the rail's drawer it crushed the
     name to zero width and spilled out of the header (live-observed
     2026-08-31). The rail gives the row a line of its own under the title
     bar instead, wrapped within the rail and costing nothing when empty. */
  test("in the rail the view's action row takes a line of its own", () => {
    expect(declaration(".context-region__actions-row", "flex-wrap")).toBe(
      "wrap",
    )
    expect(
      declaration(".context-region__actions-row:empty", "display"),
    ).toBe("none")
    expect(
      declaration(".context-region__actions-row *", "max-width"),
    ).toBe("100%")
  })
})

describe("a stub column", () => {
  /* An unreachable machine with nothing running costs a name's width, not a
     column's — and it is `flex-none`, so the row's growth never gives it
     back what it just handed over. 200px is the width at which the longest
     working name ("PR Babysitters") prints whole beside its caret. */
  test("stands at a name's width and never grows", () => {
    expect(declaration(".context-region--stub", "width")).toBe("200px")
  })
})
