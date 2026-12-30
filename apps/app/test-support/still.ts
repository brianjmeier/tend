const HELD_FRAMES = 5;
const TRIED_FRAMES = 120;

export const still = async (
  frame: () => Promise<unknown>,
  placed: () => string,
): Promise<string> => {
  let last = placed();
  for (let held = 0, tried = 0; tried < TRIED_FRAMES; tried++) {
    await frame();
    const now = placed();
    held = now === last ? held + 1 : 0;
    if (held === HELD_FRAMES) return now;
    last = now;
  }
  throw new Error(
    `The page did not stand still for ${HELD_FRAMES} frames in a row within ${TRIED_FRAMES}: it last read ${last}`,
  );
};
