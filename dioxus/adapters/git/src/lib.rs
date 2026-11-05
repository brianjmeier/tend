//! The git CLI adapter of `Repo`. Each remote's one full clone is a bare repository at
//! `<clones>/<name>-<sha256 of the remote>`, which its worktrees share. Only Tend's own repository
//! beside it (`<clone>.remote`) reaches the remote: it fetches branches to `refs/remotes/origin/*`
//! and Tend's refs to `refs/remotes/origin-tend/*`, so a commit any ref of the remote holds,
//! archive refs included, never reads as unpushed, and the clone borrows what it fetched. No
//! worktree shares its config, so nothing an agent's `git config` writes reaches the remote. In
//! Tend's own folder (`Git::state`), where no session writes, each clone's record
//! (`<clone name>.json`) keeps the remote it clones and each worktree Tend added to it: what is held
//! and where is read from there, never back from the repository, and only while the remote recorded
//! names that clone. Every git command goes through one runner, which names the repository itself
//! and hands git, on the command line, only the entries of that repository's config it checked:
//! git's common directory is Tend's own folder there too (`<repository name>.common`), which holds
//! no config, so the repository's own config file is never read. The only `git push` in Tend runs
//! from Tend's own repository, to the URL Tend recorded, and the only squash is here.

use std::io;
use std::path::{Path, PathBuf};

use futures::FutureExt;
use futures::lock::Mutex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tend_repo::{BoxFuture, Branch, Checkout, CommitId, Push, Remote, Repo, RepoDir, RepoFault};
use tend_world::{Bytes, Command, Exit, FileKind, World};

