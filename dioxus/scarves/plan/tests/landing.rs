#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::time::Duration;

use futures::executor::block_on;
use pr::brief::{BUILDER, FIXER, REVIEWER};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::{ActionId, WorkState};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, GardenId, Hand, MachineId, Outcome, RoleName, RosterEntry, ScarfId, SessionId, SettingId};

const GRAPHQL: &str = "https://api.github.com/graphql";
const HERE: GardenId = GardenId::from_static("garden");

fn ok(status: u16, body: Value) -> HttpResponse {
    HttpResponse { status, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head(n: u64, version: u32) -> String {
    format!("{n:0>20}{version:0>20}")
}

fn branch(n: u64) -> String {
    format!("brian/pr-{n}")
}

/// One open PR as GitHub shows it.
#[derive(Clone)]
struct Pr {
    n: u64,
    approved: bool,
    ci: &'static str,
    mergeable: &'static str,
    /// The PR whose branch it is stacked on, if any.
    base: Option<u64>,
    version: u32,
    /// The head lives on a fork.
    fork: bool,
    /// How GitHub ties the author to the repository.
    association: &'static str,
    draft: bool,
    /// Its open review threads, by id, each opened by the review bot (`true`) or a person.
    threads: Vec<(&'static str, bool)>,
}

fn red(n: u64) -> Pr {
    Pr {
        n,
        approved: false,
        ci: "FAILURE",
        mergeable: "MERGEABLE",
        base: None,
        version: 1,
        fork: false,
        association: "MEMBER",
        draft: false,
        threads: Vec::new(),
    }
}

fn landable(n: u64) -> Pr {
    Pr {
        n,
        approved: true,
        ci: "SUCCESS",
        mergeable: "MERGEABLE",
        base: None,
        version: 1,
        fork: false,
        association: "MEMBER",
        draft: false,
        threads: Vec::new(),
    }
}

fn detail(pr: &Pr) -> HttpResponse {
    let page = json!({ "hasPreviousPage": false, "startCursor": null });
    let approval = json!({ "id": format!("R{}", pr.n), "author": { "__typename": "User", "login": "ana" }, "state": "APPROVED", "body": "", "commit": { "oid": head(pr.n, pr.version) } });
    let reviews: Vec<Value> = pr.approved.then_some(approval).into_iter().collect();
    let opener = |bot: bool| if bot { json!({ "__typename": "Bot", "login": "coderabbitai" }) } else { json!({ "__typename": "User", "login": "ana" }) };
    let threads: Vec<Value> =
        pr.threads.iter().map(|(id, bot)| json!({ "id": id, "isResolved": false, "comments": { "nodes": [{ "author": opener(*bot) }] } })).collect();
    let pull = json!({
        "id": format!("PR_{}", pr.n), "number": pr.n, "title": format!("PR {}", pr.n), "url": format!("https://github.com/o/r/pull/{}", pr.n),
        "author": { "__typename": "User", "login": "brian" }, "authorAssociation": pr.association, "isCrossRepository": pr.fork, "labels": { "nodes": [] },
        "headRefOid": head(pr.n, pr.version), "headRefName": branch(pr.n), "baseRefName": pr.base.map_or_else(|| "main".to_owned(), branch), "baseRefOid": head(1000, 1),
        "isDraft": pr.draft, "mergeable": pr.mergeable, "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": pr.ci } } }] },
        "reviewRequests": { "nodes": [] }, "reviews": { "pageInfo": page, "nodes": reviews }, "timelineItems": { "pageInfo": page, "nodes": [] },
        "comments": { "nodes": [] }, "reviewThreads": { "nodes": threads },
    });
    ok(
        200,
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "viewer": { "login": "tend-agent" }, "repository": { "pullRequest": pull } } }),
    )
}

/// GitHub answers one tick 11 minutes after the last, so every PR is read again: the list, each
/// PR's detail (`None` for a read that fails) and, for a PR that may land, the merge's own read and
/// the merge.
fn github_shows(garden: &Garden, prs: &[Option<Pr>]) {
    github_lists(garden, prs);
    let http = &garden.world().http;
    for pr in prs.iter().flatten().filter(|pr| pr.approved && pr.ci == "SUCCESS" && !pr.draft) {
        http.respond(Method::Post, GRAPHQL, Ok(detail(pr)));
        http.respond(Method::Put, format!("https://api.github.com/repos/o/r/pulls/{}/merge", pr.n), Ok(ok(200, json!({ "merged": true }))));
    }
}

