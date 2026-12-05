import { Title } from "../../../../../../packages/kit/src/parts/title/title"
import { cx } from "../../../kit/icons"
import { drawn, HEADING_VOICE, useNextLevel } from "../drawing"

function TitleWords({ words }: { readonly words: string }) {
  const Heading = useNextLevel()
  return <Heading className={cx("m-0 font-semibold text-ink", HEADING_VOICE[Heading])}>{words}</Heading>
}

export const DrawnTitle = drawn(Title, ({ props }) => <TitleWords words={props.words} />)
