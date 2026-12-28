import { cx } from "../../kit/icons";

/** What a card's own padding and border add around its words. */
export const FRAME_PX = 26;

const CARD_FACE =
  "box-content flex flex-col gap-2 rounded-card border border-line bg-card p-3";

const HOLDS_ITS_CONTENT = "min-w-min";

export const CARD = cx(
  CARD_FACE,
  "w-[min(var(--container-reading),calc(100%-26px))]",
  HOLDS_ITS_CONTENT,
);

export type Width = "reading" | "its columns" | "its page";

const PLACED_WIDTH = "data-placed:w-[min(var(--container-reading),100%)]";

export const PLACED_READING = cx(PLACED_WIDTH, "data-placed:min-w-min");

export const UNFRAMED = cx("w-auto", HOLDS_ITS_CONTENT, PLACED_WIDTH);

type Frame = {
  readonly look: string;
  readonly marks: Readonly<Record<`data-${string}`, string>>;
};

export const FRAMES: { readonly [W in Width]: Frame } = {
  reading: { look: CARD, marks: {} },
  "its columns": {
    // Its columns have no width of their own to fit, and a phone's board gives no card a least one.
    look: cx(
      CARD_FACE,
      "w-fit min-w-[calc(100%-26px)] phone:w-[calc(100%-26px)]",
    ),
    marks: { "data-wide": "" },
  },
  "its page": {
    look: cx(
      CARD_FACE,
      "w-min min-w-[min(var(--container-reading),calc(100%-26px))]",
    ),
    marks: { "data-wide": "" },
  },
};
