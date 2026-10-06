# Preserve station identity beside launch previews

Root/Astra's current desktop comparison exposed a real VIA-09 regression: longer preview wording consumed the station-name space. Root measured Workers at width/clientWidth 0px and scrollWidth 51px, x506. Phone name truncation existed in the baseline; this is not newly labeled a phone regression.

The station title now has a nonshrinking 120px track capped at 35% of its row. The launch preview takes the remaining flexible width with min-width0 and truncates first. Override text and existing edit/clear icon buttons retain their nonshrinking action space. Both name and preview retain full DOM text and a full-text title disclosure; existing edit button names continue to identify the station. Preview computation, refused/known/unknown branches, dispatch and ownership are unchanged.

Existing AgentSettings suite passes **24 tests**,144assertions; UI typecheck passes; scoped whitespace check passes. No layout-mirror test was added for this CSS allocation. Exact incremental patch and source hash are saved beside this memo. Root must measure station-name width and action visibility at desktop/phone using one fresh host, then perform the affected renderer rebuild at its final boundary. No CUA or runtime/source publication by this agent. Overall original finding/source-fix counts remain unchanged.