/// GitHub answers the reads of one tick 11 minutes after the last: the list and each PR's detail.
fn github_lists(garden: &Garden, prs: &[Option<Pr>]) {
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    let listed: Vec<Value> = prs
        .iter()
        .enumerate()
        .map(|(at, pr)| {
            let (n, version) = pr.as_ref().map_or((900 + at as u64, 1), |pr| (pr.n, pr.version));
            json!({ "number": n, "updatedAt": "2026-01-01T00:00:00Z", "headRefOid": head(n, version), "baseRefOid": head(1000, 1), "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": { "nodes": [] } })
        })
        .collect();
    let list = json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": listed } } } });
    http.respond(Method::Post, GRAPHQL, Ok(ok(200, list)));
    for pr in prs {
        http.respond(Method::Post, GRAPHQL, Ok(pr.as_ref().map_or_else(|| ok(502, json!({})), detail)));
    }
}

/// Places `prs` of `o/r` in `garden`, as Home's GitHub Tendy does.
fn place(garden: &Garden, to: GardenId, prs: &[u64]) {
    let home = garden.wear_as(&ScarfId::from_static("home"), Hand::Tend).unwrap();
    block_on(pr::place(&home, "o/r", &to, prs, &[])).unwrap();
}

/// A garden with the Lander, `o/r` managed with PRs 7 and 8 placed in it, and a Builder, a Fixer
/// and a Reviewer holding their roles; answers the Fixer.
fn garden() -> (Garden, SessionId) {
    let fixing = ["pr.view", "pr.logs", "pr.reply", "pr.progress", "pr.report_fix", "push"];
    let (builder, fixer) = (fixture::scarf("builder", &fixing, Vec::new()), fixture::scarf("fixer", &fixing, Vec::new()));
    let reviewer = fixture::scarf("reviewer", &["pr.view", "pr.diff", "pr.logs", "pr.owes", "pr.gates", "pr.report_review"], Vec::new());
    let toolsets = vec![pr::toolset(), push::toolset(), tool_hours::toolset(), unblock::toolset(), plan::toolset(), tickets::toolset()];
    let garden = Garden::new(
        toolsets,
        vec![scarf_plan::scarf(), builder, fixer, reviewer, fixture::scarf("home", &["pr.place", "pr.merge_rules", "pr.edit", "pr.set_gate"], Vec::new())],
    );
    garden.choose(SettingId::from_static("github.token"), json!("t0ken"));
    garden.choose(SettingId::from_static("github.repositories"), json!(["o/r"]));
    garden.bind(HERE, BUILDER, ScarfId::from_static("builder"));
    let fixer = garden.bind(HERE, FIXER, ScarfId::from_static("fixer"));
    garden.bind(HERE, REVIEWER, ScarfId::from_static("reviewer"));
    place(&garden, HERE, &[7, 8]);
    (garden, fixer)
}

fn lander(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("plan"), Hand::Tend).unwrap()
}

fn emit(garden: &Garden, event: Event) -> Vec<Outcome> {
    block_on(garden.emit(&lander(garden), event)).into_iter().filter(|(rule, _)| rule.as_str().starts_with("lander.")).map(|(_, outcome)| outcome).collect()
}

fn tick(garden: &Garden) -> Vec<Outcome> {
    let at = garden.world().clock.wall();
    emit(garden, Event::Tick { at })
}

fn handed(garden: &Garden) -> Vec<(RoleName, String)> {
    garden.record().hand_offs.iter().map(|handed| (handed.to.clone(), handed.work.title.clone())).collect()
}

fn merges(garden: &Garden) -> usize {
    garden.world().http.sent().iter().filter(|sent| sent.method == Method::Put && sent.url.ends_with("/merge")).count()
}

