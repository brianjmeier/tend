import { SERVER_BYTES, SERVER_PREFIX } from "../../protocol/src/index";
import { tokenOf, type Random } from "../../world/src/index";

export const serverName = (random: Random): string =>
  `${SERVER_PREFIX}${tokenOf(random, SERVER_BYTES)}`;
