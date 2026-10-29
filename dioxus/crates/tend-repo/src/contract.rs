//! The suite every `Repo` adapter passes, against `FakeRepo` on every run and against git on a real
//! remote when a person runs it by hand. It panics, naming the clause, on the first one an adapter
//! breaks.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures::future::{Either, select};

use crate::{BoxFuture, Branch, CommitId, Push, RefName, Remote, Repo, RepoFault, World};

/// How long the suite waits for any one call before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(120);

/// What the suite needs beside the port: a remote with a default branch `main` it may send to, an
/// empty folder for its worktrees, and hands that change and commit in a worktree, as an agent would,
/// move the remote on, as someone else's push would, and cut this machine off from it and mend that.
pub trait Bench: Send + Sync {
    fn remote(&self) -> Remote;
    fn base(&self) -> PathBuf;
    /// Changes the worktree at `at` without committing, as an agent mid-edit leaves it.
    fn touch(&self, at: &Path);
    /// Commits every change in the worktree at `at`, and answers the commit.
    fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId>;
    /// Moves the remote's `branch` on by one commit someone else made, from its tip or from `main`
    /// when the remote has no `branch` yet, and answers the commit.
    fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId>;
    /// The remote cannot be reached from this machine until `mend`.
    fn cut(&self);
    fn mend(&self);
}

async fn within<T>(w: &World, call: &str, answer: BoxFuture<'_, T>) -> T {
    match select(answer, w.timers.sleep_until(w.clock.now() + WAIT)).await {
        Either::Left((answer, _)) => answer,
        Either::Right(_) => panic!("{call} did not answer within {} s", WAIT.as_secs()),
    }
}

fn done<T>(call: &str, answer: Result<T, RepoFault>) -> T {
    answer.unwrap_or_else(|fault| panic!("{call} failed: {fault:?}"))
}

fn name<T, E: std::fmt::Display>(parsed: Result<T, E>) -> T {
    parsed.unwrap_or_else(|error| panic!("{error}"))
}

