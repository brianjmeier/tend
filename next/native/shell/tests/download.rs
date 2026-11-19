#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::cell::RefCell;
use std::path::{Path, PathBuf};

use tend_gardens::download::{DOWNLOADS, outside_refusal, reveal_download};

struct Landed {
    _home: tempfile::TempDir,
    root: PathBuf,
    file: PathBuf,
    outside: PathBuf,
}

fn landed() -> Landed {
    let home = tempfile::Builder::new().prefix("tg").tempdir_in("/tmp").expect("a scratch home");
    let root = home.path().join(DOWNLOADS);
    std::fs::create_dir_all(root.join("quiet heron")).expect("the downloads folder");
    let file = root.join("quiet heron").join("sheet.csv");
    std::fs::write(&file, "a,b").expect("the landed file");
    let outside = home.path().join("secret.txt");
    std::fs::write(&outside, "not Tend's").expect("a file outside");
    Landed { _home: home, root, file, outside }
}

fn revealed(root: &Path, path: &Path) -> (Result<(), String>, Vec<PathBuf>) {
    let opened = RefCell::new(Vec::new());
    let answer = reveal_download(root, path.to_str().expect("a path in words"), |folder| {
        opened.borrow_mut().push(folder.to_path_buf());
        Ok(())
    });
    (answer, opened.into_inner())
}

#[test]
fn a_file_tend_downloaded_opens_its_own_folder() {
    let at = landed();
    let (answer, opened) = revealed(&at.root, &at.file);
    assert_eq!(answer, Ok(()));
    assert_eq!(opened, vec![at.root.join("quiet heron").canonicalize().expect("the folder is there")]);
}

#[test]
fn a_file_outside_downloads_tend_is_refused_and_nothing_opens() {
    let at = landed();
    let (answer, opened) = revealed(&at.root, &at.outside);
    assert_eq!(answer, Err(outside_refusal(at.outside.to_str().expect("words"))));
    assert!(opened.is_empty());
}

#[test]
fn a_symlink_inside_that_leads_outside_is_refused() {
    let at = landed();
    let link = at.root.join("quiet heron").join("innocent.csv");
    std::os::unix::fs::symlink(&at.outside, &link).expect("the link");
    let (answer, opened) = revealed(&at.root, &link);
    assert_eq!(answer, Err(outside_refusal(link.to_str().expect("words"))));
    assert!(opened.is_empty());
}

#[test]
fn a_path_that_climbs_out_with_dot_dot_is_refused() {
    let at = landed();
    let climbing = at.root.join("quiet heron").join("..").join("..").join("..").join("secret.txt");
    let (answer, opened) = revealed(&at.root, &climbing);
    assert_eq!(answer, Err(outside_refusal(climbing.to_str().expect("words"))));
    assert!(opened.is_empty());
}

#[test]
fn the_downloads_folder_itself_is_not_a_download() {
    let at = landed();
    let (answer, opened) = revealed(&at.root, &at.root);
    assert_eq!(answer, Err(outside_refusal(at.root.to_str().expect("words"))));
    assert!(opened.is_empty());
}

#[test]
fn a_file_no_longer_there_is_refused_in_words() {
    let at = landed();
    let gone = at.root.join("quiet heron").join("gone.csv");
    let (answer, opened) = revealed(&at.root, &gone);
    assert!(answer.expect_err("refused").starts_with(&format!("{} is not there any more: ", gone.display())));
    assert!(opened.is_empty());
}

#[test]
fn an_opener_that_fails_answers_the_page_in_its_words() {
    let at = landed();
    let answer = reveal_download(&at.root, at.file.to_str().expect("words"), |folder| Err(format!("Tend could not open {}: no such program", folder.display())));
    let folder = at.root.join("quiet heron").canonicalize().expect("the folder is there");
    assert_eq!(answer, Err(format!("Tend could not open {}: no such program", folder.display())));
}
