//! The git CLI adapter of `Repo`. Each remote's one full clone is a bare repository at
//! `<clones>/<name>-<sha256 of the remote>`, which its worktrees share. Only Tend's own repository
//! beside it (`<clone>.remote`) reaches the remote: it fetches branches to `refs/remotes/origin/*`
//! and Tend's refs to `refs/remotes/origin-tend/*`, so a commit any ref of the remote holds,
//! archive refs included, never reads as unpushed, and the clone borrows what it fetched. No
//! worktree shares its config, so nothing an agent's `git config` writes reaches the remote. Beside
//! each clone, outside every repository, its record (`<clone>.json`) keeps the remote it clones and
//! each worktree Tend added to it: what is held and where is read from there, never back from the
//! repository. Every git command goes through one runner; the only `git push` in Tend runs from
//! Tend's own repository, and the only squash is here.

use std::io;
use std::path::{Path, PathBuf};

use futures::FutureExt;
use futures::lock::Mutex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tend_repo::{BoxFuture, Branch, CommitId, Push, Remote, Repo, RepoDir, RepoFault};
use tend_world::{Bytes, Command, Exit, World};

/// How this machine runs git: the program, the folder the clones live in, and the whole
/// environment git gets (the child inherits nothing): `HOME` for its config and keys,
/// `SSH_AUTH_SOCK` for an agent, and whatever else the remotes need.
#[derive(Debug, Clone)]
pub struct Git {
    pub program: PathBuf,
    pub clones: PathBuf,
    pub env: Vec<(String, String)>,
}

pub fn repo(w: World, git: Git) -> impl Repo {
    GitRepo { w, git, records: Mutex::new(()) }
}

struct GitRepo {
    w: World,
    git: Git,
    /// Held while a record is read, changed and written back.
    records: Mutex<()>,
}

/// What Tend knows of one clone.
#[derive(Serialize, Deserialize)]
struct Record {
    origin: String,
    worktrees: Vec<Held>,
}

/// A worktree Tend added: where, of which branch, and the git directory git made for it.
#[derive(Serialize, Deserialize, Clone)]
struct Held {
    path: PathBuf,
    branch: String,
    gitdir: PathBuf,
}

