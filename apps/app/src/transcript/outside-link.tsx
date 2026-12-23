import type { ReactNode } from "react";

import { useWords } from "./words-context";

export function OutsideLink({
  href,
  className,
  children,
}: {
  readonly href: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const { open } = useWords();
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={className}
      onClick={(event) => {
        event.preventDefault();
        if (event.detail <= 1) open(href);
      }}
    >
      {children}
    </a>
  );
}
