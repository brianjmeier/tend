"""Run through tooling/reliability/confined with an absolute Bun path, one fault at a time."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

room = Path.cwd()
root = Path(__file__).resolve().parents[3]
bun = Path(sys.argv[1])
if (room != Path.home() or room != Path(os.environ["TMPDIR"])
        or not re.fullmatch(r"confined\.[A-Za-z0-9]{6}", room.name) or not bun.is_absolute()):
    sys.exit("Use tooling/reliability/confined and an absolute Bun path")

src = Path("apps/daemon/src")
formal = Path("tooling/reliability/formal")
app = Path("apps/app/src")
kits = Path("toolkits")
for folder in (src, app, app.parent / "test-support", kits, formal):
    shutil.copytree(root / folder, folder)
for name in ("node_modules", "roles", "packages", "tests", "apps/pack", "apps/helper", "apps/relay"):
    Path(name).symlink_to(root / name, target_is_directory=True)
for name in ("package.json", "tsconfig.json"):
    shutil.copyfile(root / name, name)

runtime = src / "runtime/index.ts"
turns = src / "turns/index.ts"
permit = src / "turns/admission.ts"
recover = src / "turns/recover.ts"
roster = src / "tendies/index.ts"

# Each control names the required failure. The handoff test stops on its first
# failing schedule, so check the barrier in the decoded witness as well.
suites = {
    "progress": (kits / "reviewers/due.test.ts", "a delayed progress report cannot erase", 1),
    "saving": (kits / "reviewers/attempt.test.ts", "a reassignment during pr.diff cannot save|a delayed review cannot|a new hold takes precedence|a previously stored changes draft", 8),
    "rest": (src / "compose-shares.test.ts", "during Start Over accepts fresh input", 6),
    "draft": (kits / "reviewers/tandem.test.ts", "draft cannot hide a fresh approval|cannot revive an old draft|a late reader cannot post|cannot revive an unanswered draft|before reader cleanup", 8),
    "held": (kits / "reviewers/hold.test.ts", "a replaced approval at the same commit|a new round at the same commit needs|a changes draft supersedes|dropping all findings cannot restore", 6),
    "inherited": (kits / "computer/allow.test.ts", "opening Notes with an outer Allow", 2),
    "launch": (kits / "computer/allowed.test.ts", "Notes is not opened when its last check changes|Notes is checked again at launch", 7),
    "interrupt": (src / "turns/index.test.ts", "a stop by Tend cannot retry an identified steer|a failed initial read can recover", 3),
    "shares": (src / "compose-shares.test.ts", "Start Over never delivers|a share begun before Stop|a share begun before launch", 3),
    "reviews": (formal / "reviews.test.ts", "at the original round", 26),
    "assignment": (formal / "reviews.test.ts", "a stale return to A|survives until its review appears", 2),
    "writing": (src / "tendies/wrote.test.ts", ".", 3),
    "claim": (app / "conversation/outbox.test.ts", "Stop across two pages", 50),
    "approval": (src / "runtime/call.test.ts", "program requests crossing", 41),
    "handoff": (src / "turns/index.test.ts", "bounded handoff schedules", 1),
    "restart": (src / "turns/restart.test.ts", ".", 48),
    "revival": (src / "tendies/index.test.ts", "Stop before revival", 4),
}
tool = '    if (permitted && !permitted()) return answered(refused("denied", paused));\n'
join = '''const writes = await Promise.allSettled([keep(), write(openingRows)]);
      for (const result of writes)
        if (result.status === "rejected") throw result.reason;'''
faults = {
    "progress": [
        ("overwrite-progress", kits / "reviewers/index.ts",
         "if (!kept || !stillAssigned(kept, found, review.head))", "if (!kept)",
         "a delayed progress report cannot erase"),
    ],
    "saving": [
        ("wrong-assignment", kits / "reviewers/index.ts", "if (input.round !== found.review.assigned)",
         "if (false)", "a delayed review cannot post"),
        ("overwrite-hold", kits / "reviewers/index.ts", "now.hold?.id !== found.kept.hold?.id ||",
         "", "replacing a hold"),
        ("skip-new-hold", kits / "reviewers/index.ts", "now.hold?.head === view.head || isListed(rules, view.author.login)",
         "isListed(rules, view.author.login)", "over approval before dispatch"),
        ("ignore-author", kits / "reviewers/index.ts", "now.hold?.head === view.head || isListed(rules, view.author.login)",
         "now.hold?.head === view.head", "author before dispatch"),
        ("approve-over-draft", kits / "reviewers/index.ts", 'currentDraft(was, draft) || legacyConflict(was, draft)',
         "false", "a previously stored changes draft"),
        ("save-overtaken-draft", kits / "reviewers/index.ts",
         "if (!now || !stillAssigned(now, found, fresh.head)) return changes;", "",
         "a reassignment during pr.diff cannot save"),
    ],
    "rest": [
        ("cache-read-error", turns, "loading = null;", "",
         "Start Over after a failed held write during Start Over accepts fresh input"),
        ("strand-run", roster, "runs.live(entry.id)?.id === before.id", "false",
         "Resume after a failed held write during Start Over accepts fresh input"),
    ],
    "draft": [
        ("restore-unanswered-draft", kits / "reviewers/index.ts",
         'else if (draft)\n        changes.set(name, { ...draft, checking: { kind: "closing" } });',
         "", "cannot revive an unanswered draft"),
        ("post-late-draft", kits / "reviewers/index.ts",
         "if (!(await stillReading(tend, found, mine)))", "if (false)", "round change: needs-change"),
        ("reassign-old-reasons", kits / "reviewers/index.ts",
         "if (isMine(found) && !(await stillReading(tend, found, mine)))", "if (false)",
         "round change: nothing"),
        ("retain-old-draft", kits / "reviewers/index.ts",
         'if (draft?.checking.kind === "held") changes.set(name, null);', 'if (draft?.checking.kind === "held") void draft;',
         "after a different head cannot revive an old draft"),
        ("rewind-active-round", kits / "reviewers/index.ts",
         "if (review?.head === at.head && review.round > at.round)", "if (false)",
         "after a later round cannot revive an old draft"),
    ],
    "held": [
        ("skip-closing-draft", kits / "reviewers/index.ts", "assignedDraft(was, draft) &&\n  draft.id",
         "currentDraft(was, draft) &&\n  draft.id", "superseded approval: closing"),
        ("revive-on-upgrade", kits / "reviewers/index.ts", 'if (draft.id === "legacy" && draft.verdict === "changes")',
         "if (false)", "superseded approval: upgraded"),
        ("revive-approval", kits / "reviewers/index.ts",
         'changes.set(found.key, { ...now, hold: { ...now.hold, words: null } });',
         "", "dropping all findings cannot restore"),
        ("reuse-approval-id", kits / "reviewers/index.ts",
         "const held = { ...was, id: tend.world.ids.mint(), words: said };",
         'const held = { ...was, id: "shared", words: said };', "a replaced approval at the same commit"),
        ("carry-stale-approval", kits / "reviewers/index.ts",
         "next = { ...next, hold: { ...next.hold, words: null } };", "void next;",
         "a new round at the same commit needs fresh approval words"),
    ],
    "inherited": [
        ("miss-inner-refusal", kits / "computer/allow.ts",
         "refusedDuringLaunch.get(tend.world)?.add(key);", "", "Not now for Notes"),
    ],
    "launch": [
        ("stale-app", kits / "computer/mac.ts", 'const still = await judged(doing, current, "recheck");',
         "const still = () => true;", "last check changes: removed"),
        ("repeat-permission-card", kits / "computer/mac.ts", 'if (purpose === "recheck") throw held("denied", CHANGED);',
         "", "last check changes: removed"),
        ("late-removal", kits / "computer/mac.ts", "!still() || leftOutOn(doing.tend).join() !== exclude.join()",
         "leftOutOn(doing.tend).join() !== exclude.join()", "at launch when permission changes for Notes"),
    ],
    "interrupt": [
        ("forget-offline-stop", turns, "if (lastPersonStop > 0 && lastPersonStop <= stoppedThrough) stopped = true;",
         "", "a failed initial read can recover on check"),
        ("replay-interrupted-steer", turns, "interrupted ? unread.filter(identified) : []",
         "gone ? unread.filter(identified) : []", "cannot retry an identified steer"),
    ],
    "shares": [
        ("skip-idle-stop", turns, 'const close = edges.get(tendy)?.edge === "opened";',
         'const close = edges.get(tendy)?.edge === "opened"; if (!close && !was.words.length) return { held: was, answer: { withdrawn: [] } };',
         "a share begun before launch waits for fresh input"),
        ("stale-launch-share", turns, "ownerOf(tendy).stops += 1;", "", "a share begun before Stop"),
        ("replay-on-start-over", turns, "if (turn === null || owed !== null) settleStop();",
         "settleStop();", "Start Over never delivers"),
    ],
    "reviews": [
        ("discard-settled-head", kits / "reviewers/receipts.ts",
         "if (was.posted && was.posted.head !== posted.head)", "if (false)",
         "A posted → B accepted → A at the original round"),
        ("keep-one-earlier-head", kits / "reviewers/receipts.ts",
         "return { posted, confirmedAttempt, earlierPosts };",
         "return { posted, confirmedAttempt, earlierPosts: earlierPosts.slice(-1) };",
         "A → B → C → A at the original round"),
    ],
    "assignment": [
        ("consume-early-request", kits / "reviewers/index.ts",
         "alreadyReviewed(was, one, intake)", "false",
         "survives until its review appears"),
    ],
    "writing": [
        ("repeat-writing", src / "tendies/wrote.ts", "if (recent.value.includes(id)) return changes;",
         "", "overlapping messages count once per recipient"),
    ],
    "claim": [
        ("forget-stop-on-claim", app / "conversation/outbox.ts",
         "restore = stopClaiming(place, claiming);", "",
         "A loading, B late grant, immediate close, Stop A"),
    ],
    "approval": [
        ("caller-abort", runtime, 'signal.aborted || own.kind === "cancelled"',
         'own.kind === "cancelled"', "a command dropped at the gate"),
        ("command-stop", runtime, 'if (own.kind === "allowed")\n      return permitted()',
         'if (own.kind === "allowed")\n      return true', "command with stop → verdict"),
        ("tool-stop", runtime, tool + "    return settleTool(", "    return settleTool(",
         "tool with stop → verdict"),
        ("tool-entry", runtime, "watched(signal, permitted)", "watched(signal)",
         "a person stops at the execution span"),
        ("nested-permit", runtime, "opening(caller, madeBy, toolkitStore(toolkit), toolkit, permitted),",
         "opening(caller, madeBy, toolkitStore(toolkit), toolkit),", "Stop at the nested shelf.put gate"),
        ("nested-machine", runtime, 'if (permitted && !permitted()) return refused("denied", paused);\n    return onMachine(',
         "return onMachine(", "Stop at the nested probe.who gate"),
        ("nested-command", runtime, "ownCommand({ ...acts, beforeRun },",
         "ownCommand(acts,", "Stop at the SDK run gate"),
        ("nested-fetch", runtime, "ownFetch({ ...acts, beforeRun },",
         "ownFetch(acts,", "Stop at the SDK fetch gate"),
        ("nested-kept", runtime, "return beforeRun() ?? answer;",
         "return answer;", "Stop at the SDK keptCommand gate"),
        ("owner-identity", permit, "current() === owner && permitted()", "permitted()",
         "replacement at the execution span"),
        ("stop-generation", permit, "state.stops === generation;", "true;",
         "command with stop → resume → end → verdict"),
        ("drain", permit, "!state.draining &&", "true &&", "tool with verdict → stop → resume"),
        ("pending", permit, "state.stops === state.stoppedThrough &&", "true &&",
         "tool is revoked before Stop can apply"),
        ("load", permit, "state.loaded &&", "true &&", "tool cannot borrow a replacement"),
        ("restore-paused", turns, "stopped = taken.stopped;", "stopped = false;",
         "command cannot borrow a replacement"),
    ],
    "handoff": [
        ("early-dispatch", turns, "if (stops !== stoppedThrough) return;\n    const action = dispatchAction(",
         "const action = dispatchAction(", "submitted"),
        ("final-handoff", turns, 'if (stops !== stoppedThrough) return { kind: "busy" };',
         "", "preparing"),
        ("lose-person-stop", turns, 'lastPersonStop = generation;\n      }',
         'lastPersonStop = generation;\n      } else lastPersonStop = 0;', "receipt"),
        ("interrupt-start", turns, "if (!turn.aborted && stopped) {",
         "if (!turn.aborted && (stopped || stops !== stoppedThrough)) {", "reply"),
        ("stop-after-acceptance", turns, "if (since < stops && !live.aborted) {",
         "if (false) {", "receipt"),
        ("draft", turns, "? [live.unanswered]", "? []", "reply"),
    ],
    "restart": [
        ("gone-at-entry", turns, '(result.kind !== "gone" || result.beforeSend)', "true", "gone after adapter entry"),
        ("lost-append", turns, "if (!saidAlready(recent, delivery.id)) {", "if (false) {", "transcript failure after handoff"),
        ("lost-steered-append", turns, "await recordTaken([next]);", "await write(said(next));",
         "failed mid-turn receipt at steered-in"),
        ("stale-share", turns, "owner.stops += 1;\n    if (stops === stoppedThrough)",
         "if (stops === stoppedThrough)", "an uncertain handoff revokes pending admissions"),
        ("forget-failed-append", turns, "fenced(unread);", "dispatchFence(snapshot(), unread);", "persistent transcript failure after handoff"),
        ("premature-repair", recover, "await save(dispatchFence(held, pending));",
         "void 0;", "a second crash at selected prefixes"),
        ("short-history", recover, "const rows = await log.rows();", "const rows = await log.last(SAYS_KEPT);",
         "a recorded opening older than 256"),
        ("fail-fast", turns, join, "await Promise.all([keep(), write(openingRows)]);",
         "a delayed held write cannot undo"),
        ("skip-restoration", recover, "if (!pending.length) return false;",
         "if (!pending.length || !fenced) return false;", "restart around a queued opening, held first"),
        ("repeat-recorded", recover, "if (!known.has(person.id)) missing.push(...said(person));",
         "missing.push(...said(person));", "restart around a queued opening, log first"),
        ("retry-exited-prompt", turns, "const uncertain = lostWords !== null && identified(lostWords);",
         "const uncertain = false;", "a bare exit after taking a personal prompt"),
        ("retry-exited-steer", turns, "interrupted ? unread.filter(identified) : []",
         "[]", "a bare exit after taking a personal steer"),
        ("retry-replacement", turns, "if (taken.unseen && (taken.stopped || opened))", "if (false)",
         "a replacement after a refused exit warning"),
        ("lose-exit-fence", turns, "taken.stopped || opened", "taken.stopped",
         "a replacement after a refused exit fence"),
        ("forget-before-repair", turns,
         "const forgetCarried = async (tendy: TendyId): Promise<void> => {\n    const read = await readForChange(tendy);",
         "const forgetCarried = async (tendy: TendyId): Promise<void> => {\n    const read = await pendingOf(tendy);",
         "during Start Over cannot reissue a steer"),
        ("resume-before-repair", turns,
         "const read = await readForChange(tendy).catch(failedRecovery);\n      const was =",
         "const read = await pendingOf(tendy).catch(failedRecovery);\n      const was =",
         "Resume after a failed held write"),
        ("retry-old-put-back", turns, "saved.words.some(isSay(back.words.id))",
         "false", "the old put-back record"),
        ("trust-cache", turns, 'kept = "";\n    const saved = forStorage?.(now) ?? now;',
         "const saved = forStorage?.(now) ?? now;", "a lost FYI save acknowledgement"),
        ("skip-queued-fence", turns, "identified(giving) &&", "identified(giving) && !queue.includes(giving) &&",
         "an interrupted adapter handoff pauses"),
        ("allow-uncertain-retry", turns, 'return refused({ kind: "unreachable" }, warning.words);',
         "return STARTED;", "an interrupted adapter handoff pauses"),
        ("expose-screen", recover, "giving.flatMap(unscreened).filter(identified)",
         "giving.filter(identified)", "the original intent is visible"),
        ("shutdown-resend", turns, "loaded = false;\n    return { kind: \"uncertain\" };",
         'return { kind: "uncertain" };', "shutdown while waiting for an adapter receipt"),
    ],
    "revival": [
        ("revival-continue", turns, "\n          continuing = restoredContinuation(queue);",
         "\n          continuing = null;", "cancels the wake across Resume and restart"),
        ("owed", roster, "owed.delete(tendy);\n      unrevived.delete(tendy);",
         "unrevived.delete(tendy);", "Stop interrupts a pending launch"),
        ("pending-revival", roster, "stoppingBeforeLaunch.has(tendy) ||", "",
         "revival starts while Stop is pending"),
    ],
}


def run(suite, label, witness=None):
    test, pattern, total = suites[suite]
    result = subprocess.run([bun, "test", test.resolve(), "-t", pattern],
                            capture_output=True, text=True, timeout=30)
    log = result.stdout + result.stderr
    path = room / (label + ".log")
    path.write_text(log)
    failed = sorted(set(re.findall(r"^\(fail\) (.+?)(?: \[[^\n]+\])?$", log, re.M)))
    failures = len(failed)
    count = re.search(r"Ran (\d+) tests? across 1 file", log)
    if (not count or int(count[1]) != total or result.returncode != int(bool(witness))
            or f" {failures} fail\n" not in log or f" {total - failures} pass\n" not in log
            or bool(failed) != bool(witness) or "timed out" in log.lower()
            or len(re.findall(r"^error: expect\(", log, re.M)) != failures):
        sys.exit(f"Unexpected result in {path}\n" + log[-900:])
    report = {"tests": total, "failed": failed}
    if witness and suite == "handoff":
        trace = re.search(r"^error: Handoff (.*)$", log, re.M)
        if not trace or json.loads(trace[1])["at"] != witness:
            sys.exit(f"Wrong handoff witness in {path}")
        report["firstSchedule"] = json.loads(trace[1])
    elif witness and not any(witness in name for name in failed):
        sys.exit(f"Expected failure {witness!r} in {path}")
    print(label, failures, "failed", file=sys.stderr, flush=True)
    return report


inputs = {test for test, _, _ in suites.values()}
inputs.update([src / "runtime/test-support/approval.ts", src / "turns/test-support/handoff.ts"])
reports = {}
for suite, cases in faults.items():
    results = {"baseline": run(suite, suite + "-baseline")}
    for label, path, before, after, witness in cases:
        inputs.add(path)
        source = path.read_text()
        if source.count(before) != 1:
            sys.exit("Stale edit for " + label)
        try:
            path.write_text(source.replace(before, after))
            results[label] = run(suite, label, witness)
        finally:
            path.write_text(source)
    results["restored"] = run(suite, suite + "-restored")
    reports[suite] = results

for path in inputs:
    if path.read_bytes() != (root / path).read_bytes():
        sys.exit(f"Source changed during controls: {path}")
hashes = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(inputs)}
print(json.dumps({"inputs": hashes, "suites": reports}, ensure_ascii=False, indent=2))
