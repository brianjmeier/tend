import { readRecipe, recipeRefuses } from "leasehold/checkout";
import { shellLine, type Decoder, type Json } from "tend";

// The recipe as it was written, once Leasehold's rules accept it.
export const recipeDecoder: Decoder<Json> = {
  decode: (value, where, refuse) => {
    const why = recipeRefuses(value);
    return why === null ? (value as Json) : refuse(`${where}: ${why}`);
  },
};

export const envNamesOf = (value: Json): readonly string[] => {
  const { env, otherEnvFiles } = readRecipe(value);
  return [env, ...otherEnvFiles.map((file) => file.env)]
    .flat()
    .map(({ name }) => name);
};

// The part of a recipe that runs: the seed, with the env lines it is handed. The rest only says which files to write and when to seed.
export const seedLineOf = (value: Json): string => {
  if (recipeRefuses(value) !== null)
    throw new Error("the database's checkout could not be read");
  const { env, seed } = readRecipe(value);
  return seed.length === 0
    ? ""
    : [
        ...env
          .map(({ name, value }) => `${name}=${shellLine([value])}`)
          .sort((one, other) => (one < other ? -1 : 1)),
        shellLine(seed),
      ].join(" ");
};
