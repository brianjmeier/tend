import { getTendy, type Tend, type TendyId } from "tend";

export const FIXER_ROLE = "fixer";
export const REVIEWER_ROLE = "reviewer";

type Garden = Pick<Tend, "roster" | "startable">;

export const takesIn = (tend: Garden, garden: TendyId): boolean => {
  const role = getTendy(tend.roster(), garden)?.role;
  return tend
    .startable()
    .some(
      (one) =>
        one.role === role &&
        one.holds.some((call) => call === "build-and-land.take"),
    );
};

export const reviewGarden = (tend: Garden, tender: TendyId): TendyId | null => {
  const fixer = getTendy(tend.roster(), tender);
  if (
    fixer === null ||
    fixer.role !== FIXER_ROLE ||
    fixer.parent === null ||
    !takesIn(tend, fixer.parent)
  )
    return null;
  return tend
    .startable()
    .some(
      (one) =>
        one.role === REVIEWER_ROLE &&
        one.picks.some((call) => call === "review.post"),
    )
    ? fixer.parent
    : null;
};