#[test]
fn a_pr_meeting_every_gate_lands_in_working_hours_and_waits_outside_them() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(landable(7))]);
    assert_eq!(tick(&garden), vec![Outcome::Settled]);
    assert_eq!(merges(&garden), 1);

    let (garden, _) = self::garden();
    garden.choose(SettingId::from_static("hours.week"), json!({ "zone": "UTC", "days": [1, 2, 3, 4, 5], "start": 14, "end": 18 }));
    github_shows(&garden, &[Some(landable(7))]);
    tick(&garden);
    assert_eq!(merges(&garden), 0, "09:00 is outside 14 to 18");
    assert!(handed(&garden).is_empty(), "a PR that may land owes nothing");
}

#[test]
fn a_pr_owing_a_fix_goes_to_the_fixer_once_per_set_of_obligations_after_its_one_self_review() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);
    assert_eq!(handed(&garden), vec![(REVIEWER, "o/r#7".to_owned()), (FIXER, "o/r#7".to_owned())]);
    assert!(garden.record().hand_offs[1].work.brief.text.contains("It owes: failing CI"));

    github_shows(&garden, &[Some(Pr { mergeable: "CONFLICTING", ..red(7) })]);
    tick(&garden);

    assert_eq!(handed(&garden).len(), 3, "the conflict is new to it, the self-review is not: {:?}", handed(&garden));
    assert_eq!(handed(&garden)[2].0, FIXER);
}

// traces: S6 keep "What a PR owes goes to its garden's Fixer"
#[test]
fn review_findings_red_ci_and_a_conflict_go_to_the_fixer_and_never_to_the_builder() {
    let (garden, _) = garden();
    let owing = [Pr { ci: "SUCCESS", threads: vec![("T1", false)], ..red(7) }, red(7), Pr { ci: "SUCCESS", mergeable: "CONFLICTING", ..red(7) }];
    for pr in owing {
        github_shows(&garden, &[Some(pr)]);
        tick(&garden);
    }

    let fixes: Vec<(RoleName, String)> =
        garden.record().hand_offs.into_iter().filter(|handed| handed.to != REVIEWER).map(|handed| (handed.to, handed.work.brief.text)).collect();
    assert_eq!(fixes.iter().map(|(role, _)| role.clone()).collect::<Vec<_>>(), [FIXER, FIXER, FIXER], "{fixes:?}");
    for (owed, (_, brief)) in ["thread awaits author", "failing CI", "conflict with base"].into_iter().zip(&fixes) {
        assert!(brief.contains(owed), "{owed}: {brief}");
    }
}

#[test]
fn one_pr_that_cannot_be_read_troubles_no_other() {
    let (garden, _) = garden();
    github_shows(&garden, &[None, Some(red(7))]);

    assert_eq!(tick(&garden), vec![Outcome::Settled]);

    assert_eq!(handed(&garden), vec![(REVIEWER, "o/r#7".to_owned()), (FIXER, "o/r#7".to_owned())]);
}

#[test]
fn a_stalled_fixer_is_aborted_then_its_fix_is_handed_again() {
    let (garden, fixer) = garden();
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);
    let stalled = || Event::SessionChanged { session: fixer.clone(), state: WorkState::Stalled { silent_for: Duration::from_secs(30 * 60) } };

    assert_eq!(emit(&garden, stalled()), vec![Outcome::Settled]);
    assert_eq!(handed(&garden).len(), 2, "the first rung aborts; nothing is handed again");
    emit(&garden, stalled());
    emit(&garden, Event::SessionChanged { session: fixer.clone(), state: WorkState::StoppedByDaemon });

    let hand_offs = garden.record().hand_offs;
    assert_eq!(hand_offs.len(), 3, "the retry hands the fix again, a daemon stop climbs nothing: {hand_offs:?}");
    assert_eq!((&hand_offs[2].to, &hand_offs[2].work.brief), (&FIXER, &hand_offs[1].work.brief));
}

