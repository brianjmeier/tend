import { describe, expect, test } from "bun:test";

import { ModelId, ProgramName, TendyId } from "../../protocol/src/index";
import { resumeToken, type LaunchPlan, type Resume } from "./index";
import { RunId, leftFolders, liveRun, type Run, type RunEnd } from "./run";

const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");

const plan = (folder: string, resume: Resume | null): LaunchPlan => ({
  cwd: "/work/hours",
  folder,
  guidance: { items: [] },
  skills: [],
  route: {
    program: ProgramName.spelled("fake"),
    credential: { kind: "own" },
    model: ModelId.spelled("provider-a:large"),
    effort: null,
  },
  mcp: { command: "/tend/helper", args: ["mcp"], env: {} },
  hook: null,
  resume,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
});

const run = (
  id: string,
  tendy: TendyId,
  folder: string,
  ended: RunEnd | null,
): Run => ({
  id: RunId.spelled(id),
  tendy,
  plan: plan(folder, null),
  startedAt: "2026-11-14T09:00:00.000Z",
  token: resumeToken(`conversation-${id}`),
  ended: ended === null ? null : { at: "2026-11-14T10:00:00.000Z", why: ended },
});

const replacedBy = (id: string): RunEnd => ({
  kind: "replaced",
  by: RunId.spelled(id),
});

describe("a Tendy's runs", () => {
  test("its live run is the one that has not ended, and it has none once the last one exits", () => {
    const first = run("r-1", FERN, "/tend/runs/fern", replacedBy("r-2"));
    const second = run("r-2", FERN, "/tend/runs/fern", null);
    expect(liveRun([first, second], FERN)).toBe(second);
    expect(liveRun([first, second], MOSS)).toBeNull();
    expect(
      liveRun(
        [
          first,
          {
            ...second,
            ended: {
              at: "2026-11-14T11:00:00.000Z",
              why: { kind: "exited", code: 0 },
            },
          },
        ],
        FERN,
      ),
    ).toBeNull();
  });

  test("a run that carries on in the folder of the one it replaced leaves nothing behind", () => {
    expect(
      leftFolders([
        run("r-1", FERN, "/tend/runs/fern", replacedBy("r-2")),
        run("r-2", FERN, "/tend/runs/fern", null),
      ]),
    ).toEqual([]);
  });

  test("a run that starts in a folder of its own leaves the replaced run's folder to be removed, once", () => {
    const runs = [
      run("r-1", FERN, "/tend/runs/fern-1", replacedBy("r-2")),
      run("r-2", FERN, "/tend/runs/fern-1", replacedBy("r-3")),
      run("r-3", FERN, "/tend/runs/fern-2", null),
    ];
    expect(leftFolders(runs)).toEqual(["/tend/runs/fern-1"]);
  });

  test("a Tendy whose last run has ended keeps that run's folder, so it can carry on later", () => {
    expect(
      leftFolders([
        run("r-1", FERN, "/tend/runs/fern", {
          kind: "stopped",
          by: { kind: "person" },
        }),
      ]),
    ).toEqual([]);
  });

  test("a folder another Tendy's newest run is in is never left, whoever used it before", () => {
    const runs = [
      run("r-1", FERN, "/tend/runs/shared", replacedBy("r-2")),
      run("r-2", FERN, "/tend/runs/fern", null),
      run("r-3", MOSS, "/tend/runs/shared", null),
    ];
    expect(leftFolders(runs)).toEqual([]);
  });
});
