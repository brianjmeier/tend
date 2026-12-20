export type FocusAsked = {
  readonly by: string | null;
  readonly options: FocusOptions | undefined;
};

export const focusAskedWhile = async (
  run: () => unknown,
): Promise<readonly FocusAsked[]> => {
  const asked: FocusAsked[] = [];
  const focusOf = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    asked.push({ by: this.getAttribute("aria-label"), options });
    focusOf.call(this, options);
  };
  try {
    await run();
  } finally {
    HTMLElement.prototype.focus = focusOf;
  }
  return asked;
};

export const noneScrolled = (asked: readonly FocusAsked[]): boolean =>
  asked.every((one) => one.options?.preventScroll === true);
