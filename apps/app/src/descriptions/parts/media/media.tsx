import { useContext, useEffect, useState } from "react";

import { Media } from "../../../../../../packages/kit/src/parts/media/media";
import {
  isVideo,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { GlyphPress } from "../../../kit/glyph-press";
import { Loader } from "../../../kit/loader";
import { ModalLayer, ModalPanel } from "../../../kit/modal-layer";
import { FOCUS_RING, Press } from "../../../kit/primitives";
import { useCover } from "../../../kit/use-overlay-focus";
import { PagesContext } from "../../../pages/context";
import type { MediaRead } from "../../../pages/media";
import { useBoxSeen } from "../../../transcript/visibility";
import { useLive } from "../../live";
import { drawn } from "../drawing";

const PLACE =
  "flex min-w-0 items-center justify-center gap-2 rounded-press bg-paper-deep p-3 text-meta";

const FITS = "max-h-[60dvh] max-w-full rounded-press object-contain";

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
  const cover = useCover("button", close);
  return (
    <ModalLayer
      over="window"
      dismiss={close}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] dims-in grid place-items-center bg-scrim p-4"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label={caption}
        className="covers-in flex max-h-full min-h-0 max-w-full flex-col gap-2 rounded-palette p-3 floating"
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
      </ModalPanel>
    </ModalLayer>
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
  if (seen === "shown" && !wanted) setWanted(true);

  useEffect(() => {
    setRead(null);
    return wanted ? book?.media(tendy, source, setRead) : undefined;
  }, [book, tendy, source, wanted, attempt]);

  const failed = (why: string) => () => setRead({ kind: "failed", why });

  return (
    <figure ref={setBox} className="m-0 flex w-full min-w-0 flex-col gap-1.5">
      {read === null ? (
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
      ) : isVideo(source) ? (
        <video
          controls
          playsInline
          preload="metadata"
          aria-label={caption}
          src={read.url}
          className={`block w-full bg-paper-deep ${FITS} ${FOCUS_RING}`}
          onKeyDown={(event) => event.stopPropagation()}
          onError={failed(VIDEO_FAILED)}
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