// traces: S6 test "A stalled Fixer's climb ends once its PR's head moves, so a later stall starts at the first rung again"
#[test]
fn a_stall_climb_ends_once_the_fix_pushes_a_new_head() {
    let (garden, fixer) = garden();
    let conflicting = |version| Pr { mergeable: "CONFLICTING", ci: "SUCCESS", version, ..red(7) };
    let stalled = || Event::SessionChanged { session: fixer.clone(), state: WorkState::Stalled { silent_for: Duration::from_secs(30 * 60) } };
    github_shows(&garden, &[Some(conflicting(1))]);
    tick(&garden);
    emit(&garden, stalled());

    github_shows(&garden, &[Some(conflicting(2))]);
    tick(&garden);
    emit(&garden, stalled());

    assert_eq!(handed(&garden).len(), 2, "the push ended the climb, so the stall after it aborts again rather than retrying: {:?}", handed(&garden));
}

// traces: S6 not "Leases"
#[test]
fn the_lander_takes_no_lease_on_a_pr_it_hands_on() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);

    let cx = lander(&garden);
    let kept = cx.store().keys();
    assert!(kept.iter().all(|key| !key.contains("lease") && !key.contains("lock")), "{kept:?}");
    let scarf = scarf_plan::scarf();
    assert!(scarf.tools.iter().all(|tool| tool.as_str() != "pr.claim"));
}

// traces: S6 not "revise requests"
#[test]
fn a_revise_asked_by_mail_or_press_moves_nothing() {
    let (garden, _) = garden();
    let pressed = Event::Pressed { action: ActionId::from_static("revise"), input: json!({ "pr": 7 }), by: Hand::Person };

    assert_eq!(emit(&garden, Event::Mail { from: Hand::Person, body: "revise o/r#7".to_owned() }), Vec::<Outcome>::new());
    assert!(matches!(emit(&garden, pressed)[..], [Outcome::Failed(_)]));
    assert!(handed(&garden).is_empty());
    assert!(scarf_plan::scarf().tools.iter().all(|tool| !tool.as_str().contains("revise")));
}

// traces: S6 not "the lead"
#[test]
fn work_goes_to_the_fixer_and_reviewer_roles_never_to_a_lead() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(7)), Some(red(8))]);

    tick(&garden);

    let roles: Vec<RoleName> = handed(&garden).into_iter().map(|(role, _)| role).collect();
    assert_eq!(roles.len(), 4);
    assert!(roles.iter().all(|role| *role == FIXER || *role == REVIEWER), "{roles:?}");
}

// traces: S6 not "KI-3 empty presses"
#[test]
fn a_press_the_lander_never_drew_is_refused_never_an_empty_success() {
    let (garden, _) = garden();
    let pressed = Event::Pressed { action: ActionId::from_static("land"), input: json!({}), by: Hand::Person };

    let outcomes = emit(&garden, pressed);

    assert!(matches!(&outcomes[..], [Outcome::Failed(refusal)] if refusal.why == "the Lander has no press land"), "{outcomes:?}");
}

#[test]
fn a_pr_placed_in_no_garden_or_in_another_is_left_alone() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(9)), Some(landable(10))]);
    tick(&garden);
    assert!(handed(&garden).is_empty(), "PRs 9 and 10 are placed nowhere: {:?}", handed(&garden));
    assert_eq!(merges(&garden), 0);

    let (garden, _) = self::garden();
    place(&garden, GardenId::from_static("elsewhere"), &[7]);
    tick(&garden);

    assert!(handed(&garden).is_empty(), "o/r's PRs are placed in another garden, whose Lander tends them");
    assert!(garden.world().http.sent().is_empty(), "with nothing placed here, o/r is not read");
}

/// PR 2 stacked on PR 1, PR 3 stacked on PR 2, PRs 1 and 2 at head `version`; each owes a fix.
fn stack(version: u32) -> [Option<Pr>; 3] {
    [Some(Pr { version, ..red(1) }), Some(Pr { base: Some(1), version, ..red(2) }), Some(Pr { base: Some(2), ..red(3) })]
}

/// The garden of `garden()` with the stack placed and its Fixer on the roster.
fn stacked() -> (Garden, SessionId) {
    let (garden, fixer) = garden();
    place(&garden, HERE, &[1, 2, 3]);
    garden.roster().put(RosterEntry {
        id: fixer.clone(),
        callsign: "fixer-callsign".to_owned(),
        scarf: ScarfId::from_static("fixer"),
        garden: HERE,
        host: MachineId::parse("mac").unwrap(),
        worktree: None::<PathBuf>,
        state: WorkState::Idle,
        parent: None,
    });
    (garden, fixer)
}

