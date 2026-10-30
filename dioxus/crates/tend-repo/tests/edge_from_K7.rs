#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge into C7's repository port: what D15 worktrees and P6 git need from `Repo`, its
//! fake and its contract suite. Written from the cards before reading the implementation.

use std::path::{Path, PathBuf};

use futures::future::ready;
use tend_repo::contract::{self, Bench};
use tend_repo::{BoxFuture, Branch, CommitId, FakeRepo, Push, RefName, Remote, Repo, RepoDir, RepoFault};
use tend_world::FakeWorld;

fn remote() -> Remote {
    Remote::parse("ssh://git.example/hours.git").unwrap()
}

fn branch(name: &str) -> Branch {
    Branch::parse(name).unwrap()
}

fn archive(name: &str) -> RefName {
    RefName::parse(&format!("refs/tend/archive/{name}")).unwrap()
}

fn tree(name: &str) -> PathBuf {
    PathBuf::from("/home/tend/worktrees").join(name)
}

async fn served() -> (FakeRepo, RepoDir) {
    let repo = FakeRepo::default();
    repo.serve(&remote());
    let dir = repo.ensure(&remote()).await.unwrap();
    (repo, dir)
}

#[tokio::test]
async fn one_clone_per_remote_answers_the_same_folder_on_every_ensure() {
    let (repo, dir) = served().await;

    let again = repo.ensure(&remote()).await.unwrap();

    assert_eq!(again, dir);
}

#[tokio::test]
async fn a_fresh_clone_lists_no_worktree_not_even_itself() {
    let (repo, dir) = served().await;

    let listed = repo.worktrees(&dir).await.unwrap();

    assert!(listed.is_empty(), "the clone's own folder is no Tendy's worktree: {listed:?}");
}

#[tokio::test]
async fn a_branch_held_in_one_worktree_is_taken_naming_where_it_is_held() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();

    let second = repo.add_worktree(&dir, &branch("feature"), &tree("s-2")).await;

    assert_eq!(second, Err(RepoFault::Taken { branch: branch("feature"), at: tree("s-1") }));
}

#[tokio::test]
async fn worktrees_lists_each_worktree_with_its_branch_and_forgets_a_removed_one() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("one"), &tree("s-1")).await.unwrap();
    repo.add_worktree(&dir, &branch("two"), &tree("s-2")).await.unwrap();

    let mut both = repo.worktrees(&dir).await.unwrap();
    both.sort();
    repo.remove_worktree(&tree("s-1")).await.unwrap();
    let after = repo.worktrees(&dir).await.unwrap();

    assert_eq!(both, vec![(tree("s-1"), branch("one")), (tree("s-2"), branch("two"))]);
    assert_eq!(after, vec![(tree("s-2"), branch("two"))]);
}

#[tokio::test]
async fn a_commit_made_in_one_worktree_reaches_a_sibling_with_no_fetch() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    let made = repo.commit(&tree("s-1")).unwrap();
    repo.remove_worktree(&tree("s-1")).await.unwrap();
    repo.cut(&remote());

    repo.add_worktree(&dir, &branch("feature"), &tree("s-2")).await.unwrap();
    repo.mend(&remote());

    assert_eq!(repo.unpushed(&tree("s-2")).await.unwrap(), vec![made]);
}

#[tokio::test]
async fn a_new_branch_starts_where_the_remote_already_has_everything() {
    let (repo, dir) = served().await;

    repo.add_worktree(&dir, &branch("fresh"), &tree("s-1")).await.unwrap();

    assert_eq!(repo.unpushed(&tree("s-1")).await.unwrap(), Vec::<CommitId>::new());
}

#[tokio::test]
async fn unpushed_lists_the_newest_commit_first() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    let first = repo.commit(&tree("s-1")).unwrap();
    let second = repo.commit(&tree("s-1")).unwrap();

    assert_eq!(repo.unpushed(&tree("s-1")).await.unwrap(), vec![second, first]);
}

#[tokio::test]
async fn an_archive_push_lands_on_the_remote_and_leaves_nothing_unpushed() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    let made = repo.commit(&tree("s-1")).unwrap();

    repo.push(&tree("s-1"), &Push { to: archive("s-1/feature"), lease: None }).await.unwrap();

    assert_eq!(repo.tip(&remote(), &archive("s-1/feature")), Some(made));
    assert_eq!(repo.unpushed(&tree("s-1")).await.unwrap(), Vec::<CommitId>::new());
}

#[tokio::test]
async fn an_archived_branch_still_reads_as_pushed_in_a_later_worktree() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    repo.commit(&tree("s-1")).unwrap();
    repo.push(&tree("s-1"), &Push { to: archive("s-1/feature"), lease: None }).await.unwrap();
    repo.remove_worktree(&tree("s-1")).await.unwrap();

    repo.add_worktree(&dir, &branch("feature"), &tree("s-2")).await.unwrap();

    assert_eq!(repo.unpushed(&tree("s-2")).await.unwrap(), Vec::<CommitId>::new());
}

