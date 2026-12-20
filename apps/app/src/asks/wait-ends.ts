import { useEffect, useRef } from "react";

export const useWaitEnds = (
  waitsFor: string | null,
  free: () => void,
): void => {
  const was = useRef(waitsFor);
  const freed = useRef(free);
  freed.current = free;
  useEffect(() => {
    if (was.current !== null && waitsFor === null) freed.current();
    was.current = waitsFor;
  }, [waitsFor]);
};