#[test]
fn the_fixer_fixing_a_stacked_pr_is_told_to_restack_bottom_up_once_per_head_the_pr_below_moves_to() {
    let (garden, fixer) = stacked();
    let [a, b, c] = stack(1);
    github_shows(&garden, &[c, b, a]);
    tick(&garden);
    assert!(garden.record().mails.is_empty(), "a stack seen for the first time is told nothing");

    for _ in 0..2 {
        let [a, b, c] = stack(2);
        github_shows(&garden, &[c, b, a]);
        tick(&garden);
    }

    let mails: Vec<String> = garden.record().mails.iter().map(|mail| mail.body.clone()).collect();
    assert_eq!(
        mails,
        vec![format!("PR o/r#1 moved to {}: rebase o/r#2 onto it.", head(1, 2)), format!("PR o/r#2 moved to {}: rebase o/r#3 onto it.", head(2, 2))]
    );
    assert!(garden.record().mails.iter().all(|mail| mail.to == fixer));
}

// traces: S3 test "A tick whose state names a session that is gone gets Gone for that item, drops the reference and finishes the pass (report 145)"
#[test]
fn a_restack_for_a_fixer_that_is_gone_drops_its_fix_and_the_pass_goes_on() {
    let (garden, fixer) = stacked();
    let [a, b, c] = stack(1);
    github_shows(&garden, &[c, b, a]);
    tick(&garden);
    garden.roster().remove(&fixer);
    let [a, b, c] = stack(2);
    github_shows(&garden, &[c, b, a]);

    assert_eq!(tick(&garden), vec![Outcome::Settled]);

    assert!(garden.record().mails.is_empty(), "the garden refused both mails Gone");
    let kept = lander(&garden).store().keys();
    let fixing: Vec<&String> = kept.iter().filter(|key| key.starts_with("fixing:")).collect();
    assert_eq!(fixing, vec!["fixing:o/r#1"], "PRs 2 and 3 were both tried and their fixes dropped, so the next tick hands them afresh");
}

// traces: S6 keep "Only a trusted PR reaches an agent"
#[test]
fn a_placed_pr_from_a_fork_or_by_a_contributor_reaches_no_agent_and_never_lands() {
    let (garden, _) = garden();
    place(&garden, HERE, &[7, 8, 9]);
    let fork = Pr { fork: true, association: "OWNER", ..landable(7) };
    let outsider = Pr { association: "CONTRIBUTOR", ..red(8) };
    github_shows(&garden, &[Some(fork), Some(outsider), Some(red(9))]);

    assert_eq!(tick(&garden), vec![Outcome::Settled]);

    assert_eq!(handed(&garden), vec![(REVIEWER, "o/r#9".to_owned()), (FIXER, "o/r#9".to_owned())], "only the member's PR reaches the Reviewer and the Builder");
    assert_eq!(merges(&garden), 0, "a fork's PR is never landed by the Lander");
}

#[test]
fn a_forks_branch_never_joins_a_stack_so_no_fixer_is_told_to_restack_onto_it() {
    let (garden, _) = stacked();
    let forked = |version| {
        let [a, b, c] = stack(version);
        [a.map(|pr| Pr { fork: true, ..pr }), b, c]
    };
    github_shows(&garden, &forked(1));
    tick(&garden);

    github_shows(&garden, &forked(2));
    tick(&garden);

    let mails: Vec<String> = garden.record().mails.iter().map(|mail| mail.body.clone()).collect();
    assert_eq!(mails, vec![format!("PR o/r#2 moved to {}: rebase o/r#3 onto it.", head(2, 2))], "a fork's PR 1 moved, and no Builder was told");
}

/// GitHub answers T3's keep of a PR's merge rules, which judges from the facts the tick read:
/// `mutations` writes.
fn github_keeps(garden: &Garden, mutations: usize) {
    for _ in 0..mutations {
        garden.world().http.respond(Method::Post, GRAPHQL, Ok(ok(200, json!({ "data": {} }))));
    }
}

fn sent(garden: &Garden, method: Method, url: &str) -> Vec<Value> {
    garden.world().http.sent().iter().filter(|sent| sent.method == method && sent.url == url).map(|sent| serde_json::from_slice(&sent.body).unwrap()).collect()
}