#[tokio::test]
async fn a_push_without_a_lease_refuses_to_overwrite_what_someone_else_pushed() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    repo.commit(&tree("s-1")).unwrap();
    repo.push(&tree("s-1"), &Push { to: branch("feature").refname(), lease: None }).await.unwrap();
    let theirs = repo.advance(&remote(), &branch("feature")).unwrap();
    repo.commit(&tree("s-1")).unwrap();

    let pushed = repo.push(&tree("s-1"), &Push { to: branch("feature").refname(), lease: None }).await;

    assert!(matches!(&pushed, Err(RepoFault::Rejected { to, .. }) if *to == branch("feature").refname()), "{pushed:?}");
    assert_eq!(repo.tip(&remote(), &branch("feature").refname()), Some(theirs));
}

#[tokio::test]
async fn a_lease_lands_only_while_the_remote_ref_is_still_at_it() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    let mine = repo.commit(&tree("s-1")).unwrap();
    repo.push(&tree("s-1"), &Push { to: branch("feature").refname(), lease: None }).await.unwrap();
    let theirs = repo.advance(&remote(), &branch("feature")).unwrap();
    let rewritten = repo.commit(&tree("s-1")).unwrap();

    let stale = repo.push(&tree("s-1"), &Push { to: branch("feature").refname(), lease: Some(mine) }).await;
    let current = repo.push(&tree("s-1"), &Push { to: branch("feature").refname(), lease: Some(theirs) }).await;

    assert!(matches!(stale, Err(RepoFault::Rejected { .. })), "{stale:?}");
    assert_eq!(current, Ok(()));
    assert_eq!(repo.tip(&remote(), &branch("feature").refname()), Some(rewritten));
}

#[tokio::test]
async fn a_lease_on_a_ref_the_remote_lacks_is_rejected() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("feature"), &tree("s-1")).await.unwrap();
    let mine = repo.commit(&tree("s-1")).unwrap();

    let pushed = repo.push(&tree("s-1"), &Push { to: branch("feature").refname(), lease: Some(mine) }).await;

    assert!(matches!(pushed, Err(RepoFault::Rejected { .. })), "{pushed:?}");
}

#[tokio::test]
async fn an_unreachable_remote_is_unreachable_even_with_a_clone_and_mends() {
    let (repo, dir) = served().await;
    repo.cut(&remote());

    let cut = repo.ensure(&remote()).await;
    repo.mend(&remote());
    let mended = repo.ensure(&remote()).await;

    assert!(matches!(cut, Err(RepoFault::Unreachable(_))), "{cut:?}");
    assert_eq!(mended, Ok(dir));
}

#[tokio::test]
async fn removing_a_path_that_is_no_worktree_names_it_missing() {
    let (repo, _dir) = served().await;

    let removed = repo.remove_worktree(&tree("never")).await;

    assert_eq!(removed, Err(RepoFault::Missing(tree("never"))));
}

#[tokio::test]
async fn a_second_worktree_at_a_path_already_used_is_refused() {
    let (repo, dir) = served().await;
    repo.add_worktree(&dir, &branch("one"), &tree("s-1")).await.unwrap();

    let again = repo.add_worktree(&dir, &branch("two"), &tree("s-1")).await;

    assert!(again.is_err(), "git refuses a worktree over an existing one: {again:?}");
}

#[test]
fn a_remote_refuses_an_empty_address_whitespace_and_a_leading_dash() {
    for bad in ["", "ssh://git.example/a b.git", "git.example:a\n", "--upload-pack=touch /tmp/x"] {
        assert!(Remote::parse(bad).is_err(), "{bad:?} parsed");
    }
    for good in ["ssh://git.example/hours.git", "git@git.example:tend/hours.git", "/srv/git/hours.git"] {
        assert!(Remote::parse(good).is_ok(), "{good:?} refused");
    }
}

struct FakeBench {
    repo: FakeRepo,
}

impl Bench for FakeBench {
    fn remote(&self) -> Remote {
        remote()
    }

    fn base(&self) -> PathBuf {
        PathBuf::from("/home/tend/bench")
    }

    fn touch(&self, at: &Path) {
        self.repo.touch(at).unwrap();
    }

    fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId> {
        Box::pin(ready(self.repo.commit(at).unwrap()))
    }

    fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId> {
        Box::pin(ready(self.repo.advance(&remote(), branch).unwrap()))
    }

    fn cut(&self) {
        self.repo.cut(&remote());
    }

    fn mend(&self) {
        self.repo.mend(&remote());
    }
}

#[tokio::test]
async fn an_adapter_outside_the_crate_runs_the_repo_contract_with_its_own_bench() {
    let repo = FakeRepo::default();
    repo.serve(&remote());
    let bench = FakeBench { repo: repo.clone() };
    let world = FakeWorld::new();

    contract::repo(&repo, &bench, &world.world).await;
}
