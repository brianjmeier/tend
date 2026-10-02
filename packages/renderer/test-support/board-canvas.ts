/** The props every BoardCanvas test binds the same way: the whole-drawing
 *  fit, and no motion, so a focus lands in one step. */
export const CANVAS_TEST_PROPS = { fitting: "whole", prefersReducedMotion: () => true } as const