// traces: S6 keep "The Lander keeps each placed PR's merge rules every tick"
// traces: S6 test "A PR meeting every gate with a merge rule unmet stays unmerged and drafted, with nothing of the rule on GitHub"
#[test]
fn a_landable_pr_waits_on_its_merge_rules_and_lands_once_the_person_clears_them() {
    let (garden, _) = garden();
    let person = garden.wear_as(&ScarfId::from_static("home"), Hand::Person).unwrap();
    let at = pr::PrRef { repo: "o/r".to_owned(), number: 7 };
    let outside = |garden: &Garden| garden.world().http.sent().iter().filter(|sent| sent.url.contains("/statuses/") || sent.method == Method::Patch).count();
    block_on(pr::merge_rules(&person, &at, &["note: wait for the launch".to_owned()])).into_done().unwrap();

    github_lists(&garden, &[Some(landable(7))]);
    github_keeps(&garden, 1);
    tick(&garden);

    assert_eq!(merges(&garden), 0, "the note holds it");
    let wrote = |mutation: &str| sent(&garden, Method::Post, GRAPHQL).iter().filter(|sent| sent["query"].as_str().unwrap().contains(mutation)).count();
    assert_eq!(wrote("convertPullRequestToDraft"), 1, "an approved PR with a rule unmet goes back to draft");

    block_on(pr::merge_rules(&person, &at, &[])).into_done().unwrap();
    let held = Pr { draft: true, ..landable(7) };
    github_lists(&garden, &[Some(held.clone())]);
    github_keeps(&garden, 1);
    tick(&garden);

    assert_eq!(wrote("markPullRequestReadyForReview"), 1, "Tend readies the draft it made");
    assert_eq!(outside(&garden), 0, "no status and no body edit, ever");

    github_shows(&garden, &[Some(landable(7))]);
    tick(&garden);

    assert_eq!(merges(&garden), 1, "the rules are gone and Tend readied its draft, so it lands");
}

// traces: S6 test "A PR the person drafted stays unmerged once it is ready and green again, until their own Merge press"
#[test]
fn a_pr_the_person_drafted_is_not_landed_when_it_is_ready_again() {
    let (garden, _) = garden();
    let person = garden.wear_as(&ScarfId::from_static("home"), Hand::Person).unwrap();
    let at = pr::PrRef { repo: "o/r".to_owned(), number: 7 };
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(detail(&landable(7))));
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(ok(200, json!({ "data": {} }))));
    block_on(pr::edit(&person, &at, &pr::Edit { ready: Some(false), ..pr::Edit::default() })).into_done().unwrap();

    github_shows(&garden, &[Some(landable(7))]);
    tick(&garden);

    assert_eq!(merges(&garden), 0, "the person's Draft press holds it until their Merge press");
}

// traces: S6 test "A landable PR with a named gate open is put back to draft and not landed"
#[test]
fn a_gated_landable_pr_goes_back_to_draft_and_is_not_landed() {
    let (garden, _) = garden();
    let person = garden.wear_as(&ScarfId::from_static("home"), Hand::Person).unwrap();
    let at = pr::PrRef { repo: "o/r".to_owned(), number: 7 };
    block_on(pr::set_gate(&person, &at, "attack", "attack-round")).into_done().unwrap();
    github_lists(&garden, &[Some(landable(7))]);
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(ok(200, json!({ "data": {} }))));

    tick(&garden);

    assert_eq!(merges(&garden), 0, "the gate holds it");
    let drafted = sent(&garden, Method::Post, GRAPHQL).iter().filter(|sent| sent["query"].as_str().unwrap().contains("convertPullRequestToDraft")).count();
    assert_eq!(drafted, 1);
}

