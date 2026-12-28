const VOICE =
  /^text-(pane-title|prose|row-title|ui|meta|group|fact|touch|page-heading|wordmark|body)$/;

export const voicesOf = (shownOn: Element): readonly string[] =>
  [...shownOn.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((heading) =>
    [...heading.classList].filter((name) => VOICE.test(name)).join(" "),
  );