/// Where a git command runs. `Remote(clone)` is Tend's own repository of the clone's remote, which
/// stores every object its own refs hold; `Borrowing(clone)` is that repository seeing the clone's
/// objects too, to compare and push what the clone made. Those two alone read the person's own
/// config, for their credentials; everything else runs on the repository's config alone.
#[derive(Clone, Copy)]
enum At<'a> {
    Clone(&'a Path),
    Remote(&'a Path),
    Borrowing(&'a Path),
    Worktree(&'a Held),
}

/// Hooks, fsmonitor, the repository's ssh command, signing, the pager and automatic gc (which in
/// Tend's own repository would drop what a clone borrows), off for every command.
// shortcut: Tend's own repository is never gc'd, so it grows for the life of its clone; upgrade to
// a gc that keeps whatever a clone still borrows once one grows too large.
const SWITCHES: [&str; 15] = [
    "--no-pager",
    "-c",
    "gc.auto=0",
    "-c",
    "core.hooksPath=/dev/null",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.sshCommand=ssh",
    "-c",
    "commit.gpgSign=false",
    "-c",
    "tag.gpgSign=false",
    "-c",
    "push.gpgSign=false",
];

/// What a git run printed, when it ran to its end.
struct Ran {
    ok: bool,
    stdout: String,
    stderr: String,
}

/// The stable name of a remote's clone: its last path segment, then a SHA-256 of the whole address.
fn clone_name(r: &Remote) -> String {
    let last = r.as_str().trim_end_matches('/').rsplit(['/', ':']).next().unwrap_or_default().trim_end_matches(".git");
    let readable: String = last.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).take(40).collect();
    format!("{}-{:x}", if readable.is_empty() { "repo" } else { &readable }, Sha256::digest(r.as_str()))
}

fn record_of(clone: &Path) -> PathBuf {
    clone.with_extension("json")
}

fn remote_of(clone: &Path) -> PathBuf {
    clone.with_extension("remote")
}

// shortcut: a path git is handed is read as UTF-8 (the world's `Command` takes strings); Tend's own
// folders are UTF-8, upgrade if a clone or worktree ever lives under one that is not.
fn arg(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

fn refused(error: impl ToString) -> RepoFault {
    RepoFault::Refused(error.to_string())
}

impl GitRepo {
    /// The one runner: git with `SWITCHES`, its messages in English, only known protocols, and its
    /// repository named outright, never found from the folder. A worktree's commands run only while
    /// its `.git` still names the git directory Tend recorded, and with no system or global config.
    async fn run(&self, at: At<'_>, args: &[&str]) -> Result<Ran, RepoFault> {
        let mut command = Command::new(&self.git.program, "/").args(SWITCHES).args(args.iter().copied());
        command.env.extend(self.git.env.iter().cloned());
        command = command.env("GIT_TERMINAL_PROMPT", "0").env("LC_ALL", "C").env("GIT_ALLOW_PROTOCOL", "file:git:http:https:ssh");
        let dir = match at {
            At::Clone(dir) => dir.to_path_buf(),
            At::Remote(clone) => remote_of(clone),
            At::Borrowing(clone) => {
                command = command.env("GIT_ALTERNATE_OBJECT_DIRECTORIES", arg(&clone.join("objects")));
                remote_of(clone)
            }
            At::Worktree(held) => {
                self.check(held).await?;
                command = command.env("GIT_WORK_TREE", arg(&held.path));
                held.gitdir.clone()
            }
        };
        command = command.env("GIT_DIR", arg(&dir));
        if !matches!(at, At::Remote(_) | At::Borrowing(_)) {
            command = command.env("GIT_CONFIG_NOSYSTEM", "1").env("GIT_CONFIG_GLOBAL", "/dev/null");
        }
        let output = self.w.processes.run(command).await;
        let text = |bytes: &Bytes| String::from_utf8_lossy(bytes).trim().to_owned();
        let ran = Ran { ok: output.succeeded(), stdout: text(&output.stdout), stderr: text(&output.stderr) };
        match output.exit {
            Exit::NotStarted(why) => Err(RepoFault::Refused(why)),
            _ if !ran.ok && ran.stderr.contains("not a git repository") => Err(RepoFault::Missing(dir)),
            _ => Ok(ran),
        }
    }

    /// As `run`, with any failure `Refused`, answering what git printed.
    async fn done(&self, at: At<'_>, args: &[&str]) -> Result<String, RepoFault> {
        let ran = self.run(at, args).await?;
        if ran.ok { Ok(ran.stdout) } else { Err(RepoFault::Refused(ran.stderr)) }
    }

    /// The worktree is there and its `.git` names the git directory recorded for it.
    async fn check(&self, held: &Held) -> Result<(), RepoFault> {
        let expected = format!("gitdir: {}", held.gitdir.display());
        match self.w.files.read(&held.path.join(".git")).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Err(RepoFault::Missing(held.path.clone())),
            Ok(found) if String::from_utf8_lossy(&found).trim() == expected => Ok(()),
            _ => Err(RepoFault::Refused(format!("the worktree at {} no longer names its git directory {}", held.path.display(), held.gitdir.display()))),
        }
    }

    /// The commit `refname` holds, if it is there.
    async fn resolve(&self, at: At<'_>, refname: &str) -> Result<Option<String>, RepoFault> {
        let ran = self.run(at, &["rev-parse", "--verify", "--quiet", &format!("{refname}^{{commit}}")]).await?;
        Ok(ran.ok.then_some(ran.stdout))
    }

    async fn record(&self, clone: &Path) -> Result<Option<Record>, RepoFault> {
        match self.w.files.read(&record_of(clone)).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            read => serde_json::from_slice(&read.map_err(refused)?).map(Some).map_err(refused),
        }
    }

    async fn save(&self, clone: &Path, record: &Record) -> Result<(), RepoFault> {
        let bytes = serde_json::to_vec(record).map_err(refused)?;
        self.w.files.write_atomic(&record_of(clone), Bytes::from(bytes)).await.map_err(refused)
    }

    /// Every clone with its record.
    async fn recorded(&self) -> Result<Vec<(PathBuf, Record)>, RepoFault> {
        let entries = match self.w.files.list(&self.git.clones).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            listed => listed.map_err(refused)?,
        };
        let mut clones = Vec::new();
        for clone in entries.iter().filter(|entry| entry.extension().is_some_and(|ext| ext == "json")).map(|entry| entry.with_extension("")) {
            if let Some(record) = self.record(&clone).await? {
                clones.push((clone, record));
            }
        }
        Ok(clones)
    }

    /// The worktree Tend added at `at`, with its clone and that clone's remote.
    async fn find(&self, at: &Path) -> Result<(PathBuf, String, Held), RepoFault> {
        for (clone, record) in self.recorded().await? {
            if let Some(held) = record.worktrees.into_iter().find(|held| held.path == at) {
                return Ok((clone, record.origin, held));
            }
        }
        Err(RepoFault::Missing(at.to_path_buf()))
    }

    /// Fetches the remote's branches and Tend's refs into the clone, dropping what it no longer has.
    async fn fetch(&self, clone: &Path, origin: &str) -> Result<(), RepoFault> {
        let ran = self
            .run(At::Remote(clone), &["fetch", "--quiet", "--prune", origin, "+refs/heads/*:refs/remotes/origin/*", "+refs/tend/*:refs/remotes/origin-tend/*"])
            .await?;
        if ran.ok { Ok(()) } else { Err(RepoFault::Unreachable(ran.stderr)) }
    }

    async fn ensure(&self, r: &Remote) -> Result<RepoDir, RepoFault> {
        let dir = self.git.clones.join(clone_name(r));
        {
            let _held = self.records.lock().await;
            match self.record(&dir).await? {
                Some(record) if record.origin != r.as_str() => {
                    return Err(RepoFault::Refused(format!("the clone at {} is recorded as {}'s, not {r}'s", dir.display(), record.origin)));
                }
                Some(_) => {}
                None => self.save(&dir, &Record { origin: r.as_str().to_owned(), worktrees: Vec::new() }).await?,
            }
        }
        let made = matches!(self.run(At::Clone(&dir), &["config", "--get", "remote.origin.url"]).await, Ok(Ran { ok: true, .. }));
        if !made {
            self.done(At::Clone(&dir), &["init", "--quiet", "--bare"]).await?;
            self.done(At::Remote(&dir), &["init", "--quiet", "--bare"]).await?;
            let borrowed = format!("{}\n", remote_of(&dir).join("objects").display());
            self.w.files.write_atomic(&dir.join("objects/info/alternates"), Bytes::from(borrowed)).await.map_err(refused)?;
            // For an agent's own `git fetch` in its worktree; Tend reaches the remote by its record.
            self.done(At::Clone(&dir), &["config", "remote.origin.url", r.as_str()]).await?;
            self.done(At::Clone(&dir), &["config", "--replace-all", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]).await?;
            self.done(At::Clone(&dir), &["config", "--add", "remote.origin.fetch", "+refs/tend/*:refs/remotes/origin-tend/*"]).await?;
        }
        self.fetch(&dir, r.as_str()).await?;
        let head = self.run(At::Remote(&dir), &["ls-remote", "--symref", r.as_str(), "HEAD"]).await?;
        if !head.ok {
            return Err(RepoFault::Unreachable(head.stderr));
        }
        let default = head.stdout.lines().find_map(|line| line.strip_prefix("ref: refs/heads/")?.split('\t').next());
        if let Some(default) = default {
            self.done(At::Remote(&dir), &["symbolic-ref", "refs/remotes/origin/HEAD", &format!("refs/remotes/origin/{default}")]).await?;
        }
        Ok(RepoDir(dir))
    }

    async fn clones(&self) -> Result<Vec<(Remote, RepoDir)>, RepoFault> {
        let recorded = self.recorded().await?;
        Ok(recorded.into_iter().filter_map(|(clone, record)| Some((Remote::parse(&record.origin).ok()?, RepoDir(clone)))).collect())
    }

    async fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> Result<(), RepoFault> {
        let _held = self.records.lock().await;
        let mut record = self.record(&d.0).await?.ok_or_else(|| RepoFault::Missing(d.0.clone()))?;
        if let Some(held) = record.worktrees.iter().find(|held| held.branch == b.as_str()) {
            return Err(RepoFault::Taken { branch: b.clone(), at: held.path.clone() });
        }
        let (at_arg, clone, remote) = (arg(at), At::Clone(&d.0), At::Remote(&d.0));
        let start = match self.resolve(clone, b.refname().as_str()).await? {
            Some(_) => None,
            None => match self.resolve(remote, &format!("refs/remotes/origin/{b}")).await? {
                Some(theirs) => Some(theirs),
                None => self.resolve(remote, "refs/remotes/origin/HEAD").await?,
            },
        };
        match start {
            None => self.done(clone, &["worktree", "add", "--quiet", &at_arg, b.as_str()]).await?,
            Some(start) => self.done(clone, &["worktree", "add", "--quiet", "--no-track", "-b", b.as_str(), &at_arg, &start]).await?,
        };
        // Read once, as git just wrote it, before anyone else works in the worktree.
        let written = self.w.files.read(&at.join(".git")).await.map_err(refused)?;
        let gitdir = String::from_utf8_lossy(&written).trim().strip_prefix("gitdir: ").map(PathBuf::from);
        let gitdir = gitdir.ok_or_else(|| RepoFault::Refused(format!("git made no worktree at {}", at.display())))?;
        record.worktrees.push(Held { path: at.to_path_buf(), branch: b.as_str().to_owned(), gitdir });
        self.save(&d.0, &record).await
    }

    async fn worktrees(&self, d: &RepoDir) -> Result<Vec<(PathBuf, Branch)>, RepoFault> {
        let record = self.record(&d.0).await?.ok_or_else(|| RepoFault::Missing(d.0.clone()))?;
        let mut listed =
            record.worktrees.into_iter().map(|held| Ok((held.path, Branch::parse(&held.branch).map_err(refused)?))).collect::<Result<Vec<_>, RepoFault>>()?;
        listed.sort();
        Ok(listed)
    }

    async fn remove_worktree(&self, at: &Path) -> Result<(), RepoFault> {
        let _held = self.records.lock().await;
        let (clone, _, held) = self.find(at).await?;
        // A worktree already gone is forgotten as well as one removed, and answers `Missing`.
        let gone = match self.check(&held).await {
            Err(RepoFault::Missing(_)) => self.done(At::Clone(&clone), &["worktree", "prune"]).await.map(|_| true)?,
            Err(fault) => return Err(fault),
            Ok(()) => {
                let ran = self.run(At::Clone(&clone), &["worktree", "remove", &arg(at)]).await?;
                match ran.stderr {
                    _ if ran.ok => false,
                    why if why.contains("modified or untracked") => return Err(RepoFault::Dirty(at.to_path_buf())),
                    why if why.contains("is not a working tree") => true,
                    why => return Err(RepoFault::Refused(why)),
                }
            }
        };
        let mut record = self.record(&clone).await?.ok_or_else(|| RepoFault::Missing(clone.clone()))?;
        record.worktrees.retain(|kept| kept.path != at);
        self.save(&clone, &record).await?;
        if gone { Err(RepoFault::Missing(at.to_path_buf())) } else { Ok(()) }
    }

    async fn unpushed(&self, at: &Path) -> Result<Vec<CommitId>, RepoFault> {
        let (clone, origin, held) = self.find(at).await?;
        let head = self.done(At::Worktree(&held), &["rev-parse", "--verify", "HEAD^{commit}"]).await?;
        self.fetch(&clone, &origin).await?;
        let listed = self.done(At::Borrowing(&clone), &["rev-list", &head, "--not", "--remotes=origin", "--remotes=origin-tend"]).await?;
        listed.lines().map(|line| CommitId::parse(line).map_err(refused)).collect()
    }

    async fn push(&self, at: &Path, p: &Push) -> Result<(), RepoFault> {
        let (clone, origin, held) = self.find(at).await?;
        let head = self.done(At::Worktree(&held), &["rev-parse", "--verify", "HEAD^{commit}"]).await?;
        let (onto, lease) = (format!("{head}:{}", p.to), p.lease.as_ref().map(|lease| format!("--force-with-lease={}:{lease}", p.to)));
        let mut args = vec!["push", "--porcelain"];
        args.extend(lease.as_deref());
        args.extend([origin.as_str(), onto.as_str()]);
        let ran = self.run(At::Borrowing(&clone), &args).await?;
        // `--porcelain` marks a ref the remote refused with `!`, its reason in the last field (the
        // remote's own words come on stderr as `remote:` lines); one that already held what was sent
        // is `=` and done, as git checks no lease there.
        let marked = |mark: char| ran.stdout.lines().find(|line| line.starts_with(mark));
        let rejected = |why: &str| Err(RepoFault::Rejected { to: p.to.clone(), why: why.to_owned() });
        if let Some(line) = marked('!') {
            let reason = line.rsplit('\t').next().unwrap_or(line);
            let said = ran.stderr.lines().filter_map(|said| said.strip_prefix("remote:")).map(str::trim).filter(|said| !said.is_empty());
            return rejected(&std::iter::once(reason).chain(said).collect::<Vec<_>>().join("; "));
        }
        if !ran.ok {
            return Err(RepoFault::Unreachable(ran.stderr));
        }
        Ok(())
    }

    /// Plumbing alone, from one read of the head: its tree committed onto where the branch left
    /// `base`, authored and committed as the head's author, then the branch moved there only while
    /// it still holds that head, so the worktree's files and index stay as they were.
    async fn squash(&self, at: &Path, base: &Branch, message: &str) -> Result<CommitId, RepoFault> {
        let (clone, _, held) = self.find(at).await?;
        let wt = At::Worktree(&held);
        let branch = self.run(wt, &["symbolic-ref", "--quiet", "HEAD"]).await?;
        if !branch.ok {
            return Err(RepoFault::Refused(format!("the worktree at {} is on no branch", at.display())));
        }
        let head = self.done(wt, &["rev-parse", "--verify", "HEAD^{commit}"]).await?;
        let fork = self.run(At::Borrowing(&clone), &["merge-base", &head, &format!("refs/remotes/origin/{base}")]).await?;
        if !fork.ok {
            let why = if fork.stderr.is_empty() { format!("{} shares no commit with {base}", branch.stdout) } else { fork.stderr };
            return Err(RepoFault::Refused(why));
        }
        if fork.stdout == head {
            return Err(RepoFault::Refused(format!("{} has no commits since it left {base}", branch.stdout)));
        }
        let commit = self.done(wt, &["cat-file", "commit", &head]).await?;
        let author = commit.lines().find_map(|line| line.strip_prefix("author ")).unwrap_or_default();
        let (name, rest) = author.split_once(" <").unwrap_or_default();
        let (email, _) = rest.split_once('>').unwrap_or_default();
        let [an, ae, cn, ce] =
            [("author.name", name), ("author.email", email), ("committer.name", name), ("committer.email", email)].map(|(key, value)| format!("{key}={value}"));
        let tree = format!("{head}^{{tree}}");
        let squashed = self.done(wt, &["-c", &an, "-c", &ae, "-c", &cn, "-c", &ce, "commit-tree", &tree, "-p", &fork.stdout, "-m", message]).await?;
        let squashed = CommitId::parse(&squashed).map_err(|error| RepoFault::Refused(error.to_string()))?;
        self.done(wt, &["update-ref", &branch.stdout, squashed.as_str(), &head]).await?;
        Ok(squashed)
    }
}

impl Repo for GitRepo {
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>> {
        let r = r.clone();
        async move { self.ensure(&r).await }.boxed()
    }

    fn clones(&self) -> BoxFuture<'_, Result<Vec<(Remote, RepoDir)>, RepoFault>> {
        self.clones().boxed()
    }

    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        let (d, b, at) = (d.clone(), b.clone(), at.to_path_buf());
        async move { self.add_worktree(&d, &b, &at).await }.boxed()
    }

    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>> {
        let d = d.clone();
        async move { self.worktrees(&d).await }.boxed()
    }

    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        let at = at.to_path_buf();
        async move { self.remove_worktree(&at).await }.boxed()
    }

    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>> {
        let at = at.to_path_buf();
        async move { self.unpushed(&at).await }.boxed()
    }

    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>> {
        let (at, p) = (at.to_path_buf(), p.clone());
        async move { self.push(&at, &p).await }.boxed()
    }

    fn squash(&self, at: &Path, base: &Branch, message: &str) -> BoxFuture<'_, Result<CommitId, RepoFault>> {
        let (at, base, message) = (at.to_path_buf(), base.clone(), message.to_owned());
        async move { self.squash(&at, &base, &message).await }.boxed()
    }
}
