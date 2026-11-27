import { GroupedMenu } from "../../../../../../packages/kit/src/parts/groupedmenu/groupedmenu"
import { MenuCheck } from "../../../../../../packages/kit/src/parts/menucheck/menucheck"
import { MenuGroup } from "../../../../../../packages/kit/src/parts/menugroup/menugroup"
import { MenuNote } from "../../../../../../packages/kit/src/parts/menunote/menunote"
import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { drawn, type Given } from "../drawing"
import { Listing } from "../menu/menu"
import type { Entry, Row } from "../menu/listed"

type Keeps = Given<(typeof GroupedMenu)["props"]>["kept"]

const rowsOf = (kept: Keeps, children: readonly unknown[]): readonly Row[] =>
  children.flatMap((child): readonly Row[] => [
    ...kept([child], Press).map((one): Row => ({ kind: "press", glyph: one.props.glyph, press: one.press("does") })),
    ...kept([child], MenuCheck).map((one): Row => ({ kind: "check", glyph: one.props.glyph, checked: one.props.checked, flip: one.set("does") })),
    ...kept([child], MenuNote).map((one): Row => ({ kind: "note", words: one.props.words })),
  ])

const entriesOf = (kept: Keeps, children: readonly unknown[]): readonly Entry[] =>
  children.flatMap((child): readonly Entry[] => [...rowsOf(kept, [child]), ...kept([child], MenuGroup).map((one): Entry => ({ kind: "group", name: one.props.name, rows: rowsOf(kept, one.props.children) }))])

export const DrawnGroupedMenu = drawn(GroupedMenu, ({ props, kept, press }) => <Listing name={props.name} rows={entriesOf(kept, props.children)} close={press("closes")} />)
