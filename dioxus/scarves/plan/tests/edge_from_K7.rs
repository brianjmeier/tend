//! K7's edge into S6 `lander`: what D24 `tendies` needs to run the Lander as a garden's code
//! Tendy. D24 runs its rules as `Hand::Tendy(id)`, ticks it, hands it every session change on the
//! roster, and keeps its `TendyId` and the scarf's store across its one restart. So a quiet tick
//! or a change of a session the Lander gave nothing settles (never a row of trouble, never a
//! crash D24 counts), and the self-review the Reviewer role is handed once per PR stays once
//! across that restart.

use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, EventKind, GardenId, Hand, MachineId, Outcome, RoleName, RosterEntry, RuleId, ScarfId, SessionId, SettingId, TendyId, WorkState};

const LANDER: ScarfId = ScarfId::from_static("plan");
const GRAPHQL: &str = "https://api.github.com/graphql";

fn setting(name: &str) -> SettingId {
    SettingId::parse(name).unwrap_or_else(|error| panic!("{error:?}"))
}

fn ok(body: Value) -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head(n: u64) -> String {
    format!("{n:0>40}")
}

fn start_of(nodes: Vec<Value>) -> Value {
    json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": nodes })
}

/// GitHub's answers to one read of `o/r` listing PR 1, open, green and mergeable, with no review
/// yet: it owes its self-review before it may land.
fn github_lists_an_unreviewed_pr(garden: &Garden) {
    let list = ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [{
            "number": 1, "updatedAt": "2026-01-04T00:00:00Z", "headRefOid": head(1), "baseRefOid": head(0),
            "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
        }] } },
    } }));
    let detail = ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
        "viewer": { "login": "tend-agent" },
        "repository": { "pullRequest": {
            "number": 1, "title": "PR 1", "url": "https://github.com/o/r/pull/1",
            "author": { "__typename": "User", "login": "brian" }, "authorAssociation": "MEMBER", "isCrossRepository": false,
            "headRefOid": head(1), "headRefName": "brian/pr-1", "baseRefName": "main", "baseRefOid": head(0),
            "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
            "reviewRequests": { "nodes": [] }, "reviews": start_of(Vec::new()), "timelineItems": start_of(Vec::new()),
            "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
        } },
    } }));
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(list));
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(detail));
}

