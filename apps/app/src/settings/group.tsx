import { useId, type ReactNode } from "react";

export const GROUP = "flex min-w-0 flex-col gap-2";

export const GROUPS = "flex min-w-0 flex-col gap-6";

export function SettingsCard({ children }: { readonly children: ReactNode }) {
  return (
    <div
      data-settings-card=""
      className="min-w-0 overflow-hidden rounded-card border border-line bg-card rows-inset phone:[--row-inset:0.875rem]"
    >
      <div className="-mb-px">{children}</div>
    </div>
  );
}

export function Eyebrow({
  level,
  id,
  name,
  note,
  press,
}: {
  readonly level: "h2" | "h3" | "h4";
  readonly id: string;
  readonly name: ReactNode;
  readonly note: string | null;
  readonly press: ReactNode;
}) {
  const Heading = level;
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
      <Heading
        id={id}
        className="m-0 min-w-0 flex-auto break-words text-pane-title font-semibold text-ink"
      >
        {name}
      </Heading>
      {note === null ? null : (
        <p
          data-heading-note=""
          className="m-0 min-w-0 break-words text-meta text-muted"
        >
          {note}
        </p>
      )}
      {press === null ? null : (
        <span className="-my-1.25 flex flex-none self-start">{press}</span>
      )}
    </div>
  );
}

export function CardDivider({ name }: { readonly name: string }) {
  return (
    <p
      data-card-divider=""
      className="m-0 break-words pt-3 pb-1 text-eyebrow uppercase text-faint row-inset"
    >
      {name}
    </p>
  );
}

export function Group({
  hidden,
  level,
  name,
  note,
  children,
}: {
  readonly hidden?: boolean;
  readonly level: "h3" | "h4";
  readonly name: string;
  readonly note: string | null;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section hidden={hidden} aria-labelledby={id} className={GROUP}>
      <Eyebrow level={level} id={id} name={name} note={note} press={null} />
      <SettingsCard>{children}</SettingsCard>
    </section>
  );
}