/// One clone per remote, listed without the network; a remote cut off is unreachable to a fetch
/// and a push, clone or no clone, until it mends; a branch in one worktree at a time, refused naming
/// that worktree as it was added; a worktree of a branch the remote has starts at the remote's tip;
/// a worktree's new commits unpushed until a ref holds them, archive refs included; a push sent only
/// as a fast-forward or under a lease that still holds; a worktree with uncommitted changes kept; a
/// removed worktree gone, with its branch kept.
pub async fn repo(r: &dyn Repo, bench: &dyn Bench, w: &World) {
    let remote = bench.remote();
    let dir = done("ensure", within(w, "ensure", r.ensure(&remote)).await);
    let again = done("a second ensure", within(w, "a second ensure", r.ensure(&remote)).await);
    assert_eq!(again, dir, "a second ensure made a second clone");

    let work = name(Branch::parse("tend-contract"));
    let (at, other) = (bench.base().join("work"), bench.base().join("other"));
    done("add_worktree", within(w, "add_worktree", r.add_worktree(&dir, &work, &at)).await);
    let listed = done("worktrees", within(w, "worktrees", r.worktrees(&dir)).await);
    assert_eq!(listed, vec![(at.clone(), work.clone())], "the clone does not list just the worktree it added");
    let twice = within(w, "add_worktree", r.add_worktree(&dir, &work, &other)).await;
    assert_eq!(twice, Err(RepoFault::Taken { branch: work.clone(), at: at.clone() }), "a held branch was not refused naming where it is held");
    let fresh = done("unpushed", within(w, "unpushed", r.unpushed(&at)).await);
    assert!(fresh.is_empty(), "a fresh worktree has commits to send: {fresh:?}");

    let theirs = name(Branch::parse("tend-contract-theirs"));
    bench.advance(&theirs).await;
    done("an ensure after the remote moved", within(w, "ensure", r.ensure(&remote)).await);
    let tracking = bench.base().join("theirs");
    done("add_worktree of a branch the remote has", within(w, "add_worktree", r.add_worktree(&dir, &theirs, &tracking)).await);
    bench.commit(&tracking).await;
    let onto = Push { to: theirs.refname(), lease: None };
    done("a fast-forward push from a branch the remote has", within(w, "push", r.push(&tracking, &onto)).await);
    done("remove_worktree", within(w, "remove_worktree", r.remove_worktree(&tracking)).await);

    let first = bench.commit(&at).await;
    let second = bench.commit(&at).await;
    let unpushed = done("unpushed", within(w, "unpushed", r.unpushed(&at)).await);
    assert_eq!(unpushed, vec![second, first], "the worktree's new commits, newest first, are not what is unpushed");
    let archive = Push { to: name(RefName::parse("refs/tend/archive/tend-contract")), lease: None };
    bench.cut();
    let cut_off = within(w, "ensure", r.ensure(&remote)).await;
    assert!(matches!(cut_off, Err(RepoFault::Unreachable(_))), "an ensure of a remote that was cut off did not answer Unreachable: {cut_off:?}");
    let clones = done("clones", within(w, "clones", r.clones()).await);
    assert_eq!(clones, vec![(remote.clone(), dir.clone())], "the clones listed while the remote was cut off are not the one ensure made");
    let unsent = within(w, "push", r.push(&at, &archive)).await;
    assert!(matches!(unsent, Err(RepoFault::Unreachable(_))), "a push to a remote that was cut off did not answer Unreachable: {unsent:?}");
    bench.mend();
    assert_eq!(done("an ensure after a mend", within(w, "ensure", r.ensure(&remote)).await), dir, "an ensure after a mend made another clone");
    done("a push to an archive ref", within(w, "push", r.push(&at, &archive)).await);
    let archived = done("unpushed", within(w, "unpushed", r.unpushed(&at)).await);
    assert!(archived.is_empty(), "commits an archive ref holds still read as unpushed: {archived:?}");

    let moved = bench.advance(&work).await;
    let ours = work.refname();
    let behind = within(w, "push", r.push(&at, &Push { to: ours.clone(), lease: None })).await;
    assert!(matches!(behind, Err(RepoFault::Rejected { .. })), "a push that is not a fast-forward went without a lease: {behind:?}");
    done("a push under a lease that holds", within(w, "push", r.push(&at, &Push { to: ours.clone(), lease: Some(moved.clone()) })).await);
    let stale = within(w, "push", r.push(&at, &Push { to: ours.clone(), lease: Some(moved) })).await;
    assert!(matches!(stale, Err(RepoFault::Rejected { .. })), "a push under a lease that no longer holds went: {stale:?}");
    bench.commit(&at).await;
    done("a fast-forward push", within(w, "push", r.push(&at, &Push { to: ours, lease: None })).await);

    bench.touch(&at);
    let dirty = within(w, "remove_worktree", r.remove_worktree(&at)).await;
    assert_eq!(dirty, Err(RepoFault::Dirty(at.clone())), "a worktree with uncommitted changes was not refused Dirty");
    let still = done("worktrees", within(w, "worktrees", r.worktrees(&dir)).await);
    assert_eq!(still, vec![(at.clone(), work.clone())], "a worktree refused Dirty was not left in place");
    let last = bench.commit(&at).await;
    done("remove_worktree", within(w, "remove_worktree", r.remove_worktree(&at)).await);
    let left = done("worktrees", within(w, "worktrees", r.worktrees(&dir)).await);
    assert!(left.is_empty(), "a removed worktree is still listed: {left:?}");
    let gone = within(w, "remove_worktree", r.remove_worktree(&at)).await;
    assert!(matches!(gone, Err(RepoFault::Missing(_))), "a worktree was removed twice: {gone:?}");
    done("add_worktree after a remove", within(w, "add_worktree", r.add_worktree(&dir, &work, &other)).await);
    let kept = done("unpushed", within(w, "unpushed", r.unpushed(&other)).await);
    assert_eq!(kept, vec![last], "a removed worktree's branch lost the commit it had not sent");
    done("remove_worktree", within(w, "remove_worktree", r.remove_worktree(&other)).await);
}