/// A PR that owes only review threads: green, mergeable, not approved, with `threads` open.
fn threaded(version: u32, threads: &[(&'static str, bool)]) -> Pr {
    Pr { ci: "SUCCESS", version, threads: threads.to_vec(), ..red(7) }
}

fn fixes(garden: &Garden) -> Vec<String> {
    garden.record().hand_offs.iter().filter(|handed| handed.to == FIXER).map(|handed| handed.work.brief.text.clone()).collect()
}

fn owes_kept(garden: &Garden) -> Value {
    lander(garden).store().get("fixing:o/r#7").unwrap()["owes"].clone()
}

fn fix_these_presses(garden: &Garden) -> Vec<Value> {
    let drawn = garden.record().draws.into_iter().rev().find(|drawn| drawn.region.as_str() == "buttons");
    let Some(tend_sdk::wire::View::Stack(stack)) = drawn.map(|drawn| drawn.view) else { return Vec::new() };
    stack.items.into_iter().map(|item| serde_json::to_value(item).unwrap()).collect()
}

const BOTS: [(&str, bool); 5] = [("B1", true), ("B2", true), ("B3", true), ("B4", true), ("B5", true)];

// traces: S6 keep "A fixer pauses after"
// traces: S6 test "Three fix rounds in a row that only answer review bots, then a fourth bot finding hands nothing"
#[test]
fn three_bot_only_rounds_then_a_fourth_bot_finding_hands_nothing_and_waits_on_a_fix_these_press() {
    let (garden, _) = garden();
    for n in 1..=4 {
        github_shows(&garden, &[Some(threaded(1, &BOTS[..n]))]);
        tick(&garden);
    }

    assert_eq!(fixes(&garden).len(), 3, "the fourth bot-only round waits");
    let presses = fix_these_presses(&garden);
    assert_eq!(presses.len(), 1, "{presses:?}");
    assert!(presses[0].to_string().contains("Fix these on o/r#7"), "{presses:?}");
}

// traces: S6 test "The bot pause holds across a head move and a round owed to a person, which is still handed"
#[test]
fn a_paused_pr_stays_paused_across_a_head_move_and_still_hands_what_a_person_owes_it() {
    let (garden, _) = garden();
    for n in 1..=4 {
        github_shows(&garden, &[Some(threaded(1, &BOTS[..n]))]);
        tick(&garden);
    }

    github_shows(&garden, &[Some(threaded(2, &BOTS))]);
    tick(&garden);
    assert_eq!(fixes(&garden).len(), 3, "a squash moved the head; the pause holds");

    let mut mixed = BOTS.to_vec();
    mixed.push(("H1", false));
    github_shows(&garden, &[Some(threaded(2, &mixed))]);
    tick(&garden);

    assert_eq!(fixes(&garden).len(), 4, "the person's thread is handed");
    assert_eq!(owes_kept(&garden), json!(["thread:H1"]), "and only it: the bots' findings still wait");
    github_shows(&garden, &[Some(threaded(3, &BOTS))]);
    tick(&garden);
    assert_eq!(fixes(&garden).len(), 4, "the round for a person lifted nothing");
}

// traces: S6 test "Only the person's Fix these press lifts the bot pause"
#[test]
fn only_the_persons_fix_these_press_lifts_the_pause_and_hands_the_waiting_bot_findings() {
    let (garden, _) = garden();
    for n in 1..=4 {
        github_shows(&garden, &[Some(threaded(1, &BOTS[..n]))]);
        tick(&garden);
    }
    let press = |by: Hand| Event::Pressed { action: ActionId::from_static("fix-these"), input: json!({ "repo": "o/r", "number": 7 }), by };

    assert!(matches!(emit(&garden, press(Hand::Tend))[..], [Outcome::Failed(_)]), "another hand's press is refused");
    assert_eq!(emit(&garden, press(Hand::Person)), vec![Outcome::Settled]);
    assert!(fix_these_presses(&garden).is_empty(), "the press leaves the board");
    github_shows(&garden, &[Some(threaded(1, &BOTS[..4]))]);
    tick(&garden);

    assert_eq!(fixes(&garden).len(), 4, "the waiting bot findings are handed");
    assert_eq!(owes_kept(&garden), json!(["thread:B1", "thread:B2", "thread:B3", "thread:B4"]));
}

/// `session` on the roster wearing `scarf` in the Lander's garden, in `state`.
fn rostered(garden: &Garden, session: &SessionId, scarf: &'static str, state: WorkState) {
    garden.roster().put(RosterEntry {
        id: session.clone(),
        callsign: format!("{scarf}-callsign"),
        scarf: ScarfId::from_static(scarf),
        garden: HERE,
        host: MachineId::parse("mac").unwrap(),
        worktree: None::<PathBuf>,
        state,
        parent: None,
    });
}

// traces: S6 keep "Once a PR it landed merges, the Lander ends the resting sessions it handed that PR to"
#[test]
fn once_its_pr_merges_the_lander_ends_the_resting_holders_it_handed_it_to_that_hold_no_other_pr() {
    let (garden, fixer) = garden();
    let reviewer = garden.bind(HERE, REVIEWER, ScarfId::from_static("reviewer"));
    rostered(&garden, &fixer, "fixer", WorkState::Idle);
    rostered(&garden, &reviewer, "reviewer", WorkState::Working { verb: "reading".to_owned() });
    let lander = garden.wear_as(&ScarfId::from_static("plan"), Hand::Tendy(tend_sdk::TendyId::parse("t-lander").unwrap())).unwrap();
    let tick = |prs: &[Option<Pr>]| {
        github_shows(&garden, prs);
        let at = garden.world().clock.wall();
        block_on(garden.emit(&lander, Event::Tick { at }))
    };
    let ended = || garden.record().ends;

    tick(&[Some(red(7)), Some(red(8))]);
    tick(&[Some(landable(7)), Some(red(8))]);
    assert_eq!(merges(&garden), 1);
    assert!(ended().is_empty(), "both still hold o/r#8: {:?}", ended());

    tick(&[Some(landable(8))]);
    assert_eq!(merges(&garden), 2);
    assert_eq!(ended().iter().map(|(session, _)| session.clone()).collect::<Vec<_>>(), [fixer], "the resting Fixer ends, the working Reviewer keeps working");
    assert!(ended()[0].1.contains("o/r#8 merged"), "{:?}", ended());
    assert!(garden.roster().roster().get(&reviewer).is_some());
}

/// GitHub answers the Lander's read of `o/r`'s merged PRs.
fn github_merged(garden: &Garden, merged: &[u64]) {
    let nodes: Vec<Value> = merged
        .iter()
        .map(|n| json!({ "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/o/r/pull/{n}"), "state": "MERGED", "isDraft": false, "headRefName": branch(*n), "baseRefName": "main", "headRefOid": head(*n, 1) }))
        .collect();
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(ok(200, json!({ "data": { "repository": { "pullRequests": { "nodes": nodes } } } }))));
}

