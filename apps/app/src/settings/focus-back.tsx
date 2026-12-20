import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

export type FocusBack = {
  readonly root: RefObject<HTMLDivElement | null>;
  readonly backTo: (opener: string) => void;
};

export const useFocusBack = (): FocusBack => {
  const root = useRef<HTMLDivElement>(null);
  const [back, setBack] = useState<string | null>(null);
  useEffect(() => {
    if (back === null) return;
    root.current
      ?.querySelector<HTMLElement>(`[data-opener=${CSS.escape(back)}] button`)
      ?.focus();
    setBack(null);
  }, [back]);
  return { root, backTo: setBack };
};

export function Opener({
  name,
  children,
}: {
  readonly name: string;
  readonly children: ReactNode;
}) {
  return (
    <span data-opener={name} className="contents">
      {children}
    </span>
  );
}
