type ProgramState = {
  readonly loaded: boolean;
  readonly aborted: boolean;
  readonly rested: boolean;
  readonly gone: boolean;
  readonly stopped: boolean;
  readonly draining: boolean;
  readonly stops: number;
  readonly stoppedThrough: number;
};

type Permit = () => boolean;

export const programAdmission = (read: () => ProgramState): Permit => {
  const initial = read();
  const generation = initial.stops;
  const canStart = (state: ProgramState) =>
    state.loaded &&
    !state.aborted &&
    !state.rested &&
    !state.gone &&
    !state.stopped &&
    !state.draining &&
    state.stops === state.stoppedThrough &&
    state.stops === generation;
  // An already refused call cannot become eligible when a later turn starts.
  return canStart(initial) ? () => canStart(read()) : () => false;
};

type Program = { programAdmission(): Permit };

export const ownerAdmission = (
  current: () => Program | null | undefined,
): Permit => {
  const owner = current();
  // Some callers (including remote Tendies) have no local program.
  if (!owner) return () => true;
  const permitted = owner.programAdmission();
  return () => current() === owner && permitted();
};
