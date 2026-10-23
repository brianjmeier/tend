# UPK-62 — A station can cap its model price, and Safety's $0.50 per 1M input cap is enforced in the model picker and again in the daemon

ID: UPK-62
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-102 (report 28): the devbox Safety default sat on litellm Fable 5 ($10 per
1M input tokens). Every Safety reviewer ran on it and spent the shared litellm
key's 7-day budget, after which every check failed with a 429. Nothing in Tend
knew a model's price could be too high for a station: `stations.configureDefaults`,
`sessions.configure`, `sessions.spawn` and the fallback ladder accepted any
model, `resolveStationChoice` fell through to the Tend-wide default when a
station had none, and the station model picker offered every row.

## What

- SDK: `models: { maxInputPerMillion, defaults }` on `defineStation`, in USD per
  1M input tokens (the catalog's `cost.input` unit). `defaults` lists the
  in-cap choices, each naming a model. `STATION_MODELS_KEYS` lets station code
  feature-detect the section.
- Daemon: `conversations/model-limits.ts` owns the rule (`modelAllowedFor`,
  `choiceRefusal`, `switchModelWithin`). A model above the cap, or one whose row reports no price,
  is refused. The refusal names the model, its price and the cap. It is checked in
  `stations.configureDefaults`, `sessions.configure` (model and a program
  switch's target model; a switch naming no model takes the station's declared
  default for that program, or is refused), `sessions.spawn` and every launch through
  `resolveStationChoice` / `resolveStationLaunch`. Fallback rungs over the cap
  are skipped. A capped station never inherits the Tend-wide default. A refused
  effective choice launches the first usable declared default and the daemon
  log names the refusal once.
- `stations.models` and a session's agent info mark refused rows with
  `refusal`. The model picker shows them disabled with that sentence and
  sends nothing when one is pressed. The daemon-wide Default and Fallback
  pickers in Settings › Agents drop a station's marks, since the ladder is not
  any one station's.
- Safety declares the $0.50 cap with Pi on `litellm/openai/us/gpt-5.6-luna`,
  then `litellm/fireworks/global/deepseek-v4-1-flash`. It declares nothing on a
  Tend without `STATION_MODELS_KEYS`.

## Comments

- Decision: before a program's catalog is learned (daemon start), a capped
  station's declared defaults launch unverified. Its stored choice and any
  explicit model are still refused, because their price is unknown. Otherwise
  Safety could not start a reviewer until discovery finished.
- `stations.programs` carries no model rows, so the refusal marks live on
  `stations.models` and agent info, which the pickers read.
- Landed with the commit "feat(stations): a station can cap its model price;
  Safety caps at $0.50 per 1M input tokens" (size: install).
