// A held key repeats on whatever holds the focus by then. Where Enter or a letter has moved the focus, its repeats neither press nor type into what it moved to.
let began: EventTarget | null = null;

const movesOnce = (event: KeyboardEvent): boolean =>
  (event.key === "Enter" || event.key.length === 1) &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey;

document.addEventListener(
  "keydown",
  (event) => {
    if (!event.repeat) began = event.target;
    else if (movesOnce(event) && event.target !== began) event.preventDefault();
  },
  true,
);
