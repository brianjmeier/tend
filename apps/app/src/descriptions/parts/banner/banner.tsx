import {
  Banner,
  type BANNER_KINDS,
} from "../../../../../../packages/kit/src/parts/banner/banner";
import { Icon, type IconName } from "../../../kit/icons";
import { drawn } from "../drawing";
import { Linked } from "../../../transcript/markdown";

const GLYPH: Readonly<Record<(typeof BANNER_KINDS)[number], IconName>> = {
  reach: "machine",
  limit: "clock",
  update: "download",
  refused: "x",
};

export const DrawnBanner = drawn(Banner, ({ props, held }) => (
  <div
    data-banner={props.kind}
    className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 rounded-card border border-line bg-paper-deep py-2 pl-3 pr-2.5 text-ui"
  >
    <span className="flex-none text-muted">
      <Icon name={GLYPH[props.kind]} size={14} />
    </span>
    <p className="m-0 min-w-0 flex-[1_1_240px] text-muted">
      <b className="font-semibold text-ink">{props.words}</b>{" "}
      <Linked text={props.says} />
    </p>
    {held(props.children)}
  </div>
));
