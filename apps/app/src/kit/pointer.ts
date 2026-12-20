export const capture = (element: HTMLElement, pointer: number): void => {
  if (typeof element.setPointerCapture === "function")
    element.setPointerCapture(pointer);
};
