//! The apps in this desktop's menus, by the names a person knows them by.

use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use crate::identity::{self, Package};

pub fn plain(name: &str) -> String {
    let bare = name.trim().to_lowercase();
    bare.strip_suffix(".desktop").map(ToOwned::to_owned).unwrap_or(bare)
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// An app the desktop has in its menus.
#[derive(Clone, Debug, Default, PartialEq)]
struct Entry {
    name: String,
    /// The name in every language, and the entry's own id.
    names: Vec<String>,
    /// What it runs, without the places for files to open.
    command: Vec<String>,
    class: String,
    is_shown: bool,
}

/// The words of an Exec line, with its quotes taken off and its %U and the like left out.
fn words(line: &str) -> Vec<String> {
    let mut all = Vec::new();
    let mut word: Option<String> = None;
    let mut is_quoted = false;
    let mut letters = line.chars();
    while let Some(one) = letters.next() {
        match one {
            '"' => {
                is_quoted = !is_quoted;
                word.get_or_insert_default();
            }
            '\\' if is_quoted => word.get_or_insert_default().extend(letters.next()),
            _ if one.is_whitespace() && !is_quoted => all.extend(word.take()),
            _ => word.get_or_insert_default().push(one),
        }
    }
    all.extend(word);
    all.retain(|one| !(one.len() == 2 && one.starts_with('%')));
    all
}

fn read(id: &str, text: &str) -> Entry {
    let mut entry = Entry { names: vec![id.to_owned()], is_shown: true, ..Entry::default() };
    let mut is_entry = false;
    for line in text.lines() {
        if line.starts_with('[') {
            is_entry = line == "[Desktop Entry]";
        }
        let Some((key, value)) = line.split_once('=').filter(|_| is_entry) else { continue };
        let (key, value) = (key.trim(), value.trim());
        match key {
            "StartupWMClass" => entry.class = value.to_owned(),
            "Exec" => entry.command = words(value),
            "NoDisplay" | "Hidden" if value == "true" => entry.is_shown = false,
            "Name" => {
                entry.name = value.to_owned();
                entry.names.push(value.to_owned());
            }
            _ if key.starts_with("Name[") => entry.names.push(value.to_owned()),
            _ => {}
        }
    }
    entry
}

fn read_at(path: &Path) -> Option<Entry> {
    Some(read(path.file_stem()?.to_str()?, &fs::read_to_string(path).ok()?))
}

impl Entry {
    /// Which of its words is the program, past any "env A=1" before it.
    fn at(&self) -> Option<usize> {
        self.command.iter().position(|word| file_name(word) != "env" && !word.contains('='))
    }

    /// The program it runs, by the path its entry means.
    fn program(&self) -> Option<PathBuf> {
        found(self.command.get(self.at()?)?)
    }

    /// The words that open it: the names it sets, that program and what follows it.
    fn opened(&self, program: &Path) -> Vec<String> {
        let at = self.at().unwrap_or_default();
        let sets = self.command.iter().take(at).filter(|word| word.contains('=')).cloned();
        sets.chain([program.to_string_lossy().into_owned()]).chain(self.command.iter().skip(at + 1).cloned()).collect()
    }

    fn is_called(&self, wanted: &str) -> bool {
        self.names.iter().any(|name| plain(name) == plain(wanted)) || self.command.first().is_some_and(|program| plain(file_name(program)) == plain(wanted))
    }
}

/// Where a program is that can be run. A bare name is looked for in the system's folders alone, and never in one of the person's.
fn found(program: &str) -> Option<PathBuf> {
    let can_run = |path: &PathBuf| fs::metadata(path).is_ok_and(|file| file.is_file() && file.permissions().mode() & 0o111 != 0);
    if program.contains('/') {
        return Some(PathBuf::from(program)).filter(can_run);
    }
    let folders = ["/usr/local/bin", "/usr/bin", "/bin", "/usr/games", "/run/current-system/sw/bin"];
    folders.iter().map(|folder| Path::new(folder).join(program)).find(can_run)
}

/// Menu entries only an administrator can write. One in the person's own folder can name any program.
fn menus() -> Vec<PathBuf> {
    ["/usr/share/applications", "/usr/local/share/applications", "/run/current-system/sw/share/applications"]
        .iter()
        .filter_map(|folder| fs::read_dir(folder).ok())
        .flatten()
        .flatten()
        .map(|file| file.path())
        .filter(|file| file.extension() == Some(OsStr::new("desktop")))
        .collect()
}

/// An app as Tend tells it to the daemon.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct App {
    /// Its package, and "" when it cannot be allowed. The Mac has an app's identifier here.
    pub bundle: String,
    /// The list that names the package. The Mac has the developer's team here.
    pub team: String,
    pub developer: String,
    pub store: bool,
    /// Whether its program was replaced while it runs, so that nobody can tell whose it is.
    pub replaced: bool,
    pub name: String,
    pub tend: bool,
    pub left: bool,
    pub service: bool,
    /// Why it cannot be allowed, or "".
    pub why: String,
}

