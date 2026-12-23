import { useRef, type MouseEvent } from "react";

// The later clicks of a double click belong to the press the first one hit. Once the press has turned into another, such as Keep into Stop keeping, they are not a press of that one.
export const useSamePress = (
  press: string,
): ((event: MouseEvent<HTMLElement>) => boolean) => {
  const began = useRef<string | null>(null);
  return ({ detail }) => {
    if (detail <= 1) began.current = press;
    return began.current === press;
  };
};
