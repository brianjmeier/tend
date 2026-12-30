import { FileError, type World } from "../../../world/src/index";
import type { LaunchRefusal } from "../index";
import { missing } from "../launch-refusals";

export const written = async (
  world: Pick<World, "files">,
  path: string,
  text: string,
): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writeAtomic(path, new TextEncoder().encode(text));
    return null;
  } catch (error) {
    if (error instanceof FileError)
      return missing(`Pi's launch could not write ${path}: ${error.message}`);
    throw error;
  }
};
