import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Media } from "../../../../../../packages/kit/src/parts/media/media";
import {
  isVideo,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { GlyphPress } from "../../../kit/glyph-press";
import { Icon } from "../../../kit/icons";
import { Loader } from "../../../kit/loader";
import { FOCUS_RING, Press } from "../../../kit/primitives";
import { PagesContext } from "../../../pages/context";
import type { MediaRead } from "../../../pages/media";
import { useBoxSeen } from "../../../transcript/visibility";
import { useLive } from "../../live";
import { drawn } from "../drawing";
import { WindowCover } from "../overlay/covering";

const PLACE =
  "flex min-w-0 items-center justify-center gap-2 rounded-press bg-paper-deep p-3 text-meta";

const FITS = "max-h-[60dvh] max-w-full rounded-press object-contain";

const PLAYER_KEYS: ReadonlySet<string> = new Set([
  "Enter",
  " ",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
]);

const VIDEO_FAILED =
  "This video could not play here. An H.264 MP4 plays on every device.";

const IMAGE_FAILED = "This image could not be shown.";

function Whole({
  url,
  caption,
  close,
}: {
  readonly url: string;
  readonly caption: string;
  readonly close: () => void;
}) {
  return (
    <WindowCover
      name={caption}
      role="dialog"
      into="button"
      surface="m-auto max-h-full min-h-0 max-w-full gap-2 p-3"
      onClose={close}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-ui text-ink [overflow-wrap:anywhere]">
          {caption}
        </span>
        <GlyphPress
          glyph="x"
          words="Close"
          keys="Esc"
          look="square"
          current={false}
          disabled={false}
          onPress={close}
        />
      </div>
      <img
        src={url}
        alt={caption}
        className="min-h-0 max-w-full rounded-press object-contain"
      />
    </WindowCover>
  );
}

function Still({
  url,
  caption,
  failed,
}: {
  readonly url: string;
  readonly caption: string;
  readonly failed: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`Enlarge ${caption}`}
        className={`block w-fit max-w-full cursor-zoom-in rounded-press border-0 bg-transparent p-0 ${FOCUS_RING}`}
        onClick={() => setOpen(true)}
      >
        <img
          src={url}
          alt={caption}
          draggable={false}
          className={`block ${FITS}`}
          onError={failed}
        />
      </button>
      {open ? (
        <Whole url={url} caption={caption} close={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function Moving({
  url,
  caption,
  failed,
}: {
  readonly url: string;
  readonly caption: string;
  readonly failed: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => {
    const shown = video.current;
    if (shown !== null && document.activeElement?.contains(shown))
      shown.focus({ preventScroll: true });
  }, []);
  return (
    <video
      ref={video}
      controls
      autoPlay
      playsInline
      aria-label={caption}
      src={url}
      className={`block w-full bg-paper-deep ${FITS} ${FOCUS_RING}`}
      onKeyDown={(event) => {
        if (PLAYER_KEYS.has(event.key)) event.stopPropagation();
      }}
      onError={failed}
    />
  );
}

function Shown({
  tendy,
  source,
  caption,
}: {
  readonly tendy: TendyId;
  readonly source: string;
  readonly caption: string;
}) {
  const book = useContext(PagesContext);
  const [box, setBox] = useState<HTMLElement | null>(null);
  const seen = useBoxSeen(box);
  const [wanted, setWanted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<MediaRead | null>(null);
  const moves = isVideo(source);
  if (seen === "shown" && !wanted && !moves) setWanted(true);

  useEffect(() => {
    setRead(null);
    return wanted ? book?.media(tendy, source, setRead) : undefined;
  }, [book, tendy, source, wanted, attempt]);

  const failed = (why: string) => () => setRead({ kind: "failed", why });

  return (
    <figure ref={setBox} className="m-0 flex w-full min-w-0 flex-col gap-1.5">
      {moves && !wanted ? (
        <button
          type="button"
          aria-label={`Play ${caption}`}
          className={`${PLACE} aspect-video cursor-pointer border-0 text-ink hover:bg-hover ${FOCUS_RING}`}
          onClick={() => setWanted(true)}
        >
          <Icon name="play" size={24} />
        </button>
      ) : read === null ? (
        <div role="status" className={`${PLACE} aspect-video text-muted`}>
          <Loader />
          Loading
        </div>
      ) : read.kind === "failed" ? (
        <div role="alert" className={`${PLACE} flex-wrap text-red`}>
          <span className="[overflow-wrap:anywhere]">{read.why}</span>
          <Press
            kind="quiet"
            icon="retry"
            onClick={() => setAttempt(attempt + 1)}
          >
            Try again
          </Press>
        </div>
      ) : moves ? (
        <Moving
          url={read.url}
          caption={caption}
          failed={failed(VIDEO_FAILED)}
        />
      ) : (
        <Still url={read.url} caption={caption} failed={failed(IMAGE_FAILED)} />
      )}
      <figcaption className="text-meta text-muted [overflow-wrap:anywhere]">
        {caption}
      </figcaption>
    </figure>
  );
}

export const DrawnMedia = drawn(Media, ({ props }) => {
  const { here } = useLive();
  return (
    <Shown
      key={`${here}/${props.source}`}
      tendy={here}
      source={props.source}
      caption={props.caption}
    />
  );
});
