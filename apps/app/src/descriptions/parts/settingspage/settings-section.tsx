import { createContext, useContext, useId, type ReactNode } from "react";

import { cx } from "../../../kit/icons";
import {
  FindingContext,
  useFindingScope,
  useNamedHere,
} from "../../../settings/finding";
import { Eyebrow, GROUP, GROUPS } from "../../../settings/group";
import type { SectionKey } from "../../settings-port";

export const LANDS =
  "scroll-mt-6 @max-[720px]/settings:scroll-mt-16 @max-[720px]/settings:touch:scroll-mt-19";

export const WaitsAt = createContext<
  ((section: SectionKey) => ReactNode) | null
>(null);

export function SettingsSection({
  section,
  words,
  named,
  note,
  children,
}: {
  readonly section: SectionKey;
  readonly words: string;
  readonly named: "seen" | "unseen";
  readonly note: string | null;
  readonly children: ReactNode;
}) {
  const heading = useId();
  const scope = useFindingScope();
  const waitsAt = useContext(WaitsAt);
  return (
    <section
      aria-labelledby={heading}
      data-settings-section={section}
      hidden={scope.hidden}
      className={cx(GROUP, LANDS)}
    >
      {named === "seen" ? (
        <Eyebrow
          level="h2"
          id={heading}
          name={words}
          note={note}
          press={null}
        />
      ) : (
        <h2 id={heading} className="sr-only">
          {words}
        </h2>
      )}
      {waitsAt === null ? null : waitsAt(section)}
      <FindingContext.Provider value={scope.within}>
        <div className={GROUPS}>{children}</div>
      </FindingContext.Provider>
    </section>
  );
}

export function SectionGroup({
  name,
  finds,
  note,
  children,
}: {
  readonly name: string | null;
  // The words that find this group whole, for what it draws that is no listed setting.
  readonly finds: readonly string[];
  readonly note: string | null;
  readonly children: ReactNode;
}) {
  const heading = useId();
  const scope = useFindingScope();
  const hidden = !useNamedHere(finds) && scope.hidden;
  const within = (
    <FindingContext.Provider value={scope.within}>
      {children}
    </FindingContext.Provider>
  );
  if (name === null)
    return (
      <div hidden={hidden} className={GROUP}>
        {within}
      </div>
    );
  return (
    <section aria-labelledby={heading} hidden={hidden} className={GROUP}>
      <Eyebrow level="h3" id={heading} name={name} note={note} press={null} />
      {within}
    </section>
  );
}
