import { Title } from "../../../../../../packages/kit/src/parts/title/title";
import { drawn, useInColumn } from "../drawing";

function TitleWords({ words }: { readonly words: string }) {
  if (useInColumn())
    return (
      <h5 className="m-0 text-row-title font-semibold text-ink">{words}</h5>
    );
  return (
    <h2 className="m-0 text-page-heading font-semibold text-ink">{words}</h2>
  );
}

export const DrawnTitle = drawn(Title, ({ props }) => (
  <TitleWords words={props.words} />
));