/// How this machine runs git: the program, the folder the clones live in, Tend's own folder for
/// what it knows of them (apart from the clones, where no session writes), the whole environment
/// git gets (the child inherits nothing): `HOME` for ssh's keys, `SSH_AUTH_SOCK` for an agent, and
/// whatever else the remotes need; and the one credential helper git asks for the person's
/// credentials, as `credential.helper` takes it, or none. No config file of the person's is read.
#[derive(Debug, Clone)]
pub struct Git {
    pub program: PathBuf,
    pub clones: PathBuf,
    pub state: PathBuf,
    pub env: Vec<(String, String)>,
    pub credential_helper: Option<String>,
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

/// Where a git command runs, each naming its clone. `Remote(clone)` is Tend's own repository of the
/// clone's remote, which stores every object its own refs hold; `Borrowing(clone)` is that
/// repository seeing the clone's objects too, to compare and push what the clone made.
#[derive(Clone, Copy)]
enum At<'a> {
    Clone(&'a Path),
    Remote(&'a Path),
    Borrowing(&'a Path),
    Worktree(&'a Path, &'a Held),
}

impl<'a> At<'a> {
    fn clone_dir(self) -> &'a Path {
        match self {
            At::Clone(clone) | At::Remote(clone) | At::Borrowing(clone) | At::Worktree(clone, _) => clone,
        }
    }
}

/// The core keys a clone's or Tend's own repository's config may hold, as git lists them.
const CORE: [&str; 7] =
    ["core.repositoryformatversion", "core.filemode", "core.bare", "core.ignorecase", "core.precomposeunicode", "core.logallrefupdates", "core.symlinks"];

/// Hooks, fsmonitor, the repository's ssh command, signing, the pager, every credential helper
/// before the one Tend names, and automatic gc (which in Tend's own repository would drop what a
/// clone borrows), off for every command.
// shortcut: Tend's own repository is never gc'd, so it grows for the life of its clone; upgrade to
// a gc that keeps whatever a clone still borrows once one grows too large.
const SWITCHES: [&str; 17] = [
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
    "-c",
    "credential.helper=",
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

fn remote_of(clone: &Path) -> PathBuf {
    clone.with_extension("remote")
}

/// Files that would have git read refs or config from somewhere Tend did not name.
const PLANTABLE: [&str; 1] = ["commondir"];

// shortcut: a path git is handed is read as UTF-8 (the world's `Command` takes strings); Tend's own
// folders are UTF-8, upgrade if a clone or worktree ever lives under one that is not.
fn arg(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

fn refused(error: impl ToString) -> RepoFault {
    RepoFault::Refused(error.to_string())
}

/// A config key Tend hands git: the core basics, the remote Tend recorded (its address, as
/// recorded, and its refspecs) and branch tracking. A key holding `=` would not reach git whole.
fn allowed(key: &str, value: &str, origin: &str) -> bool {
    match key {
        _ if key.contains('=') => false,
        "remote.origin.url" => value == origin,
        "remote.origin.fetch" => true,
        _ if CORE.contains(&key) => true,
        _ => key.strip_prefix("branch.").and_then(|rest| rest.rsplit_once('.')).is_some_and(|(_, name)| matches!(name, "remote" | "merge")),
    }
}

impl GitRepo {
    /// What Tend keeps for `repository` (a clone, or Tend's own repository beside it) in its own
    /// folder: `<name><suffix>`.
    fn kept(&self, repository: &Path, suffix: &str) -> PathBuf {
        let mut name = repository.file_name().unwrap_or_default().to_owned();
        name.push(suffix);
        self.git.state.join(name)
    }

    fn record_of(&self, clone: &Path) -> PathBuf {
        self.kept(clone, ".json")
    }

    /// The common directory git is handed for `repository`: an empty `refs` and, for a clone, its
    /// `worktrees` linked in, so git finds the worktrees there while its refs and objects stay the
    /// repository's own and no config is read.
    fn common_of(&self, repository: &Path) -> PathBuf {
        self.kept(repository, ".common")
    }

    async fn run(&self, at: At<'_>, args: &[&str]) -> Result<Ran, RepoFault> {
        self.run_with(at, &[], args).await
    }

    /// git with `entries` as config, then `SWITCHES` and the credential helper Tend names, its
    /// messages in English, only known protocols, no system or global config or system attributes,
    /// in no repository unless the caller names one.
    fn git(&self, entries: &[String], args: &[&str]) -> Command {
        let mut command = Command::new(&self.git.program, "/").args(entries.iter().flat_map(|entry| ["-c", entry.as_str()])).args(SWITCHES);
        if let Some(helper) = &self.git.credential_helper {
            command = command.args(["-c".to_owned(), format!("credential.helper={helper}")]);
        }
        command = command.args(args.iter().copied());
        command.env.extend(self.git.env.iter().cloned());
        command
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .env("GIT_ALLOW_PROTOCOL", "file:git:http:https:ssh")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_ATTR_NOSYSTEM", "1")
    }

    async fn spawn(&self, command: Command) -> Result<Ran, RepoFault> {
        let output = self.w.processes.run(command).await;
        if let Exit::NotStarted(why) = output.exit {
            return Err(RepoFault::Refused(why));
        }
        let text = |bytes: &Bytes| String::from_utf8_lossy(bytes).trim().to_owned();
        Ok(Ran { ok: output.succeeded(), stdout: text(&output.stdout), stderr: text(&output.stderr) })
    }

    /// Runs a command that makes a repository or Tend's folders beside it, refusing on any failure.
    async fn make(&self, command: Command) -> Result<(), RepoFault> {
        let ran = self.spawn(command).await?;
        if ran.ok { Ok(()) } else { Err(RepoFault::Refused(ran.stderr)) }
    }

    /// The one runner: `git` with its repository named outright, never found from the folder or a
    /// file in it, and handed only the config entries `admit` checked: its common directory is
    /// Tend's folder beside the repository, which holds no config, and its objects are the
    /// repository's own. A worktree's command runs in its clone with the worktree as its work tree,
    /// so nothing in the folder git keeps for the worktree (`HEAD`, `commondir`, the index) is read:
    /// git's ref store finds its common directory from that folder's `commondir` whatever
    /// `GIT_COMMON_DIR` says. In a worktree it runs only while its `.git` still names the git
    /// directory Tend recorded. `env` is set last.
    async fn run_with(&self, at: At<'_>, env: &[(&str, &str)], args: &[&str]) -> Result<Ran, RepoFault> {
        let clone = at.clone_dir();
        let dir = match at {
            At::Clone(_) | At::Worktree(..) => clone.to_path_buf(),
            At::Remote(_) | At::Borrowing(_) => remote_of(clone),
        };
        let entries = self.admit(clone, &dir).await?;
        let mut command = self
            .git(&entries, args)
            .env("GIT_DIR", arg(&dir))
            .env("GIT_COMMON_DIR", arg(&self.common_of(&dir)))
            .env("GIT_OBJECT_DIRECTORY", arg(&dir.join("objects")));
        match at {
            At::Borrowing(_) => command = command.env("GIT_ALTERNATE_OBJECT_DIRECTORIES", arg(&clone.join("objects"))),
            At::Worktree(_, held) => {
                self.check(held).await?;
                command = command.env("GIT_WORK_TREE", arg(&held.path));
            }
            At::Clone(_) | At::Remote(_) => {}
        }
        for (key, value) in env {
            command = command.env(*key, *value);
        }
        let ran = self.spawn(command).await?;
        if !ran.ok && ran.stderr.contains("not a git repository") { Err(RepoFault::Missing(dir)) } else { Ok(ran) }
    }

    /// As `run`, with any failure `Refused`, answering what git printed.
    async fn done(&self, at: At<'_>, args: &[&str]) -> Result<String, RepoFault> {
        let ran = self.run(at, args).await?;
        if ran.ok { Ok(ran.stdout) } else { Err(RepoFault::Refused(ran.stderr)) }
    }

    /// The entries of `repository`'s config (the clone's, or Tend's own repository's beside it)
    /// that are `allowed`, as git itself reads that file alone, includes unfollowed, each as `-c`
    /// takes it; every other key is left out. A repository holding a file of `PLANTABLE`, or a
    /// common directory holding anything but its `refs` folder and a clone's `worktrees` link, is
    /// refused, named.
    async fn admit(&self, clone: &Path, repository: &Path) -> Result<Vec<String>, RepoFault> {
        for planted in PLANTABLE {
            match self.w.files.read(&repository.join(planted)).await {
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                _ => return Err(RepoFault::Refused(format!("{} holds a {planted}, which Tend never writes and runs no git with", repository.display()))),
            }
        }
        let common = self.common_of(repository);
        let common = match self.w.files.list(&common).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            listed => listed.map_err(|error| RepoFault::Refused(format!("{} cannot be listed: {error}", common.display())))?,
        };
        for entry in common {
            let linked = self.w.files.is_symlink(&entry).await.map_err(refused)?;
            match entry.file_name().and_then(|name| name.to_str()) {
                Some("refs") if !linked => {}
                Some("worktrees") if linked && repository == clone => self.leads_home(clone, &entry).await?,
                _ => {
                    return Err(RepoFault::Refused(format!(
                        "{} is not Tend's: the common directory git is handed holds only its refs folder and worktrees link",
                        entry.display()
                    )));
                }
            }
        }
        let config = match self.w.files.read(&repository.join("config")).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            read => read.map_err(refused)?,
        };
        let origin = self.record(clone).await?.ok_or_else(|| RepoFault::Missing(clone.to_path_buf()))?.origin;
        let mut command = Command::new(&self.git.program, "/").args(["config", "--file", "-", "--null", "--list"]).env("LC_ALL", "C");
        command.stdin = config;
        let output = self.w.processes.run(command).await;
        if !output.succeeded() {
            let why = String::from_utf8_lossy(&output.stderr).trim().to_owned();
            return Err(RepoFault::Refused(format!("git cannot read the config of {}: {why}", repository.display())));
        }
        let listed = String::from_utf8_lossy(&output.stdout);
        // A key listed with no value is a boolean set true, which `-c` takes as the key alone.
        let entries = listed.split('\0').filter(|entry| !entry.is_empty()).map(|entry| match entry.split_once('\n') {
            Some((key, value)) => (key, value, format!("{key}={value}")),
            None => (entry, "", entry.to_owned()),
        });
        Ok(entries.filter(|(key, value, _)| allowed(key, value, &origin)).map(|(.., entry)| entry).collect())
    }

    /// The `worktrees` link at `link` leads to `clone`'s own `worktrees` folder and nowhere else.
    async fn leads_home(&self, clone: &Path, link: &Path) -> Result<(), RepoFault> {
        let home = match self.w.files.canonicalize(clone).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Err(RepoFault::Missing(clone.to_path_buf())),
            found => found.map_err(refused)?.join("worktrees"),
        };
        let to = match self.w.files.canonicalize(link).await {
            Ok(target) if target == home => return Ok(()),
            Ok(target) => target.display().to_string(),
            Err(error) => match self.w.files.kind(link).await {
                Ok(FileKind::Symlink { to }) => format!("{} ({error})", to.display()),
                _ => format!("nowhere ({error})"),
            },
        };
        Err(RepoFault::Refused(format!("{} leads to {to}, not to {}", link.display(), home.display())))
    }

    /// Runs `args`, which reach the remote, once git would reach `origin` at that same address to
    /// fetch and to push, whatever rewrite git's environment holds.
    async fn reach(&self, at: At<'_>, origin: &str, args: &[&str]) -> Result<Ran, RepoFault> {
        let named = format!("remote.origin.url={origin}");
        let listed = self.done(at, &["-c", &named, "remote", "-v"]).await?;
        let ways: Vec<(&str, &str)> = listed.lines().filter_map(|line| line.strip_prefix("origin\t")?.rsplit_once(' ')).collect();
        for way in ["(fetch)", "(push)"] {
            if !ways.iter().any(|(_, listed)| *listed == way) {
                return Err(RepoFault::Refused(format!("git names no {way} address for {origin}")));
            }
        }
        if let Some((url, _)) = ways.iter().find(|(url, _)| *url != origin) {
            return Err(RepoFault::Refused(format!("git would reach {url}, not {origin} as Tend recorded")));
        }
        self.run(at, args).await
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

    /// `clone`'s record, its origin parsed again, and used only when that origin's clone is `clone`.
    async fn record(&self, clone: &Path) -> Result<Option<Record>, RepoFault> {
        let file = self.record_of(clone);
        let unread = |error: &dyn std::fmt::Display| RepoFault::Refused(format!("the record at {} does not read: {error}", file.display()));
        let record: Record = match self.w.files.read(&file).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            read => serde_json::from_slice(&read.map_err(|error| unread(&error))?).map_err(|error| unread(&error))?,
        };
        match Remote::parse(&record.origin) {
            Ok(origin) if clone.file_name() == Some(clone_name(&origin).as_ref()) => Ok(Some(record)),
            Ok(_) => Err(RepoFault::Refused(format!("the record at {} names {}, whose clone is not {}", file.display(), record.origin, clone.display()))),
            Err(error) => Err(RepoFault::Refused(format!("the record at {} names no repository Tend runs git on: {error}", file.display()))),
        }
    }

    async fn save(&self, clone: &Path, record: &Record) -> Result<(), RepoFault> {
        let bytes = serde_json::to_vec(record).map_err(refused)?;
        self.w.files.write_atomic(&self.record_of(clone), Bytes::from(bytes)).await.map_err(refused)
    }

    /// Every clone with its record.
    async fn recorded(&self) -> Result<Vec<(PathBuf, Record)>, RepoFault> {
        let entries = match self.w.files.list(&self.git.state).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            listed => listed.map_err(refused)?,
        };
        let mut clones = Vec::new();
        let names = entries.iter().filter(|entry| entry.extension().is_some_and(|ext| ext == "json")).filter_map(|entry| entry.file_stem());
        for clone in names.map(|name| self.git.clones.join(name)) {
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

    /// The commit the branch Tend recorded for the worktree holds.
    async fn head(&self, clone: &Path, held: &Held) -> Result<String, RepoFault> {
        self.done(At::Worktree(clone, held), &["rev-parse", "--verify", &format!("refs/heads/{}^{{commit}}", held.branch)]).await
    }

    /// Fetches the remote's branches and Tend's refs into the clone, dropping what it no longer has.
    async fn fetch(&self, clone: &Path, origin: &str) -> Result<(), RepoFault> {
        let args = ["fetch", "--quiet", "--prune", "--", origin, "+refs/heads/*:refs/remotes/origin/*", "+refs/tend/*:refs/remotes/origin-tend/*"];
        let ran = self.reach(At::Remote(clone), origin, &args).await?;
        if ran.ok { Ok(()) } else { Err(RepoFault::Unreachable(ran.stderr)) }
    }

    async fn ensure(&self, r: &Remote) -> Result<RepoDir, RepoFault> {
        let dir = self.git.clones.join(clone_name(r));
        {
            let _held = self.records.lock().await;
            if self.record(&dir).await?.is_none() {
                self.save(&dir, &Record { origin: r.as_str().to_owned(), worktrees: Vec::new() }).await?;
            }
        }
        let (remote, common, worktrees) = (remote_of(&dir), self.common_of(&dir), dir.join("worktrees"));
        // The link is made last, so a clone half-made is made again.
        if !self.w.files.is_symlink(&common.join("worktrees")).await.map_err(refused)? {
            self.make(self.git(&[], &["init", "--quiet", "--bare", &arg(&dir)])).await?;
            self.make(self.git(&[], &["init", "--quiet", "--bare", &arg(&remote)])).await?;
            let borrowed = format!("{}\n", remote.join("objects").display());
            self.w.files.write_atomic(&dir.join("objects/info/alternates"), Bytes::from(borrowed)).await.map_err(refused)?;
            // For an agent's own `git fetch` in its worktree; Tend reaches the remote by its record.
            let config = arg(&dir.join("config"));
            self.make(self.git(&[], &["config", "--file", &config, "--", "remote.origin.url", r.as_str()])).await?;
            self.make(self.git(&[], &["config", "--file", &config, "--replace-all", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"])).await?;
            self.make(self.git(&[], &["config", "--file", &config, "--add", "remote.origin.fetch", "+refs/tend/*:refs/remotes/origin-tend/*"])).await?;
            for folder in [common.join("refs"), self.common_of(&remote).join("refs"), worktrees.clone()] {
                self.w.files.create_dir_all(&folder).await.map_err(refused)?;
            }
            self.w.files.symlink(&worktrees, &common.join("worktrees")).await.map_err(refused)?;
        }
        self.fetch(&dir, r.as_str()).await?;
        let head = self.reach(At::Remote(&dir), r.as_str(), &["ls-remote", "--symref", "--", r.as_str(), "HEAD"]).await?;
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
        let head = self.head(&clone, &held).await?;
        self.fetch(&clone, &origin).await?;
        let listed = self.done(At::Borrowing(&clone), &["rev-list", &head, "--not", "--remotes=origin", "--remotes=origin-tend"]).await?;
        listed.lines().map(|line| CommitId::parse(line).map_err(refused)).collect()
    }

    /// Read through the one runner with the worktree's own index, from the refs the clone last
    /// fetched: no fetch, and no driver, filter or monitor the worktree's config names.
    async fn checkout(&self, at: &Path) -> Result<Checkout, RepoFault> {
        let (clone, origin, held) = self.find(at).await?;
        let head = self.head(&clone, &held).await?;
        let (wt, index) = (At::Worktree(&clone, &held), arg(&held.gitdir.join("index")));
        let index = [("GIT_INDEX_FILE", index.as_str())];
        let edited = self.run_with(wt, &index, &["diff", "--name-only", "--no-ext-diff", "--no-textconv", &head, "--"]).await?;
        let added = self.run_with(wt, &index, &["ls-files", "--others", "--exclude-standard"]).await?;
        for ran in [&edited, &added] {
            if !ran.ok {
                return Err(RepoFault::Refused(ran.stderr.clone()));
            }
        }
        let count = |listed: String| listed.parse::<usize>().map_err(refused);
        let unpushed = count(self.done(At::Borrowing(&clone), &["rev-list", "--count", &head, "--not", "--remotes=origin", "--remotes=origin-tend"]).await?)?;
        let ahead = match self.resolve(At::Remote(&clone), "refs/remotes/origin/HEAD").await? {
            Some(base) => count(self.done(At::Borrowing(&clone), &["rev-list", "--count", &head, "--not", &base]).await?)?,
            None => 0,
        };
        let branch = Branch::parse(&held.branch).map_err(refused)?;
        Ok(Checkout { remote: origin, branch, changed: !edited.stdout.is_empty() || !added.stdout.is_empty(), unpushed, ahead })
    }

    async fn push(&self, at: &Path, p: &Push) -> Result<(), RepoFault> {
        let (clone, origin, held) = self.find(at).await?;
        let head = self.head(&clone, &held).await?;
        let (onto, lease) = (format!("{head}:{}", p.to), p.lease.as_ref().map(|lease| format!("--force-with-lease={}:{lease}", p.to)));
        let mut args = vec!["push", "--porcelain"];
        args.extend(lease.as_deref());
        args.extend(["--", origin.as_str(), onto.as_str()]);
        let ran = self.reach(At::Borrowing(&clone), &origin, &args).await?;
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

    /// Plumbing alone, from one read of the branch Tend recorded: its tree committed onto where the
    /// branch left `base`, authored and committed as its head's author, then the branch moved there
    /// only while it still holds that head, so the worktree's files and index stay as they were.
    async fn squash(&self, at: &Path, base: &Branch, message: &str) -> Result<CommitId, RepoFault> {
        let (clone, _, held) = self.find(at).await?;
        let (wt, branch) = (At::Worktree(&clone, &held), format!("refs/heads/{}", held.branch));
        let head = self.head(&clone, &held).await?;
        let fork = self.run(At::Borrowing(&clone), &["merge-base", &head, &format!("refs/remotes/origin/{base}")]).await?;
        if !fork.ok {
            let why = if fork.stderr.is_empty() { format!("{branch} shares no commit with {base}") } else { fork.stderr };
            return Err(RepoFault::Refused(why));
        }
        if fork.stdout == head {
            return Err(RepoFault::Refused(format!("{branch} has no commits since it left {base}")));
        }
        let commit = self.done(wt, &["cat-file", "commit", &head]).await?;
        let author = commit.lines().find_map(|line| line.strip_prefix("author ")).unwrap_or_default();
        let (name, rest) = author.split_once(" <").unwrap_or_default();
        let (email, _) = rest.split_once('>').unwrap_or_default();
        let identity = [("GIT_AUTHOR_NAME", name), ("GIT_AUTHOR_EMAIL", email), ("GIT_COMMITTER_NAME", name), ("GIT_COMMITTER_EMAIL", email)];
        let tree = format!("{head}^{{tree}}");
        let squashed = self.run_with(wt, &identity, &["commit-tree", &tree, "-p", &fork.stdout, "-m", message]).await?;
        if !squashed.ok {
            return Err(RepoFault::Refused(squashed.stderr));
        }
        let squashed = CommitId::parse(&squashed.stdout).map_err(|error| RepoFault::Refused(error.to_string()))?;
        self.done(wt, &["update-ref", &branch, squashed.as_str(), &head]).await?;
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

    fn checkout(&self, at: &Path) -> BoxFuture<'_, Result<Checkout, RepoFault>> {
        let at = at.to_path_buf();
        async move { self.checkout(&at).await }.boxed()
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