/// Programs that draw a dialog for other apps, such as the one to open or save a file.
const SERVICES: &[&str] = &["xdg-desktop-portal", "polkit", "gnome-shell", "pinentry", "gcr-prompter", "ssh-askpass", "kdialog", "zenity"];

pub fn is_service(program: &Path) -> bool {
    let name = program.file_name().and_then(OsStr::to_str).unwrap_or_default();
    SERVICES.iter().any(|one| name.contains(one))
}

fn app(folder: &Path, excluded: &[String], program: Option<&Path>, package: Result<Package, String>, class: &str) -> App {
    let excluded: HashSet<String> = excluded.iter().map(|name| plain(name)).filter(|name| !name.is_empty()).collect();
    let entries: Vec<Entry> = package.iter().flat_map(|one| &one.entries).filter_map(|path| read_at(path)).collect();
    let shown = entries.iter().find(|one| !class.is_empty() && plain(&one.class) == plain(class)).or_else(|| entries.iter().find(|one| one.is_shown));
    let file = program.and_then(Path::file_name).and_then(OsStr::to_str).unwrap_or_default();
    let otherwise = if class.is_empty() { file } else { class };
    let name = shown.map(|one| one.name.clone()).filter(|name| !name.is_empty()).unwrap_or_else(|| otherwise.to_owned());
    // With no program nobody can tell which app it is, so any app the person leaves out may be this one.
    let left = !excluded.is_empty()
        && (program.is_none()
            || entries.iter().flat_map(|one| one.names.iter().map(String::as_str)).chain([name.as_str(), class, file]).any(|name| excluded.contains(&plain(name)))
            || package.as_ref().is_ok_and(|one| excluded.contains(&plain(&one.name))));
    let (bundle, team, why) = match package {
        Ok(one) => (one.name, one.list.to_owned(), String::new()),
        Err(why) => (String::new(), String::new(), why),
    };
    App {
        developer: bundle.clone(),
        bundle,
        team,
        store: false,
        replaced: why == identity::REPLACED,
        name,
        tend: program.and_then(Path::parent) == Some(folder),
        left,
        service: program.is_some_and(is_service),
        why,
    }
}

/// The app of a process, with what its window says it is called.
pub fn of_process(folder: &Path, excluded: &[String], pid: u32, class: &str) -> App {
    let program = identity::program_of(pid);
    app(folder, excluded, program.as_deref(), identity::of_process(pid), class)
}

