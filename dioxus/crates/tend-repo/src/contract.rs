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
/// empty folder for its worktrees, and hands that commit in a worktree, as an agent would, and move
/// the remote on, as someone else's push would.
pub trait Bench: Send + Sync {
    fn remote(&self) -> Remote;
    fn base(&self) -> PathBuf;
    fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId>;
    fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId>;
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

/// One clone per remote; a branch in one worktree at a time; a worktree's new commits unpushed
/// until a ref holds them, archive refs included; a push sent only as a fast-forward or under a
/// lease that still holds; a removed worktree gone, with its branch kept.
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
    assert!(matches!(twice, Err(RepoFault::Taken { .. })), "one branch was checked out in two worktrees: {twice:?}");
    let fresh = done("unpushed", within(w, "unpushed", r.unpushed(&at)).await);
    assert!(fresh.is_empty(), "a fresh worktree has commits to send: {fresh:?}");

    let first = bench.commit(&at).await;
    let second = bench.commit(&at).await;
    let unpushed = done("unpushed", within(w, "unpushed", r.unpushed(&at)).await);
    assert_eq!(unpushed, vec![second, first], "the worktree's new commits, newest first, are not what is unpushed");
    let archive = Push { to: name(RefName::parse("refs/tend/archive/tend-contract")), lease: None };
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
