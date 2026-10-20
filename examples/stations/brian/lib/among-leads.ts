import type { IdentityChange } from "tend";

import { leadRefOf, LEADS_KIND, RETIRED_STATION_LEADS_KIND } from "./lead-ref";
import { wearing } from "./session-identity";

export const amongLeads: IdentityChange = (identity) =>
	wearing(leadRefOf(LEADS_KIND))({ ...identity, refs: identity.refs.filter((ref) => ref.kind !== RETIRED_STATION_LEADS_KIND) });
