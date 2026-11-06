//! Settings › This Mac's install rows: the repository, the data folder and the machine the daemon
//! runs as, from the person's install file, each written back for the next launch.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::path::{Path, PathBuf};
use std::rc::Rc;

use common::{El, render, render_in};
use futures::executor::block_on;
use tend_app::catalog::settings::install::{
    APPLIES_NEXT_LAUNCH, Field, FileChoices, InstallChoices, InstallRows, InstallRowsProps, InstallView, chosen_with, note_of,
};
use tend_view::{BoardPath, Data};
use tend_world::{Configured, FakeWorld, MachineId};

const HOME: &str = "/Users/ana";

fn configured() -> Configured {
    Configured { repo: Some(PathBuf::from("/Users/ana/dev/tend")), folder: PathBuf::from("/Users/ana/Tend data"), machine: MachineId::local() }
}

fn shown(view: InstallView) -> El {
    let world = FakeWorld::new().world;
    render_in(InstallRows, InstallRowsProps { view }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(Rc::new(FileChoices { files: world.files.clone(), home: PathBuf::from(HOME) }) as Rc<dyn InstallChoices>);
    })
}

// traces: C3 keep "The person's install is the one the install file names, wherever the app is opened from"
#[test]
fn this_mac_shows_the_install_files_repository_data_folder_and_machine_each_in_a_field_it_can_change() {
    let page = shown(InstallView::Configured(configured()));

    let rows: Vec<(String, Option<String>, Option<String>)> = page
        .with("data-install")
        .into_iter()
        .map(|row| {
            (row.tagged("span")[0].words(), row.tagged("input")[0].attr("value").map(str::to_owned), row.tagged("input")[0].attr("disabled").map(str::to_owned))
        })
        .collect();
    assert_eq!(
        rows,
        [
            ("Repository".to_owned(), Some("/Users/ana/dev/tend".to_owned()), Some("false".to_owned())),
            ("Data folder".to_owned(), Some("/Users/ana/Tend data".to_owned()), Some("false".to_owned())),
            ("Runs on".to_owned(), Some("local".to_owned()), Some("false".to_owned())),
        ]
    );
}

#[test]
fn with_nothing_to_write_the_file_through_the_fields_are_drawn_disabled() {
    let page = render(InstallRows, InstallRowsProps { view: InstallView::Configured(configured()) }, BoardPath::home());

    assert!(page.tagged("input").iter().all(|input| input.attr("disabled") == Some("true")));
}

#[test]
fn a_development_build_says_its_install_comes_from_its_arguments_and_offers_no_field() {
    let page = shown(InstallView::Arguments(vec!["--checkout".to_owned(), "/Users/ana/dev/tend".to_owned()]));

    assert!(page.tagged("input").is_empty());
    assert_eq!(page.with("data-install")[0].tagged("small")[0].words(), "This build runs on the install its arguments name: --checkout /Users/ana/dev/tend");
}

#[test]
fn a_row_says_its_change_applies_the_next_time_tend_opens_once_changed() {
    assert_eq!(note_of(Field::Folder, true), APPLIES_NEXT_LAUNCH);
    assert_eq!(APPLIES_NEXT_LAUNCH, "Applies the next time Tend opens");
    for field in [Field::Repository, Field::Folder, Field::Machine] {
        assert_ne!(note_of(field, false), APPLIES_NEXT_LAUNCH, "{field:?} says it changed before it did");
    }
}

#[test]
fn each_field_checks_what_was_typed_before_anything_is_written() {
    let c = configured();

    assert_eq!(chosen_with(Field::Repository, &c, "  "), Ok(Configured { repo: None, ..c.clone() }));
    assert_eq!(chosen_with(Field::Repository, &c, "/src/tend"), Ok(Configured { repo: Some(PathBuf::from("/src/tend")), ..c.clone() }));
    assert_eq!(chosen_with(Field::Folder, &c, "/Volumes/Work/Tend"), Ok(Configured { folder: PathBuf::from("/Volumes/Work/Tend"), ..c.clone() }));
    assert!(chosen_with(Field::Folder, &c, "Tend data").is_err(), "a folder that is not a full path");
    assert!(chosen_with(Field::Folder, &c, "").is_err());
    assert_eq!(chosen_with(Field::Machine, &c, "devbox"), Ok(Configured { machine: MachineId::parse("devbox").unwrap(), ..c.clone() }));
    assert!(chosen_with(Field::Machine, &c, "dev box").is_err());
}

// traces: C3 keep "The person's install is the one the install file names, wherever the app is opened from"
#[test]
fn a_choice_is_written_to_the_install_file_the_next_launch_reads() {
    let fake = FakeWorld::new();
    let choices = FileChoices { files: fake.world.files.clone(), home: PathBuf::from(HOME) };
    let chosen = Configured { machine: MachineId::parse("devbox").unwrap(), ..configured() };

    block_on(choices.choose(&chosen)).unwrap();

    assert_eq!(block_on(Configured::read(fake.world.files.as_ref(), Path::new(HOME))), Ok(chosen));
}
