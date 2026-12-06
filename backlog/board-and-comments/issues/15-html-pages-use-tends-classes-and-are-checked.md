ID: BOARD-15
Status: done
Landed: 49453a5916
Type: improvement
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A page in HTML uses Tend's classes and tokens, and is checked for it

**Why**: Brian, 4 Dec: "we need to tell agent to use and verify they use the correct styling classes when using custom html so we are always on style and theme."

**What**: `board.page` and `board.scripted` tell an agent the classes and tokens it may use, from the design system, and refuse a page that styles outside them, naming the offending lines and the class to use. The refusal is the check; the agent does not have to remember to verify.

**How**: Today `page-look.ts:33-35` (`PAGE_COLOURS`, `PAGE_BOUNDS`) allows only four tone classes and a few `var(--…)` colours, refuses written-out colours, and says nothing of type, spacing or layout. Agents are never told of `apps/app/src/design-system.css`. Grow the one list from the design system (one source, not a copy) and extend the refusal to inline sizes, fonts and unknown classes. Per AGENTS.md "What a Tendy reads", the words live in the tool's description and its refusal, not in a skill.

**How it is proved**: A page with an off-theme style is refused with the fix named; the standup and the Roles pages pass after redrawing.

## Comments

2026-12-05, Builder's leans:

- The SDK may not lose an export, so `PAGE_COLOURS` stays the colour rule and a second rule, `PAGE_TYPE` (SDK interface 16), says the type and the classes. Both page tools carry it, and a refusal ends with the rules its findings broke.
- The one list stays in `packages/protocol/src/page-look.ts`: `PAGE_TYPES` (prose, meta, heading, subheading) and `PAGE_FONTS` (sans, mono) join the tones and inks, and the app maps each to its design-system token as it already did for colours, so the page's own headings and code now read `var(--meta)` and the rest too. `quiet` is now a named class, `QUIET_CLASS`.
- "Inline sizes" is read as type: a font-size, font-family or `font` in a style attribute or a `<style>` element passes only as one of Tend's variables or `inherit`. Spacing and layout (padding, grid, widths) stay the page's own: refusing them would refuse most diagrams, and nothing observed asks for it.
- A class passes when it is a tone, `quiet`, or one the page's own `<style>` defines, wherever that `<style>` stands. Classes a script sets are not read. SVG presentation attributes for type (`font-size="11"`) are not checked.
- Every finding names its line; a refusal lists the first three in page order.
- The standup and the Roles pages live in the installed app's data, which a Builder does not touch; redrawing them is for after the install.

2026-12-05, landed:

- Subtracted: the tone classes and ink variables are no longer exports of their own; they are words inside the colour rule, from the one list in `packages/protocol/src/page-look.ts`.
- Added: `PAGE_TYPE` (SDK interface 16), the type and class rule both page tools carry; type and font words (`PAGE_TYPES`, `PAGE_FONTS`) and `QUIET_CLASS` in the one list, mapped by the app to design-system tokens; a check that refuses a font-size, font-family or `font` that is not one of Tend's variables or `inherit`, and a class that is not a tone, `quiet` or the page's own, each at its line, with the rules the findings broke.
- Proved: the page-check, page-look and board toolkit tests (an off-theme page refused with the fix named; a property named like an object member never throws), and the whole suite green on the rebased head (check-types, check-deps, `bun run test`: 13743 pass, 0 fail). The standup and Roles pages are redrawn after the install.