// traces: S6 keep "Once a PR it handed someone merges, by its own merge or another hand's, the Lander ends the resting sessions it handed that PR to"
#[test]
fn a_pr_merged_by_another_hand_ends_its_resting_holders_and_one_closed_unmerged_ends_no_one() {
    let (garden, fixer) = garden();
    let reviewer = garden.bind(HERE, REVIEWER, ScarfId::from_static("reviewer"));
    rostered(&garden, &fixer, "fixer", WorkState::Idle);
    rostered(&garden, &reviewer, "reviewer", WorkState::Working { verb: "reading".to_owned() });
    let lander = garden.wear_as(&ScarfId::from_static("plan"), Hand::Tendy(tend_sdk::TendyId::parse("t-lander").unwrap())).unwrap();
    let tick = |prs: &[Option<Pr>], merged: Option<&[u64]>| {
        github_lists(&garden, prs);
        if let Some(merged) = merged {
            github_merged(&garden, merged);
        }
        let at = garden.world().clock.wall();
        block_on(garden.emit(&lander, Event::Tick { at }))
    };
    let ended = || garden.record().ends;

    tick(&[Some(red(7)), Some(red(8))], None);
    tick(&[Some(red(8))], Some(&[]));
    assert!(ended().is_empty(), "o/r#7 closed unmerged, and both still hold o/r#8: {:?}", ended());

    tick(&[], Some(&[8, 5]));
    assert_eq!(ended().iter().map(|(session, _)| session.clone()).collect::<Vec<_>>(), [fixer], "the resting Fixer ends, the working Reviewer keeps working");
    assert!(ended()[0].1.contains("o/r#8 merged"), "{:?}", ended());
    assert_eq!(merges(&garden), 0, "the Lander merged nothing of its own");
}
