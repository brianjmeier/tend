/** The launcher's short climb before it keeps trying at the quiet cap. */
export const REOPEN_LADDER_MS = [1000, 2000, 4000, 8000, 16000];

export const reopenDelay = (rung) =>
  REOPEN_LADDER_MS[Math.min(Math.max(0, rung), REOPEN_LADDER_MS.length - 1)];
