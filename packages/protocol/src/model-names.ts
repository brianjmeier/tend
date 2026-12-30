import type { ModelId } from "./ids";
import type { ModelOffer } from "./picks";

const REGION_WORD =
  /^(?:US|EU|UK|GB|CA|JP|KR|CN|IN|AU|SG|DE|FR|BR|APAC|EMEA|LATAM)$/;
const REGION_ID =
  /^(?:us|eu|ap|ca|sa|me|af|asia|europe|northamerica|southamerica|australia)-?(?:east|west|central|north|south|northeast|northwest|southeast|southwest)\d*(?:-\d+)?$/i;
const isRegion = (word: string): boolean =>
  REGION_WORD.test(word) || REGION_ID.test(word);
export const isRegionPath = (part: string): boolean =>
  /^global$/i.test(part) || isRegion(part.toUpperCase());

const DATE_STAMP = /[-\s](?:20\d{6}|20\d{2}-\d{2}-\d{2})$/;

export const shortModel = (model: string): string => {
  const name = model
    .slice(model.lastIndexOf("/") + 1)
    .replace(/\s*\([^()]*\)\s*$/, "")
    .trim()
    .replace(DATE_STAMP, "");
  const words = name.split(/\s+/);
  const region = words.findIndex((word, index) => index > 0 && isRegion(word));
  return region === -1 ? name : words.slice(0, region).join(" ");
};

export const shownModel = (
  offers: readonly ModelOffer[],
  model: ModelId,
): string =>
  offers.find((offer) => offer.id === model)?.name ?? shortModel(model);
