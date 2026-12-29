import { useRef, type MouseEvent } from "react";

export const useSamePress = (
  press: string,
): ((event: MouseEvent<HTMLElement>) => boolean) => {
  const began = useRef<string | null>(null);
  return ({ detail }) => {
    if (detail <= 1) began.current = press;
    return began.current === press;
  };
};
