#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use tend_repo::{Branch, FakeRepo, Push, RefName, Remote, Repo, RepoFault};
use tend_wire::next::SessionId;
use tend_worktrees::{CheckoutRefusal, CheckoutSpec, Released, Root, Worktree, Worktrees};

fn remote() -> Remote {
    Remote::parse("ssh://git.example/hours.git").unwrap()
}

fn branch(name: &str) -> Branch {
    Branch::parse(name).unwrap()
}

fn session(id: &str) -> SessionId {
    SessionId::parse(id).unwrap()
}

fn spec(name: &str) -> CheckoutSpec {
    CheckoutSpec { remote: remote(), branch: branch(name) }
}

fn root() -> Root {
    Root::parse(Path::new("/home/tend/worktrees")).unwrap()
}

fn served() -> (FakeRepo, Worktrees) {
    let repo = FakeRepo::default();
    repo.serve(&remote());
    let worktrees = Worktrees::new(Arc::new(repo.clone()), root());
    (repo, worktrees)
}

#[tokio::test]
async fn two_tendies_on_one_repository_share_one_clone() {
    let (repo, worktrees) = served();

    let one = worktrees.checkout(&session("s-1"), spec("one")).await.unwrap();
    let two = worktrees.checkout(&session("s-2"), spec("two")).await.unwrap();

    assert_eq!(repo.clones().await.unwrap().len(), 1);
    let mut held = worktrees.held().await.unwrap();
    held.sort_by(|a, b| a.path.cmp(&b.path));
    assert_eq!(held, vec![one, two]);
}

#[tokio::test]
async fn a_branch_committed_in_one_worktree_is_visible_in_the_next_with_no_fetch() {
    let (repo, worktrees) = served();
    let first = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();
    let made = repo.commit(&first.path).unwrap();
    repo.remove_worktree(&first.path).await.unwrap();
    repo.cut(&remote());

    let second = worktrees.checkout(&session("s-2"), spec("feature")).await.unwrap();
    repo.mend(&remote());

    assert_eq!(repo.unpushed(&second.path).await.unwrap(), vec![made]);
}

#[tokio::test]
async fn a_checkout_with_no_clone_and_the_remote_cut_off_is_refused_unreachable() {
    let (repo, worktrees) = served();
    repo.cut(&remote());

    let refused = worktrees.checkout(&session("s-1"), spec("feature")).await;

    assert!(matches!(refused, Err(CheckoutRefusal::Repo(RepoFault::Unreachable(_)))), "{refused:?}");
}

#[tokio::test]
async fn a_checkout_starts_a_branch_the_remote_gained_since_the_clone_at_its_tip() {
    let (repo, worktrees) = served();
    worktrees.checkout(&session("s-1"), spec("one")).await.unwrap();
    repo.advance(&remote(), &branch("theirs")).unwrap();

    let theirs = worktrees.checkout(&session("s-2"), spec("theirs")).await.unwrap();
    repo.commit(&theirs.path).unwrap();

    let pushed = repo.push(&theirs.path, &Push { to: branch("theirs").refname(), lease: None }).await;

    assert_eq!(pushed, Ok(()), "a worktree started short of the remote's tip cannot fast-forward it");
}

#[tokio::test]
async fn the_same_branch_in_a_second_worktree_is_refused_naming_its_holder() {
    let (_repo, worktrees) = served();
    worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();

    let second = worktrees.checkout(&session("s-2"), spec("feature")).await;

    assert_eq!(second, Err(CheckoutRefusal::BranchHeld { by: session("s-1") }));
}

#[tokio::test]
async fn a_branch_held_outside_the_root_is_refused_naming_where() {
    let (repo, worktrees) = served();
    let clone = repo.ensure(&remote()).await.unwrap();
    repo.add_worktree(&clone, &branch("feature"), Path::new("/home/someone/hours")).await.unwrap();

    let refused = worktrees.checkout(&session("s-1"), spec("feature")).await;

    assert_eq!(refused, Err(CheckoutRefusal::Repo(RepoFault::Taken { branch: branch("feature"), at: PathBuf::from("/home/someone/hours") })));
}

#[tokio::test]
async fn release_removes_the_worktree_and_keeps_the_clone() {
    let (repo, worktrees) = served();
    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();

    let released = worktrees.release(&held).await;

    assert_eq!(released, Released::Removed);
    assert_eq!(worktrees.held().await.unwrap(), Vec::<Worktree>::new());
    assert_eq!(repo.clones().await.unwrap().len(), 1);
}

