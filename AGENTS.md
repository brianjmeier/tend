# Tend Agent Contract

For any agent changing Tend's code. How a change reaches main is in
`docs/agents/landing.md`.

## Toolkits build on each other

- What one toolkit declares, another may use. A setting may name any declared
  job, including a job another toolkit declares.
- Given a choice between walling toolkits off from each other and letting one
  build on what another declares, let it build. Toolkits working together is a
  goal of Tend, not a risk to design away.
- Each declared thing still has one owner: Tend or the one toolkit that
  declares it.
- When the owner of something a toolkit uses is not loaded, keep what uses it
  listed and say by name what is missing. Never drop it silently, and never
  refuse the toolkit at load.
