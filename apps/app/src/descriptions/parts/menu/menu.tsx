import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { Menu } from "../../../../../../packages/kit/src/parts/menu/menu"
import { usePlace } from "../../place"
import { Nothing, drawn } from "../drawing"
import type { Listed } from "./listed"

function Listing(listed: Listed) {
  const { Menu: Placed } = usePlace()
  if (listed.presses.length === 0) return <Nothing />
  return <Placed {...listed} />
}

export const DrawnMenu = drawn(Menu, ({ props, kept, press }) => (
  <Listing name={props.name} presses={kept(props.children, Press).map((one) => one.props)} onPress={(one) => press(one.does)()} onClose={press(props.closes)} />
))
