import { Linked } from "../transcript/markdown";

export function QuestionDetails({ text }: { readonly text: string }) {
  const lines = text.split("\n");
  return (
    <div className="@container/summary flex min-w-0 flex-col gap-2 text-ui text-ink [overflow-wrap:anywhere]">
      {lines.map((line, at) => {
        const split = line.indexOf("\t");
        if (split < 1)
          return (
            <p
              key={at}
              className="m-0 text-muted first:font-semibold first:text-ink"
            >
              <Linked text={line} />
            </p>
          );
        return (
          <dl
            key={at}
            className="m-0 grid min-w-0 gap-1 border-t border-line pt-2 @min-[400px]/summary:grid-cols-[9rem_minmax(0,1fr)]"
          >
            <dt className="text-muted">{line.slice(0, split)}</dt>
            <dd className="m-0 min-w-0 whitespace-pre-wrap font-medium">
              <Linked text={line.slice(split + 1)} />
            </dd>
          </dl>
        );
      })}
    </div>
  );
}
