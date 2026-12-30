#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::path::PathBuf;

use tend_window::{
    door::Door,
    outside::{link_refusal, open_outside, openable, os_opener},
    place::{PLACE_FILE, Place, Told, USAGE, door_of, place_file_for, read_place, told},
    page::own_page,
    window::{LIGHTS, board_name, board_query, lights_of, store_of},
};

fn scratch() -> tempfile::TempDir {
    tempfile::Builder::new().prefix("tg").tempdir_in("/tmp").expect("a scratch folder")
}

#[test]
fn only_http_https_and_mailto_links_open_outside() {
    for href in ["https://example.com/a?b=c#d", "http://localhost:5299/", "mailto:someone@example.com"] {
        assert!(openable(href), "{href}");
    }
    for href in ["javascript:alert(1)", "file:///etc/hosts", "tauri://localhost/index.html", "https://", "http:///x", "https://a b", "mailto:", "ftp://example.com", "HTTPS://example.com", "https://example.com/\n"] {
        assert!(!openable(href), "{href}");
        assert_eq!(open_outside(href), Err(link_refusal(href)));
    }
    let endless = format!("https://example.com/{}", "a".repeat(8 * 1024));
    assert_eq!(open_outside(&endless), Err("That link is too long to open".to_owned()));
    assert_eq!(link_refusal("file:///x"), "\"file:///x\" was not opened: only http, https and mailto links open in your browser");
}

