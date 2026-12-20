import type { ReactNode } from "react";

const INLINE_FACE =
  "font-hand text-[1.3em] font-semibold leading-none tracking-[0.01em]";

export function SproutT() {
  return (
    <svg
      viewBox="416 46 644 855"
      fill="currentColor"
      className="inline-block h-[0.85em] w-[0.64em] overflow-visible align-[-0.04em]"
    >
      <path d="M750 385 C753 341 741 336 700 332 C600 328 500 303 445 215 C394 132 463 47 580 53 C693 59 807 145 804 283 C860 139 1040 112 1140 208 C1248 312 1148 395 1019 397 C934 399 898 361 853 360 C832 360 826 374 822 398 Q785 396 750 385Z" />
      <path d="M750 369 Q755 413 667 832 C653 906 730 927 742 850 Q812 513 823 391 Z" />
    </svg>
  );
}

export const afterInitial = (words: string): string =>
  Array.from(words).slice(1).join("");

export function Lettered({
  words,
  initial,
  rest,
  face,
}: {
  readonly words: string;
  readonly initial: ReactNode;
  readonly rest: ReactNode;
  readonly face: string;
}) {
  return (
    <>
      <span className="sr-only">{words}</span>
      <span aria-hidden="true" className={face}>
        {initial}
        {rest}
      </span>
    </>
  );
}

export function SproutKey({ said }: { readonly said: string }) {
  return (
    <span data-sprout-key="">
      <span className="sr-only">{said}</span>
      <SproutT />
    </span>
  );
}

export function BrandMark({
  words,
  rest,
}: {
  readonly words: string;
  readonly rest: ReactNode;
}) {
  return (
    <span data-brand-mark="">
      <Lettered
        words={words}
        initial={<SproutT />}
        rest={rest}
        face={INLINE_FACE}
      />
    </span>
  );
}
