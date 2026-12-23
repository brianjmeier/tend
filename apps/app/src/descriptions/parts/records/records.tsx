import { Item } from "../../../../../../packages/kit/src/parts/item/item";
import { Press } from "../../../../../../packages/kit/src/parts/press/press";
import { Records } from "../../../../../../packages/kit/src/parts/records/records";
import { RecordLine, Records as RecordsFace } from "../../../kit/records";
import { drawn } from "../drawing";
import { PressButton } from "../../../kit/press-button";
import { describedMark } from "../sourcemark/sourcemark";
import { Linked } from "../../../transcript/markdown";

const NOTHING_HERE = "Nothing here.";

export const DrawnItem = drawn(Item, ({ props, held }) => (
  <span className="inline-flex flex-wrap items-center gap-2">
    {held(props.children)}
  </span>
));

export const DrawnRecords = drawn(Records, ({ props, kept }) => (
  <RecordsFace
    name={props.name}
    mark={null}
    head={kept(props.children, Press).map((one, at) => (
      <PressButton
        key={at}
        look="plain"
        glyph={one.props.glyph}
        tells={one.press("does")}
      />
    ))}
    rows={kept(props.children, Item).map((one, at) => (
      <RecordLine
        key={at}
        busy={false}
        marks={{}}
        title={<Linked text={one.props.title} />}
        from={one.props.from === "" ? null : describedMark(one.props.from)}
        facts={null}
        ends={one.props.children.length === 0 ? null : one.drawn}
        under={null}
      />
    ))}
    empty={NOTHING_HERE}
  />
));