/// Places PR 1 of `o/r` in the Lander's garden, as Home's GitHub Tendy does (T3's `pr.place`).
fn placed_here(garden: &Garden) {
    let home = garden.wear(&ScarfId::from_static("reviewer")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    block_on(pr::place(&home, "o/r", &GardenId::from_static("garden"), &[1], &[])).unwrap_or_else(|answer| panic!("{answer:?}"));
}

fn garden() -> Garden {
    let toolsets = vec![pr::toolset(), tool_hours::toolset(), unblock::toolset(), plan::toolset(), tickets::toolset()];
    let picks: Vec<&str> = pr::VERBS.into_iter().chain(["push"]).collect();
    let receivers = ["reviewer", "fixer"].map(|role| fixture::scarf(role, &picks, Vec::new()));
    Garden::new(toolsets, [vec![scarf_plan::scarf()], receivers.to_vec()].concat())
}

/// The Lander as D24 runs it, as Tendy `lander`.
fn tendy(garden: &Garden) -> Cx {
    garden.wear_as(&LANDER, Hand::Tendy(TendyId::from_static("lander"))).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn tick(garden: &Garden, cx: &Cx) -> Vec<(RuleId, Outcome)> {
    let at = garden.world().clock.wall();
    block_on(garden.emit(cx, Event::Tick { at })).into_iter().filter(|(rule, _)| rule.as_str().starts_with("lander.")).collect()
}

fn unsettled(outcomes: &[(RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| *outcome != Outcome::Settled).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

#[test]
fn edge_lander_is_a_code_tendy_scarf_d24_ticks_and_hands_session_changes() {
    let scarf = scarf_plan::scarf();

    assert_eq!(scarf.id, LANDER);
    assert!(scarf.code_only, "D24 runs the Lander's rules; D11 never launches a program for it");
    let mut ids: Vec<RuleId> = scarf.rules.iter().map(|rule| rule.id()).collect();
    let all = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), all, "D24 logs and counts each run by its rule id, so no two rules share one");
    let wakes: Vec<EventKind> = scarf.rules.iter().flat_map(|rule| rule.wakes_on().to_vec()).collect();
    assert!(wakes.contains(&EventKind::Tick) && wakes.contains(&EventKind::SessionChanged), "land on D24's tick, progress on a session's change: {wakes:?}");
}

#[test]
fn edge_lander_a_tick_with_no_repository_settles_and_reads_nothing() {
    let garden = garden();

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(unsettled(&outcomes), Vec::<String>::new(), "a quiet tick is no row of trouble in D24's log");
    assert!(garden.world().http.sent().is_empty(), "no repository is managed, so there is nothing to read");
}

#[test]
fn edge_lander_a_change_of_a_session_the_lander_gave_nothing_settles_whatever_its_state() {
    let garden = garden();
    let lander = tendy(&garden);
    let states = [
        WorkState::Idle,
        WorkState::Stalled { silent_for: Duration::from_secs(1800) },
        WorkState::StoppedByDaemon,
        WorkState::Done { handed_to: None },
        WorkState::Working { verb: "building".to_owned() },
    ];

    let outcomes: Vec<(RuleId, Outcome)> = states
        .into_iter()
        .flat_map(|state| {
            block_on(garden.emit(&lander, Event::SessionChanged { session: SessionId::from_static("s-other"), state }))
                .into_iter()
                .filter(|(rule, _)| rule.as_str().starts_with("lander."))
        })
        .collect();

    assert_eq!(unsettled(&outcomes), Vec::<String>::new(), "D24 hands the Lander every change on the roster; one it holds nothing for is not a failure");
    assert!(garden.record().hand_offs.is_empty(), "nothing is handed for a session the Lander never gave work");
}

#[test]
fn edge_lander_hands_a_prs_self_review_once_by_its_own_hand_across_d24s_restart() {
    let garden = garden();
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    placed_here(&garden);
    for role in ["reviewer", "fixer"] {
        garden.bind(GardenId::from_static("garden"), RoleName::from_static(role), ScarfId::from_static(role));
    }
    github_lists_an_unreviewed_pr(&garden);

    let first = tick(&garden, &tendy(&garden));
    let restarted = tendy(&garden);
    let on_start: Vec<(RuleId, Outcome)> =
        block_on(garden.emit(&restarted, Event::Started)).into_iter().filter(|(rule, _)| rule.as_str().starts_with("lander.")).collect();
    github_lists_an_unreviewed_pr(&garden);
    let second = tick(&garden, &restarted);

    let crashes: Vec<String> =
        [first, on_start, second].concat().into_iter().filter(|(_, o)| matches!(o, Outcome::Crashed(_))).map(|(rule, o)| format!("{rule}: {o:?}")).collect();
    assert_eq!(crashes, Vec::<String>::new());
    let reviews: Vec<Hand> = garden.record().hand_offs.into_iter().filter(|handed| handed.to == pr::brief::REVIEWER).map(|handed| handed.by).collect();
    assert_eq!(reviews, vec![Hand::Tendy(TendyId::from_static("lander"))], "the self-review is briefed once, at open, whatever D24's restart");
}

#[test]
fn edge_lander_a_self_review_its_receiver_refused_is_handed_again_on_d24s_next_tick() {
    let picks: Vec<&str> = pr::VERBS.into_iter().chain(["push"]).collect();
    let garden = Garden::new(
        vec![pr::toolset(), tool_hours::toolset(), unblock::toolset(), plan::toolset(), tickets::toolset()],
        vec![scarf_plan::scarf(), fixture::scarf("reviewer", &picks, Vec::new()), fixture::scarf("reads-nothing", &[], Vec::new())],
    );
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    placed_here(&garden);
    garden.bind(GardenId::from_static("garden"), pr::brief::REVIEWER, ScarfId::from_static("reads-nothing"));
    let lander = tendy(&garden);
    github_lists_an_unreviewed_pr(&garden);
    let refused = tick(&garden, &lander);

    garden.bind(GardenId::from_static("garden"), pr::brief::REVIEWER, ScarfId::from_static("reviewer"));
    github_lists_an_unreviewed_pr(&garden);
    let handed = tick(&garden, &lander);

    let crashes: Vec<String> =
        [refused, handed].concat().into_iter().filter(|(_, o)| matches!(o, Outcome::Crashed(_))).map(|(rule, o)| format!("{rule}: {o:?}")).collect();
    assert_eq!(crashes, Vec::<String>::new());
    let reviews = garden.record().hand_offs.into_iter().filter(|handed| handed.to == pr::brief::REVIEWER).count();
    assert_eq!(reviews, 1, "a self-review no Reviewer received is still owed; once means once received");
}

/// One open PR of `o/r` as GitHub lists it: its head, the branch it is based on, whether its
/// checks pass, and how its author stands with the repository.
struct Open {
    number: u64,
    head: String,
    base: &'static str,
    green: bool,
    fork: bool,
}

impl Open {
    fn trusted(number: u64, head: String, base: &'static str, green: bool) -> Open {
        Open { number, head, base, green, fork: false }
    }

    fn rollup(&self) -> Value {
        let state = if self.green { "SUCCESS" } else { "FAILURE" };
        json!({ "nodes": [{ "commit": { "statusCheckRollup": { "state": state } } }] })
    }
}

/// GitHub's answers to one read of `o/r` listing `prs`, each updated at `updated`.
fn github_lists(garden: &Garden, prs: &[Open], updated: &str) {
    let nodes: Vec<Value> = prs
        .iter()
        .map(|pr| {
            json!({
                "number": pr.number, "updatedAt": updated, "headRefOid": pr.head, "baseRefOid": head(0),
                "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": pr.rollup(),
            })
        })
        .collect();
    let list = ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": nodes } },
    } }));
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(list));
    for pr in prs {
        let n = pr.number;
        let detail = ok(json!({ "data": {
            "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
            "viewer": { "login": "tend-agent" },
            "repository": { "pullRequest": {
                "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/o/r/pull/{n}"),
                "author": { "__typename": "User", "login": "brian" }, "authorAssociation": "MEMBER", "isCrossRepository": pr.fork,
                "headRefOid": pr.head, "headRefName": format!("brian/pr-{n}"), "baseRefName": pr.base, "baseRefOid": head(0),
                "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": pr.rollup(),
                "reviewRequests": { "nodes": [] }, "reviews": start_of(Vec::new()), "timelineItems": start_of(Vec::new()),
                "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
            } },
        } }));
        garden.world().http.respond(Method::Post, GRAPHQL, Ok(detail));
    }
}

