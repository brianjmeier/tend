import { Title } from "../../../../../../packages/kit/src/parts/title/title"
import { drawn } from "../drawing"

export function TitleWords({ words }: { readonly words: string }) {
  return <h2 className="m-0 text-page-heading font-semibold text-ink">{words}</h2>
}

export const DrawnTitle = drawn(Title, ({ props }) => <TitleWords words={props.words} />)
