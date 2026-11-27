#![cfg(target_os = "macos")]
#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use tend_window::overlay::{AT_REST, Area, Holds, LINE, OVERLAY, Point, SEAT_FILE, Shown, TRAY, Tray, ends_app, keys_of, pressed, read_seat, seat_of, shown_of, size_of, write_seat};

const BUILT_IN: Area = Area { x: 0.0, y: 25.0, width: 1512.0, height: 920.0 };
const BESIDE: Area = Area { x: 1512.0, y: -300.0, width: 1920.0, height: 1080.0 };

fn scratch() -> tempfile::TempDir {
    tempfile::Builder::new().prefix("tg").tempdir_in("/tmp").expect("a scratch folder")
}

#[test]
fn with_no_seat_kept_it_stands_in_the_bottom_right_corner_of_the_main_screen() {
    let seat = seat_of(None, BUILT_IN, &[BUILT_IN, BESIDE]);
    assert_eq!(seat, Point { x: BUILT_IN.width - AT_REST.width - 24.0, y: BUILT_IN.y + BUILT_IN.height - AT_REST.height - 24.0 });
}

#[test]
fn a_kept_seat_on_a_screen_there_now_is_kept_even_on_the_second_screen() {
    let kept = Point { x: 2000.0, y: 100.0 };
    assert_eq!(seat_of(Some(kept), BUILT_IN, &[BUILT_IN, BESIDE]), kept);
}

#[test]
fn a_kept_seat_on_a_screen_that_is_gone_falls_back_to_the_corner() {
    let kept = Point { x: 2000.0, y: 100.0 };
    assert_eq!(seat_of(Some(kept), BUILT_IN, &[BUILT_IN]), seat_of(None, BUILT_IN, &[BUILT_IN]));
}

#[test]
fn a_seat_half_off_the_edge_is_kept_while_its_middle_is_on_a_screen() {
    let edge = Point { x: BUILT_IN.width - AT_REST.width / 2.0 + 1.0, y: 400.0 };
    let past = Point { x: BUILT_IN.width - AT_REST.width / 2.0 - 1.0, y: 400.0 };
    assert_eq!(seat_of(Some(past), BUILT_IN, &[BUILT_IN]), past);
    assert_eq!(seat_of(Some(edge), BUILT_IN, &[BUILT_IN]), seat_of(None, BUILT_IN, &[BUILT_IN]));
}

#[test]
fn the_tray_opens_toward_the_middle_of_the_screen_it_stands_on() {
    let corner = seat_of(None, BUILT_IN, &[BUILT_IN]);
    let shown = shown_of(corner, &[BUILT_IN], TRAY);
    assert_eq!(shown.toward, Shown::Open { left: true, up: true });
    assert_eq!((shown.frame.x + shown.frame.width, shown.frame.y + shown.frame.height), (corner.x + AT_REST.width, corner.y + AT_REST.height));
    let top_left = Point { x: 40.0, y: 60.0 };
    let opened = shown_of(top_left, &[BUILT_IN], TRAY);
    assert_eq!(opened.toward, Shown::Open { left: false, up: false });
    assert_eq!((opened.frame.x, opened.frame.y, opened.frame.width, opened.frame.height), (40.0, 60.0, TRAY.width, TRAY.height));
}

#[test]
fn the_tray_stays_on_its_screen_and_no_taller_than_it() {
    let small = Area { x: 0.0, y: 0.0, width: 800.0, height: 500.0 };
    let near_top = Point { x: 600.0, y: 10.0 };
    let opened = shown_of(near_top, &[small], TRAY);
    assert_eq!(opened.toward, Shown::Open { left: true, up: false });
    assert_eq!((opened.frame.x, opened.frame.y, opened.frame.width, opened.frame.height), (600.0 + AT_REST.width - TRAY.width, 0.0, TRAY.width, 500.0));
}

#[test]
fn a_press_opens_the_tray_when_it_is_away_and_puts_it_away_when_it_is_open() {
    assert_eq!([pressed(Tray::Away), pressed(Tray::Open)], [Tray::Open, Tray::Away]);
}

#[test]
fn closing_a_window_ends_the_app_only_when_nothing_but_the_overlay_is_left() {
    assert!(ends_app(&[OVERLAY]));
    assert!(!ends_app(&[]));
    assert!(!ends_app(&["main", OVERLAY]));
    assert!(!ends_app(&["tend-board-home", OVERLAY]));
}

#[test]
fn the_keys_kept_in_settings_read_as_a_shortcut_and_others_are_refused_in_words() {
    assert!(keys_of("Control+Option+Space").is_ok());
    assert!(keys_of("Control+Shift+Command+KeyK").is_ok());
    assert_eq!(keys_of("Space").map(drop), Err("\"Space\" is not a key combination: it needs one or more of Control, Option, Shift and Command, then one key".to_owned()));
    assert!(keys_of("Control+Hyper").is_err());
}

#[test]
fn the_seat_is_kept_in_one_small_file_and_a_missing_or_unreadable_one_is_no_seat() {
    let folder = scratch();
    let file = folder.path().join(SEAT_FILE);
    assert_eq!(read_seat(&file), None);
    write_seat(&file, Point { x: 12.5, y: 40.0 }).expect("the seat is written");
    assert_eq!(read_seat(&file), Some(Point { x: 12.5, y: 40.0 }));
    std::fs::write(&file, "not a seat").expect("a broken file");
    assert_eq!(read_seat(&file), None);
}

#[test]
fn a_new_seat_is_written_beside_the_old_and_swapped_in_whole_leaving_only_the_seat_file() {
    let folder = scratch();
    let file = folder.path().join(SEAT_FILE);
    write_seat(&file, Point { x: 1.0, y: 2.0 }).expect("the first seat is written");
    write_seat(&file, Point { x: 300.0, y: 80.0 }).expect("the second seat is written");
    let kept: Vec<String> = std::fs::read_dir(folder.path()).expect("the folder").flatten().map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
    assert_eq!((read_seat(&file), kept), (Some(Point { x: 300.0, y: 80.0 }), vec![SEAT_FILE.to_owned()]));
    std::fs::write(&file, &br#"{"x": 300.0, "y"#[..]).expect("a half-written file");
    assert_eq!(read_seat(&file), None);
}

#[test]
fn with_nothing_to_talk_with_the_tray_opens_only_as_big_as_its_one_line() {
    let corner = seat_of(None, BUILT_IN, &[BUILT_IN]);
    let opened = shown_of(corner, &[BUILT_IN], size_of(Holds::Line));
    assert_eq!((size_of(Holds::Talk), opened.frame.width, opened.frame.height), (TRAY, LINE.width, LINE.height));
    assert_eq!((opened.frame.x + opened.frame.width, opened.frame.y + opened.frame.height), (corner.x + AT_REST.width, corner.y + AT_REST.height));
}
