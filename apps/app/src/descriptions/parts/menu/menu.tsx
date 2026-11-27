import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { Menu } from "../../../../../../packages/kit/src/parts/menu/menu"
import { usePlace } from "../../place"
import { Nothing, drawn } from "../drawing"
import type { Listed } from "./listed"

export function Listing(listed: Listed) {
  const { Menu: Placed } = usePlace()
  if (listed.rows.length === 0) return <Nothing />
  return <Placed {...listed} />
}

export const DrawnMenu = drawn(Menu, ({ props, kept, press }) => (
  <Listing name={props.name} rows={kept(props.children, Press).map((one) => ({ kind: "press", glyph: one.props.glyph, press: one.press("does") }))} close={press("closes")} />
))