#[test]
fn the_place_file_is_read_and_names_the_door_under_the_home_folder_or_the_folder_given() {
    let folder = scratch();
    let path = folder.path().join(PLACE_FILE);
    std::fs::write(&path, r#"{"data":"Library/Application Support/dev.tend","socket":"daemon.sock","credential":"credentials/app","worktrees":"w","log":"l"}"#).expect("written");
    let place = read_place(&path).expect("the place file is read");
    assert_eq!(place, Place { data: "Library/Application Support/dev.tend".into(), socket: "daemon.sock".into(), credential: "credentials/app".into(), worktrees: "w".into(), log: "l".into() });
    assert_eq!(
        door_of(&place, &Told::Installed { home: PathBuf::from("/Users/someone") }),
        Door { socket: "/Users/someone/Library/Application Support/dev.tend/daemon.sock".into(), credential: "/Users/someone/Library/Application Support/dev.tend/credentials/app".into() }
    );
    assert_eq!(door_of(&place, &Told::Under { folder: PathBuf::from("/tmp/u") }), Door { socket: "/tmp/u/daemon.sock".into(), credential: "/tmp/u/credentials/app".into() });
}

#[test]
fn a_missing_or_malformed_place_file_is_said_in_words() {
    let folder = scratch();
    let path = folder.path().join(PLACE_FILE);
    let missing = read_place(&path).expect_err("a missing file is refused");
    assert!(missing.starts_with(&format!("Tend has no file saying where its daemon is at {}", path.display())), "{missing}");
    assert!(missing.ends_with("Build the app with bun run build."), "{missing}");
    std::fs::write(&path, r#"{"data":"x","socket":"daemon.sock"}"#).expect("written");
    let short = read_place(&path).expect_err("a file missing a field is refused");
    assert!(short.starts_with(&format!("{} does not say where the daemon is: missing field `credential`", path.display())), "{short}");
    std::fs::write(&path, "not json").expect("written");
    assert!(read_place(&path).expect_err("not json is refused").contains("does not say where the daemon is"));
    std::fs::write(&path, r#"{"data":"../elsewhere","socket":"daemon.sock","credential":"credentials/app","worktrees":"w","log":"l"}"#).expect("written");
    assert_eq!(read_place(&path), Err(format!("{} names its data as \"../elsewhere\", and each must be a relative path with no \"..\"", path.display())));
    std::fs::write(&path, r#"{"data":"/abs","socket":"daemon.sock","credential":"credentials/app","worktrees":"w","log":"l"}"#).expect("written");
    assert!(read_place(&path).is_err());
}

#[test]
fn the_window_is_told_under_a_folder_or_finds_the_home_install() {
    let home = Some(PathBuf::from("/Users/someone"));
    assert_eq!(told(&[], home.clone()), Ok(Told::Installed { home: PathBuf::from("/Users/someone") }));
    assert_eq!(told(&["--under".into(), "/tmp/u".into()], home.clone()), Ok(Told::Under { folder: PathBuf::from("/tmp/u") }));
    assert_eq!(told(&["--under".into(), "u".into()], home.clone()), Err(format!("--under must be an absolute path, not \"u\"; {USAGE}")));
    assert_eq!(told(&["--other".into()], home), Err(USAGE.to_owned()));
    assert!(told(&[], None).is_err());
}

#[test]
fn a_folder_given_keeps_its_page_data_apart_and_the_installed_app_keeps_the_default() {
    let one = store_of(&Told::Under { folder: PathBuf::from("/tmp/one") });
    let two = store_of(&Told::Under { folder: PathBuf::from("/tmp/two") });
    assert!(one.is_some() && two.is_some() && one != two);
    assert_eq!(one, store_of(&Told::Under { folder: PathBuf::from("/tmp/one") }));
    assert_eq!(store_of(&Told::Installed { home: PathBuf::from("/Users/someone") }), None);
}

#[test]
fn a_tabs_window_is_named_and_addressed_by_the_tab_only() {
    assert!(board_name("tend-board-tendy-t-moss"));
    assert!(board_name("tend-board-home"));
    for name in ["main", "tend-board-", "tend-board-a/b", "tend-board-a.b", "other-tend-board-x"] {
        assert!(!board_name(name), "{name}");
    }
    assert!(board_query("board=tendy%3At-moss"));
    assert!(board_query("board=home"));
    for query in ["board=", "board=x&y=1", "other=home", "board=a b", "board=https://x"] {
        assert!(!board_query(query), "{query}");
    }
}

#[test]
fn the_window_stays_on_the_apps_own_page() {
    let parsed = |text: &str| tauri::Url::parse(text).expect("a url");
    assert!(own_page(&parsed("tauri://localhost/index.html?board=home")));
    assert!(own_page(&parsed("about:srcdoc")), "a page a Tendy put up is framed from its words");
    for text in ["https://example.com/", "http://localhost/index.html", "http://tauri.localhost/", "tauri://elsewhere/index.html", "file:///etc/hosts", "about:blank", "about:srcdoc?x", "data:text/html,x", "blob:tauri://localhost/x"] {
        assert!(!own_page(&parsed(text)), "{text}");
    }
}

#[test]
fn the_window_frames_nothing_but_a_pages_words_on_the_mac_and_on_the_phone() {
    for config in ["tauri.conf.json", "tauri.ios.conf.json"] {
        let read = std::fs::read_to_string(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(config)).expect("the window's configuration");
        let parsed: serde_json::Value = serde_json::from_str(&read).expect("configuration as JSON");
        let policy = parsed["app"]["security"]["csp"].as_str().expect("a policy");
        assert!(policy.split(';').any(|rule| rule.trim() == "frame-src 'none'"), "{config}: {policy}");
    }
}

#[test]
fn a_video_plays_only_from_what_the_page_itself_holds_on_every_system() {
    for config in ["tauri.conf.json", "tauri.ios.conf.json", "tauri.android.conf.json"] {
        let read = std::fs::read_to_string(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(config)).expect("the window's configuration");
        let parsed: serde_json::Value = serde_json::from_str(&read).expect("configuration as JSON");
        let policy = parsed["app"]["security"]["csp"].as_str().expect("a policy");
        for expected in ["img-src 'self' data: blob:", "media-src blob:"] {
            assert!(policy.split(';').any(|rule| rule.trim() == expected), "{config}: {policy}");
        }
    }
}

const SYSTEM_LIGHTS_ACROSS: f64 = 54.0;

#[test]
fn every_titled_window_places_its_stoplights_where_the_page_keeps_them_clear() {
    let lights = lights_of(LIGHTS).expect("the stoplights' place is read");
    assert!(lights.left > 0.0 && lights.middle > 0.0, "{lights:?}");
    assert!(lights.left + SYSTEM_LIGHTS_ACROSS < lights.clear, "the system's three buttons end at {} and the page keeps {} clear", lights.left + SYSTEM_LIGHTS_ACROSS, lights.clear);
    let short = lights_of(r#"{"left":14}"#).expect_err("a place missing a field is refused");
    assert!(short.starts_with("the stoplights' place does not read: missing field"), "{short}");
}

#[test]
fn the_window_is_given_the_line_plus_the_lift_the_system_draws_its_buttons_above_it() {
    let lights = lights_of(r#"{"left":14,"middle":31,"lift":1.5,"clear":80}"#).expect("the stoplights' place is read");
    assert_eq!(lights.given(), (14.0, 32.5));
}

#[test]
fn the_place_file_and_os_opener_match_this_platform() {
    assert_eq!(os_opener(), if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" });
    let folder = scratch();
    if cfg!(target_os = "macos") {
        let exe = folder.path().join("Tend.app/Contents/MacOS/tend-window");
        assert_eq!(place_file_for(&exe), Ok(folder.path().join("Tend.app/Contents/Resources/place.json")));
    } else {
        let share = folder.path().join("share/tend/place.json");
        std::fs::create_dir_all(share.parent().expect("parent")).expect("share dir");
        std::fs::write(&share, "{}").expect("written");
        let exe = folder.path().join("bin/tend-window");
        assert_eq!(place_file_for(&exe), Ok(share));
    }
}
