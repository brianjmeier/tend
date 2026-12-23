// A held key repeats on whatever holds the focus by then. Where Enter has moved the focus, its repeats are not a press of what it moved to.
let began: EventTarget | null = null;

document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Enter") return;
    if (!event.repeat) began = event.target;
    else if (event.target !== began) event.preventDefault();
  },
  true,
);