fn place(garden: &Garden, at: &'static str, prs: &[u64]) {
    let home = garden.wear(&ScarfId::from_static("reviewer")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    block_on(pr::place(&home, "o/r", &GardenId::from_static(at), prs, &[])).unwrap_or_else(|answer| panic!("{answer:?}"));
}

fn crashed(outcomes: &[(RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| matches!(outcome, Outcome::Crashed(_))).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

/// The garden's Reviewer and Fixer roles, each held by a live session D11 lists on the roster;
/// answers the Fixer's.
fn hold_the_roles(garden: &Garden) -> SessionId {
    let sessions = ["reviewer", "fixer"].map(|role| {
        let session = garden.bind(GardenId::from_static("garden"), RoleName::from_static(role), ScarfId::from_static(role));
        garden.roster().put(RosterEntry {
            id: session.clone(),
            callsign: format!("{role}-callsign"),
            scarf: ScarfId::from_static(role),
            garden: GardenId::from_static("garden"),
            host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
            worktree: None,
            state: WorkState::Working { verb: "building".to_owned() },
            parent: None,
        });
        session
    });
    let [_, fixer] = sessions;
    fixer
}

#[test]
fn edge_lander_a_pr_placed_in_another_garden_is_never_read_nor_tended_by_this_gardens_lander() {
    let garden = garden();
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    place(&garden, "elsewhere", &[1]);
    hold_the_roles(&garden);
    github_lists(&garden, &[Open::trusted(1, head(1), "main", true)], "2026-01-04T00:00:00Z");

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(unsettled(&outcomes), Vec::<String>::new(), "nothing placed here is no row of trouble in D24's log");
    assert!(garden.record().hand_offs.is_empty(), "another garden's PR reaches none of this garden's roles");
    assert!(garden.world().http.sent().is_empty(), "with nothing placed in its garden, a Lander D24 ticks spends no GitHub budget");
}

#[test]
fn edge_lander_a_tick_that_cannot_read_a_repository_with_prs_placed_here_fails_so_d24_shows_the_outage() {
    let garden = garden();
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    place(&garden, "garden", &[1]);
    hold_the_roles(&garden);

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(crashed(&outcomes), Vec::<String>::new());
    let failed = outcomes.iter().any(|(_, outcome)| matches!(outcome, Outcome::Failed(_)));
    assert!(failed, "GitHub answered nothing for o/r, so its placed PRs went untended; D24 shows an outage only for a run that failed: {outcomes:?}");
}

#[test]
fn edge_lander_a_placed_pr_that_turns_out_a_fork_reaches_no_agent_and_is_never_merged() {
    let garden = garden();
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    place(&garden, "garden", &[1]);
    hold_the_roles(&garden);
    let fork = Open { fork: true, ..Open::trusted(1, head(1), "main", true) };
    github_lists(&garden, &[fork], "2026-01-04T00:00:00Z");

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(crashed(&outcomes), Vec::<String>::new());
    assert!(garden.record().hand_offs.is_empty(), "a PR from a fork is left on the board, whatever placement was kept from before");
    let merges: Vec<String> = garden.world().http.sent().into_iter().map(|sent| sent.url).filter(|url| url.ends_with("/merge")).collect();
    assert_eq!(merges, Vec::<String>::new(), "a PR from a fork is never merged");
}

#[test]
fn edge_lander_mails_the_session_fixing_a_stacked_pr_once_per_moved_head_and_hands_the_fix_afresh_once_it_is_gone() {
    let garden = garden();
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    place(&garden, "garden", &[1, 2]);
    let fixer = hold_the_roles(&garden);
    let lander = tendy(&garden);
    let stack = |lower: &str| [Open::trusted(1, lower.to_owned(), "main", true), Open::trusted(2, head(2), "brian/pr-1", false)];
    let moves = [("a".repeat(40), "00"), ("b".repeat(40), "01"), ("b".repeat(40), "02"), ("c".repeat(40), "03"), ("c".repeat(40), "04")];
    let mut outcomes = Vec::new();
    let mut tick_at = |lower: &str, hour: &str| {
        github_lists(&garden, &stack(lower), &format!("2026-01-04T{hour}:00:00Z"));
        outcomes.extend(tick(&garden, &lander));
    };
    let [first, moved, still, ..] = &moves;
    tick_at(&first.0, first.1);
    tick_at(&moved.0, moved.1);
    tick_at(&still.0, still.1);
    let told: Vec<SessionId> = garden.record().mails.into_iter().map(|mail| mail.to).collect();

    garden.roster().remove(&fixer);
    for (lower, hour) in &moves[3..] {
        tick_at(lower, hour);
    }

    assert_eq!(crashed(&outcomes), Vec::<String>::new(), "a restack mail D26 refuses Gone is that PR's trouble, never a crash D24 counts");
    assert_eq!(told, vec![fixer.clone()], "the session fixing PR 2 hears once that PR 1 moved, and the first head seen is no move");
    let fixes = garden.record().hand_offs.into_iter().filter(|handed| handed.to == pr::brief::FIXER).count();
    assert_eq!(fixes, 2, "a fix whose session is gone is dropped, and the Fixer role is handed it afresh");
}