#[tokio::test]
async fn release_with_unpushed_commits_removes_nothing_and_names_them() {
    let (repo, worktrees) = served();
    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();
    let first = repo.commit(&held.path).unwrap();
    let second = repo.commit(&held.path).unwrap();

    let released = worktrees.release(&held).await;

    assert_eq!(released, Released::HasUnpushed(vec![second, first]));
    assert_eq!(worktrees.held().await.unwrap(), vec![held]);
}

#[tokio::test]
async fn archive_sends_the_unpushed_commits_to_an_archive_ref_and_release_then_removes() {
    let (repo, worktrees) = served();
    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();
    let made = repo.commit(&held.path).unwrap();

    let archived = worktrees.archive(&held).await.unwrap();
    let released = worktrees.release(&held).await;

    assert_eq!(archived, RefName::parse("refs/tend/archive/s-1/feature").unwrap());
    assert_eq!(repo.tip(&remote(), &archived), Some(made));
    assert_eq!(released, Released::Removed);
    assert_eq!(worktrees.held().await.unwrap(), Vec::<Worktree>::new());
}

#[tokio::test]
async fn archive_to_a_remote_cut_off_answers_unreachable_and_keeps_the_commits_unpushed() {
    let (repo, worktrees) = served();
    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();
    let made = repo.commit(&held.path).unwrap();
    repo.cut(&remote());

    let archived = worktrees.archive(&held).await;

    assert!(matches!(archived, Err(RepoFault::Unreachable(_))), "{archived:?}");
    repo.mend(&remote());
    assert_eq!(worktrees.release(&held).await, Released::HasUnpushed(vec![made]));
}

#[tokio::test]
async fn release_of_a_worktree_with_uncommitted_changes_keeps_it() {
    let (repo, worktrees) = served();
    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();
    repo.touch(&held.path).unwrap();

    let released = worktrees.release(&held).await;

    assert_eq!(released, Released::Kept(RepoFault::Dirty(held.path.clone())));
    assert_eq!(worktrees.held().await.unwrap(), vec![held]);
}

// traces: D15 not "gitNotDirectory"
#[tokio::test]
async fn release_of_a_worktree_already_gone_answers_removed() {
    let (repo, worktrees) = served();
    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();
    repo.remove_worktree(&held.path).await.unwrap();

    let released = worktrees.release(&held).await;

    assert_eq!(released, Released::Removed);
}

// traces: D15 not "a holdings table beside the repositories"
#[tokio::test]
async fn after_a_restart_held_lists_every_worktree_with_its_owner_from_the_repositories_alone() {
    let (repo, worktrees) = served();
    let one = worktrees.checkout(&session("s-1"), spec("one")).await.unwrap();
    let two = worktrees.checkout(&session("s-2"), spec("two")).await.unwrap();
    drop(worktrees);

    let restarted = Worktrees::new(Arc::new(repo.clone()), root());
    let mut held = restarted.held().await.unwrap();
    held.sort_by(|a, b| a.path.cmp(&b.path));

    assert_eq!(held, vec![one, two]);
}

#[tokio::test]
async fn held_lists_no_worktree_added_outside_its_root() {
    let (repo, worktrees) = served();
    let clone = repo.ensure(&remote()).await.unwrap();
    repo.add_worktree(&clone, &branch("feature"), Path::new("/home/someone/hours")).await.unwrap();

    assert_eq!(worktrees.held().await.unwrap(), Vec::<Worktree>::new());
}

// traces: D15 keep "The worktree root's path has no dot-folder segment"
#[tokio::test]
async fn a_worktree_root_with_a_dot_folder_is_refused_and_a_worktree_path_has_none() {
    for refused in ["/home/tend/.local/share/tend/worktrees", "/home/tend/.cache", "/home/tend/./worktrees", "/home/tend/../worktrees", "worktrees"] {
        assert!(Root::parse(Path::new(refused)).is_err(), "{refused:?}");
    }
    let (_repo, worktrees) = served();

    let held = worktrees.checkout(&session("s-1"), spec("feature")).await.unwrap();

    let dotted = |part: &Component| matches!(part, Component::Normal(name) if name.to_string_lossy().starts_with('.'));
    assert!(!held.path.components().any(|part| dotted(&part)), "{}", held.path.display());
}