/// An installed app by its name, its id or its program, and the words that open it.
pub fn installed(folder: &Path, excluded: &[String], wanted: &str) -> Option<(Vec<String>, App)> {
    let entries: Vec<Entry> = menus().iter().filter_map(|path| read_at(path)).filter(|one| one.is_shown).collect();
    let entry = entries.iter().find(|one| plain(&one.name) == plain(wanted)).or_else(|| entries.iter().find(|one| one.is_called(wanted)))?;
    let program = entry.program()?;
    let file = fs::canonicalize(&program).ok()?;
    let app = app(folder, excluded, Some(&file), identity::of_file(&file), &entry.class);
    let left = app.left || excluded.iter().any(|one| entry.is_called(one));
    Some((entry.opened(&program), App { name: entry.name.clone(), left, ..app }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOTES: &str = "[Desktop Entry]\nName=Harbour Notes\nName[de]=Hafennotizen\nExec=/usr/bin/env A=1 harbour-notes --name=\"a b\" %U\nStartupWMClass=Harbour-notes\n[Desktop Action new]\nName=New Window\nExec=other\n";

    #[test]
    fn reads_the_names_an_app_goes_by_and_what_it_runs() {
        let entry = read("com.harbour.Notes", NOTES);
        assert_eq!(entry.name, "Harbour Notes");
        assert_eq!(entry.class, "Harbour-notes");
        assert_eq!(entry.command, ["/usr/bin/env", "A=1", "harbour-notes", "--name=a b"]);
        for name in ["HARBOUR NOTES", "com.harbour.Notes.desktop", "Hafennotizen"] {
            assert!(entry.is_called(name), "{name}");
        }
        assert!(!entry.is_called("Harbour") && !entry.is_called("New Window"));
    }

    #[test]
    fn an_app_is_opened_by_the_words_of_its_entry_and_the_very_file_that_was_judged() {
        let opened = |line: &str| read("notes", &format!("[Desktop Entry]\nExec={line}\n")).opened(Path::new("/usr/bin/harbour-notes"));
        assert_eq!(opened("/usr/bin/env A=1 harbour-notes --name=\"a b\" %U"), ["A=1", "/usr/bin/harbour-notes", "--name=a b"]);
        assert_eq!(opened("env harbour-notes"), ["/usr/bin/harbour-notes"]);
        assert_eq!(opened("harbour-notes env A=1"), ["/usr/bin/harbour-notes", "env", "A=1"]);
    }

    #[test]
    fn a_program_that_is_not_there_or_cannot_be_run_opens_no_app() {
        assert_eq!(found("/bin/sh"), Some(PathBuf::from("/bin/sh")));
        assert!(found("sh").is_some_and(|path| path.is_absolute()));
        for none in ["/etc/passwd", "/etc", "/usr/bin/harbour-nothing", "harbour-nothing", "'/bin/sh'", ""] {
            assert_eq!(found(none), None, "{none}");
        }
    }

    fn mail(excluded: &[&str]) -> App {
        let package = Package { list: "Debian", name: "harbour-mail".to_owned(), entries: Vec::new() };
        let excluded: Vec<String> = excluded.iter().map(|one| (*one).to_owned()).collect();
        app(Path::new("/opt/tend/bin"), &excluded, Some(Path::new("/usr/bin/hmail")), Ok(package), "Mail")
    }

    #[test]
    fn an_app_is_left_out_by_its_package_its_program_or_its_window() {
        assert!(!mail(&[]).left && !mail(&["Notes"]).left);
        for name in ["HARBOUR-MAIL", "hmail", "mail.desktop"] {
            assert!(mail(&[name]).left, "{name}");
        }
        let unknown = app(Path::new("/opt/tend/bin"), &["Notes".to_owned()], None, Err("?".to_owned()), "Mail");
        assert!(unknown.left && unknown.team.is_empty());
    }

    #[test]
    fn an_app_that_was_updated_while_it_runs_is_told_from_one_nobody_can_check() {
        let one = |why: &str| app(Path::new("/opt/tend/bin"), &[], Some(Path::new("/usr/bin/hmail")), Err(why.to_owned()), "Mail").replaced;
        assert!(one(identity::REPLACED));
        assert!(!one("?") && !mail(&[]).replaced);
    }

    #[test]
    fn tend_itself_is_known_by_its_folder() {
        let one = |path: &str| app(Path::new("/opt/tend/bin"), &[], Some(Path::new(path)), Err(String::new()), "Tend").tend;
        assert!(one("/opt/tend/bin/tend-window"));
        assert!(!one("/opt/tend/other/tend-window"));
    }
}
