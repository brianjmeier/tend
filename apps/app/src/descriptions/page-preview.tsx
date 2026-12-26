import { useContext } from "react";
import { PagesContext } from "../pages/context";
import { PageFetched, type PageDrawing } from "../pages/shown";
import { Markdown } from "../transcript/markdown";
import { PageFrame } from "./region-kinds/page-frame";

// Show a read-only page where it is being discussed. A scripted page
// runs only in its own place on the board.
export function PagePreview({
  drawing,
  name,
  maker,
}: {
  readonly drawing: PageDrawing;
  readonly name: string;
  readonly maker: string;
}) {
  const book = useContext(PagesContext);
  if (book === null) return null;
  return (
    <PageFetched drawing={drawing} bar={(_, under) => under}>
      {(body, above) => (
        <>
          {above}
          {body.kind !== "markdown" && body.kind !== "html" ? null : (
            <div
              data-ask-preview=""
              className="max-h-[min(48vh,28rem)] min-w-0 overflow-auto rounded-press border border-line bg-surface"
            >
              {body.kind === "markdown" ? (
                <div className="p-3">
                  <Markdown text={body.markdown} drawnIn="page" />
                </div>
              ) : (
                <PageFrame
                  title={name}
                  name={name}
                  body={body}
                  on={drawing.on}
                  tendyName={maker}
                />
              )}
            </div>
          )}
        </>
      )}
    </PageFetched>
  );
}
