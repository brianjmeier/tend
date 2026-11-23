ID: OWN-01
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# The daemon loads your own folder of toolkits and roles beside the ones Tend ships

**Why**: The daemon reads one folder, the one inside the app, so anything a person writes is lost on the next update and cannot be kept in their own repository.

**What**: A second folder, the person's, with the same layout (`toolkits/`, `roles/`). Both are loaded into one registry. An id in both is refused, naming both files, and the shipped code keeps running. A change in either folder reloads as it does today. A linked machine receives the person's folder with the shipped code.

**How**: `loadCode` takes the folders it is given and `loadRegistry` reads each. `main.ts` reads the person's folder from a setting of this machine; with none set, behaviour is as today. The placer ships it to a far machine beside `place.code`. Tests: the registry's own, with two folders in the fake world; one test on real files.

**Ref**: `apps/daemon/src/main.ts:28`, `apps/daemon/src/compose.ts:237`, `apps/daemon/src/registry/index.ts:58`, `apps/daemon/src/loader/index.ts:66`, `apps/daemon/src/machines/placer.ts:177`. Ruling 1 in the spec.

## Comments
- 2026-11-22: LOAD-4 is built. The settings page shows your folder beside its setting, for this machine and each linked one: what came from it by name, or the refusal's words whole. It reads `code.yours` and asks again each second while shown. The path is still typed; OWN-19 makes it a picker. Demo: `~/OWN-01-work/video/out/your-folder-settings.mp4`.
- 2026-11-23: MACH-1 is built: a linked machine receives your folder when its link comes up and on each reload, with no restart there, and its settings show what was handed. A hand-off that fails shows on the machine's row and in health. Not yet run against a real machine.
