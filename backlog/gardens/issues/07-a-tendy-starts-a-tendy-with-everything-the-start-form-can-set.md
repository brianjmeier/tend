ID: GDN-07
Status: in-review
Status was: doing
Type: improvement
Created: 2026-11-30
Project: gardens
Spec: [Gardens](../README.md)

# A thing that can be done is one tool, called by the page and by an agent

**Why**: 30 Nov, after being told the start form and the tool `garden.start` take different inputs: "the unification should not only be \"they have the same input\" they should be \"they are the same code, the same tool\" no matter if they are called through the ui or through an agent. Tools should be the same, just with a differnt actor. This is a KEY element of tend. Everything that can be done can be given to agents and humans (ui) alike." Today the page asks the daemon through about a hundred procedures and an agent calls toolkit tools; the two are declared apart, so they drift: the form can name a machine, a name and a route for a start, and the tool cannot.

**What**: One declaration per thing that can be done: its input, its answer, what it says of itself, whether it only reads, whom it addresses. The page and an agent both call that declaration; the caller is carried as the actor, and only what must differ by actor does (Safety, a role's fences, what "here" and "me" mean). Which role holds which tool stays his choice. The first slice is starting a Tendy: `tendies.start`, `garden.start` and `garden.startOnce` become one tool. The rest follows the map in `one-tool-MAP.md`, slice by slice, after he has seen its size.

**How it is proved**: For each slice, one test through the page's call and one through an agent's call reach the same code and differ only by actor; the start form looks and behaves as it does; a start by a Tendy naming another linked machine reaches it. Not proved by tests: that the cheapest model uses a longer tool list well; that is a trial of its own.

**Ref**: FD-R234, FD-R235.

## Comments

- 30 Nov, 09:46: scope grows (FD-R241). "Settings should be accessable tools. So we could build roles that manage everything on tend through them. Tend is agent first always for everything." The reads the map set aside (66 procedures: settings, machines, accounts, programs, lists, transcripts) get derived tools as well, so a role can be built that manages all of Tend. Only the transport that carries tool calls and mail stays out. No role holds a settings, accounts, secrets or pairing tool unless he grants it.
- 1 Dec: slice 1 (starting a Tendy) rebased onto main on brian/start-one-door: the one start keeps main's AFTER-160 name rule (garden.start refuses a start named null; the form and a toolkit's own start leave it to Tend), main's garden.start words and old once keys; the second fix round was never reviewed. Resume in start-one-door-RESUME.md.
- 1 Dec, second review: a press naming a machine other than its board's is refused in words saying where to draw it (carrying it across the link is MACH-09); garden.start's words say what a start may run on; the test that failed once asserts its raw answers and was green 40 of 40; follow-ups AFTER-184 to 188.
- 1 Dec, 19:12: slice 1 (starting a Tendy is one tool) is on main at df5b999b2d; how its suite was read is FD-R387. Open: settings, machines, accounts and the other reads as tools (the 66 procedures above), and AFTER-184 to MACH-09.
- 1 Dec, from AFTER-189: the one start should take `from` ("brief" or "conversation") end to end, on the wire, in garden.start's words and on the form, so garden.fork stops being a second door; today only the SDK's `startHanded` takes it, and a start from the conversation runs on the starter's own machine.
- 2 Dec, 06:51: AFTER-189 is on main: a toolkit's handed start names `from`. Still open here: `from` on the wire, in garden.start's words and on the form, and garden.fork going through the one start.
- 2026-12-07: `startHanded` is gone ([Remove handing](../../own-toolkits/remove-handing.md)). A toolkit starts with `tend.start`, which names `reads` and `tells`; it starts from the brief. `garden.fork` is still the one start from the conversation, so `from` on the wire, in garden.start's words and on the form is still open here.
