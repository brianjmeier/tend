# ST-27 — Settings › Stations lists the shipped Workers, 2026-09-23

Live frames from the real app through the live harness (runbook §3) at 1440×900, on a
**fresh world**: the stock native Workers (`TEND_WORKERS=native`), no settings edited. The
capture predates the current-main replacement. It used the historical
station-list branch with the LD-09 commit (`de450716`) cherry-picked locally,
so Workers is active beside its switches rather than red. The current-main
code proof is in the focused renderer tests; these frames document the earlier
visual run.

| File | What it shows |
|---|---|
| `st27-settings-stations-shipped-1.png` | Settings › Stations: Workers under **Shipped 1**, `shipped · active`, with Customize, Configure and Open. On the old base this read Shipped 0 with Workers under Yours (`../2026-09-23-headless-run/settings-shipped-0-native-under-yours.png`). |
| `st27-settings-stations-configure-switches.png` | Configure open on Workers: its two switches, *Google Cloud sign-in for workers* and *Port forwarding through this Mac's tunnels station*, drawn beside the text and list fields; Fix with an agent stands in the sheet. |

The driver read, before shooting: Shipped rows `["workers"]`, presses `Customize, Configure,
Open`, and switches `["Google Cloud sign-in for workers", "Port forwarding through this Mac's
tunnels station"]`; no page errors.
