#![cfg(target_os = "macos")]
#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::cell::Cell;

use tend_window::overlay::{AT_REST, Area, Does, Holds, Keyboard, KeyboardLet, LINE, OVERLAY, Point, SEAT_FILE, Shown, TRAY, Toward, Tray, away_on, bottom_up, carried_to, ends_app, give_back, keys_of, leaves_first, let_go_unless, on_holds, on_keys, pressed, settles, told_to, read_seat, rest_of, retold, seat_in, seat_of, shown_of, size_of, toward_of, write_seat};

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
    assert_eq!(shown.toward, Toward { left: true, up: true });
    assert_eq!((shown.frame.x + shown.frame.width, shown.frame.y + shown.frame.height), (corner.x + AT_REST.width, corner.y + AT_REST.height));
    let top_left = Point { x: 40.0, y: 60.0 };
    let opened = shown_of(top_left, &[BUILT_IN], TRAY);
    assert_eq!(opened.toward, Toward { left: false, up: false });
    assert_eq!((opened.frame.x, opened.frame.y, opened.frame.width, opened.frame.height), (40.0, 60.0, TRAY.width, TRAY.height));
}

#[test]
fn the_tray_stays_on_its_screen_and_no_taller_than_the_room_it_opens_into() {
    let small = Area { x: 0.0, y: 0.0, width: 800.0, height: 500.0 };
    let near_top = Point { x: 600.0, y: 10.0 };
    let opened = shown_of(near_top, &[small], TRAY);
    assert_eq!(opened.toward, Toward { left: true, up: false });
    assert_eq!((opened.frame.x, opened.frame.y, opened.frame.width, opened.frame.height), (192.0, 10.0, TRAY.width, 490.0));
}

#[test]
fn whichever_way_it_opens_and_however_small_the_screen_the_tray_keeps_tendy_on_its_seat_and_its_far_edge_on_the_screen() {
    let screens = [BUILT_IN, BESIDE, Area { x: 0.0, y: 0.0, width: 700.0, height: 420.0 }, Area { x: -900.0, y: 40.0, width: 900.0, height: 600.0 }];
    for screen in screens {
        let seats = [
            Point { x: screen.x + 8.0, y: screen.y + 8.0 },
            Point { x: screen.x + screen.width - AT_REST.width - 8.0, y: screen.y + 8.0 },
            Point { x: screen.x + 8.0, y: screen.y + screen.height - AT_REST.height - 8.0 },
            Point { x: screen.x + screen.width - AT_REST.width - 8.0, y: screen.y + screen.height - AT_REST.height - 8.0 },
            Point { x: screen.x + screen.width / 2.0 - AT_REST.width / 2.0 + 1.0, y: screen.y + screen.height / 2.0 - AT_REST.height / 2.0 - 1.0 },
            Point { x: screen.x + screen.width / 2.0 - AT_REST.width / 2.0 - 1.0, y: screen.y + screen.height / 2.0 - AT_REST.height / 2.0 + 1.0 },
        ];
        for seat in seats {
            for size in [TRAY, LINE] {
                let opened = shown_of(seat, &[screen], size);
                let frame = opened.frame;
                assert_eq!(seat_in(frame, opened.toward), seat, "{seat:?} on {screen:?}");
                assert!(frame.x >= screen.x && frame.x + frame.width <= screen.x + screen.width, "{frame:?} across {screen:?}");
                assert!(frame.y >= screen.y && frame.y + frame.height <= screen.y + screen.height, "{frame:?} down {screen:?}");
                assert!(frame.width <= size.width && frame.height <= size.height && frame.width >= AT_REST.width && frame.height >= AT_REST.height, "{frame:?}");
            }
        }
    }
}

#[test]
fn it_opens_left_and_up_exactly_when_its_middle_is_past_the_middle_of_its_screen() {
    let half = Point { x: BUILT_IN.x + BUILT_IN.width / 2.0 - AT_REST.width / 2.0, y: BUILT_IN.y + BUILT_IN.height / 2.0 - AT_REST.height / 2.0 };
    assert_eq!(toward_of(half, &[BUILT_IN]), Toward { left: false, up: false });
    assert_eq!(toward_of(Point { x: half.x + 0.5, y: half.y }, &[BUILT_IN]), Toward { left: true, up: false });
    assert_eq!(toward_of(Point { x: half.x, y: half.y + 0.5 }, &[BUILT_IN]), Toward { left: false, up: true });
    assert_eq!(toward_of(Point { x: 1600.0, y: -280.0 }, &[BUILT_IN, BESIDE]), Toward { left: false, up: false });
    assert_eq!(toward_of(Point { x: 3300.0, y: 600.0 }, &[BUILT_IN, BESIDE]), Toward { left: true, up: true });
}

#[test]
fn put_away_it_stands_on_its_seat_at_rest_size() {
    assert_eq!(rest_of(Point { x: 300.0, y: 80.0 }), Area { x: 300.0, y: 80.0, width: AT_REST.width, height: AT_REST.height });
}

#[test]
fn a_frame_counted_from_the_top_of_the_main_screen_is_handed_to_appkit_counted_from_its_bottom() {
    let frame = Area { x: 232.0, y: 10.0, width: 480.0, height: 490.0 };
    assert_eq!(bottom_up(frame, 982.0), Area { x: 232.0, y: 482.0, width: 480.0, height: 490.0 });
    assert_eq!(bottom_up(Area { x: 1600.0, y: -280.0, width: 112.0, height: 120.0 }, 982.0), Area { x: 1600.0, y: 1142.0, width: 112.0, height: 120.0 });
}

#[test]
fn carried_while_away_the_page_is_told_again_only_when_tendy_crosses_the_middle_of_its_screen() {
    let away = Shown { kind: Tray::Away, toward: Toward { left: true, up: true } };
    let corner = seat_of(None, BUILT_IN, &[BUILT_IN]);
    assert_eq!(retold(away, corner, &[BUILT_IN]), None);
    assert_eq!(retold(away, Point { x: 40.0, y: corner.y }, &[BUILT_IN]), Some(Shown { kind: Tray::Away, toward: Toward { left: false, up: true } }));
    let open = Shown { kind: Tray::Open, toward: Toward { left: true, up: true } };
    assert_eq!(retold(open, Point { x: 40.0, y: 60.0 }, &[BUILT_IN]), None);
}

const CHAT: &str = "the chat";
const TEND: &str = "Tend";

/// Moves the keyboard as macOS does: the chat takes it from the window in front, which stays in front and gets it back once the chat lets go.
struct Mac {
    front: Cell<(&'static str, &'static str)>,
    tends_last: Cell<Option<&'static str>>,
    chat_has_it: Cell<bool>,
    chat_lets_go: bool,
    asked: Cell<u32>,
}

impl Mac {
    fn with_in_front(app: &'static str, window: &'static str) -> Mac {
        let mac = Mac { front: Cell::new((app, window)), tends_last: Cell::new(None), chat_has_it: Cell::new(false), chat_lets_go: true, asked: Cell::new(0) };
        mac.person_goes_to(app, window);
        mac
    }

    fn person_goes_to(&self, app: &'static str, window: &'static str) {
        self.front.set((app, window));
        self.chat_has_it.set(false);
        if app == TEND {
            self.tends_last.set(Some(window));
        }
    }

    fn chat_takes_it(&self) {
        self.chat_has_it.set(true);
    }

    fn typing_reaches(&self) -> &'static str {
        if self.chat_has_it.get() { CHAT } else { self.front.get().1 }
    }
}

impl Keyboard for Mac {
    fn is_with_the_chat(&self) -> bool {
        self.chat_has_it.get()
    }

    fn tend_is_in_front(&self) -> bool {
        self.front.get().0 == TEND
    }

    fn to_tends_window(&self) -> bool {
        self.asked.set(self.asked.get() + 1);
        let window = self.tends_last.get();
        if let Some(window) = window {
            self.person_goes_to(TEND, window);
        }
        window.is_some()
    }

    fn let_go(&self) {
        self.asked.set(self.asked.get() + 1);
        self.chat_has_it.set(!self.chat_lets_go);
    }
}

#[test]
fn a_chat_opened_over_another_app_gives_the_keyboard_back_to_the_window_that_had_it() {
    let mac = Mac::with_in_front("Chrome", "a page");
    mac.chat_takes_it();
    assert_eq!(mac.typing_reaches(), CHAT);
    assert_eq!((give_back(&mac), mac.typing_reaches()), (Ok(()), "a page"));
}

#[test]
fn an_app_or_a_window_the_person_went_to_since_keeps_the_keyboard_also_when_the_press_on_tendy_took_it_first() {
    let mac = Mac::with_in_front("Chrome", "a page");
    mac.chat_takes_it();
    for (app, window) in [("Notes", "a note"), (TEND, "a garden"), ("Chrome", "another page")] {
        mac.person_goes_to(app, window);
        mac.chat_takes_it();
        assert_eq!((give_back(&mac), mac.typing_reaches()), (Ok(()), window));
    }
}

#[test]
fn a_chat_opened_over_one_of_tends_windows_gives_the_keyboard_to_the_one_used_last() {
    let mac = Mac::with_in_front(TEND, "the main window");
    mac.chat_takes_it();
    assert_eq!((give_back(&mac), mac.typing_reaches()), (Ok(()), "the main window"));
    mac.chat_takes_it();
    mac.person_goes_to(TEND, "a board");
    mac.chat_takes_it();
    assert_eq!((give_back(&mac), mac.typing_reaches()), (Ok(()), "a board"));
}

#[test]
fn a_chat_without_the_keyboard_is_put_away_without_moving_it() {
    let mac = Mac::with_in_front("Chrome", "a page");
    assert_eq!((give_back(&mac), mac.asked.get(), mac.typing_reaches()), (Ok(()), 0, "a page"));
}

#[test]
fn for_a_tendy_that_takes_over_the_open_chat_lets_the_keyboard_go_unless_the_page_says_it_is_in_use() {
    let mac = Mac::with_in_front("Chrome", "a page");
    assert_eq!((let_go_unless(true, Tray::Open, Tray::Open, &mac), mac.asked.get()), (Ok(KeyboardLet::Elsewhere), 0));
    mac.chat_takes_it();
    assert_eq!((let_go_unless(true, Tray::Open, Tray::Open, &mac), mac.typing_reaches()), (Ok(KeyboardLet::Kept), CHAT));
    assert_eq!((let_go_unless(false, Tray::Open, Tray::Open, &mac), mac.typing_reaches()), (Ok(KeyboardLet::LetGo), "a page"));
    let told = [KeyboardLet::Elsewhere, KeyboardLet::LetGo, KeyboardLet::Kept].map(|one| serde_json::to_value(one).expect("it is written"));
    assert_eq!(told, ["elsewhere", "let-go", "kept"]);
}

#[test]
fn a_chat_that_has_opened_before_the_page_hears_of_it_keeps_the_keyboard() {
    let mac = Mac::with_in_front("Chrome", "a page");
    mac.chat_takes_it();
    for sees in [Tray::Away, Tray::Told] {
        assert_eq!((let_go_unless(false, sees, Tray::Open, &mac), mac.typing_reaches()), (Ok(KeyboardLet::Kept), CHAT));
    }
    assert_eq!((let_go_unless(false, Tray::Away, Tray::Away, &mac), mac.typing_reaches()), (Ok(KeyboardLet::LetGo), "a page"));
    assert_eq!(serde_json::from_value::<Tray>(serde_json::json!("open")).expect("the page's word is read"), Tray::Open);
}

#[test]
fn with_none_of_tends_windows_to_see_the_chat_lets_the_keyboard_go_and_says_so_when_it_could_not() {
    let mac = Mac { tends_last: Cell::new(None), ..Mac::with_in_front(TEND, "nothing") };
    mac.chat_takes_it();
    assert_eq!((give_back(&mac), mac.is_with_the_chat()), (Ok(()), false));
    let stuck = Mac { chat_lets_go: false, ..Mac::with_in_front("Chrome", "a page") };
    stuck.chat_takes_it();
    assert_eq!(give_back(&stuck), Err("Home's Tendy could not let the keyboard go".to_owned()));
}

#[test]
fn at_rest_size_the_seat_is_the_window_itself_whichever_way_it_opens() {
    let rest = rest_of(Point { x: 300.0, y: 80.0 });
    for toward in [Toward { left: false, up: false }, Toward { left: true, up: false }, Toward { left: false, up: true }, Toward { left: true, up: true }] {
        assert_eq!(seat_in(rest, toward), Point { x: 300.0, y: 80.0 });
    }
}

#[test]
fn carried_while_the_tray_is_open_the_seat_follows_tendy_so_putting_it_away_leaves_tendy_where_it_was_dropped() {
    let corner = seat_of(None, BUILT_IN, &[BUILT_IN]);
    let opened = shown_of(corner, &[BUILT_IN], TRAY);
    let dropped = Area { x: opened.frame.x - 300.0, y: opened.frame.y - 40.0, ..opened.frame };
    let seat = carried_to(opened.toward, corner, dropped).expect("the seat moves with the window");
    assert_eq!(seat, Point { x: corner.x - 300.0, y: corner.y - 40.0 });
    assert_eq!(rest_of(seat), Area { x: dropped.x + dropped.width - AT_REST.width, y: dropped.y + dropped.height - AT_REST.height, width: AT_REST.width, height: AT_REST.height });
}

#[test]
fn the_frames_the_shell_itself_gives_the_window_are_no_carry() {
    let screens = [BUILT_IN, BESIDE];
    for seat in [seat_of(None, BUILT_IN, &[BUILT_IN]), Point { x: 40.0, y: 60.0 }, Point { x: 3300.0, y: 600.0 }] {
        for size in [TRAY, LINE] {
            let opened = shown_of(seat, &screens, size);
            assert_eq!(carried_to(opened.toward, seat, opened.frame), None, "{seat:?} opened");
            assert_eq!(carried_to(opened.toward, seat, rest_of(seat)), None, "{seat:?} put away");
        }
    }
}

#[test]
fn carried_while_away_the_seat_is_where_the_window_was_dropped() {
    let away = Toward { left: true, up: true };
    assert_eq!(carried_to(away, Point { x: 1376.0, y: 801.0 }, rest_of(Point { x: 40.0, y: 801.0 })), Some(Point { x: 40.0, y: 801.0 }));
}

#[test]
fn put_away_after_being_carried_to_the_other_side_the_page_is_laid_out_toward_where_it_will_open_next() {
    let corner = seat_of(None, BUILT_IN, &[BUILT_IN]);
    assert_eq!(away_on(corner, &[BUILT_IN]), Shown { kind: Tray::Away, toward: Toward { left: true, up: true } });
    assert_eq!(away_on(Point { x: 40.0, y: 60.0 }, &[BUILT_IN]), Shown { kind: Tray::Away, toward: shown_of(Point { x: 40.0, y: 60.0 }, &[BUILT_IN], TRAY).toward });
}

#[test]
fn the_page_hears_which_way_tendy_opens_even_while_away() {
    let away = Shown { kind: Tray::Away, toward: Toward { left: true, up: false } };
    let open = Shown { kind: Tray::Open, toward: Toward { left: false, up: true } };
    assert_eq!(serde_json::to_value(away).expect("away is written"), serde_json::json!({ "kind": "away", "left": true, "up": false }));
    assert_eq!(serde_json::to_value(open).expect("open is written"), serde_json::json!({ "kind": "open", "left": false, "up": true }));
}

#[test]
fn a_press_opens_the_tray_when_it_is_away_and_puts_it_away_when_it_is_open() {
    assert_eq!([pressed(Tray::Away), pressed(Tray::Open)], [Tray::Open, Tray::Away]);
}

#[test]
fn the_shortcut_gives_an_open_chat_that_lost_the_keyboard_the_keyboard_back_and_puts_it_away_when_it_has_it() {
    assert_eq!([Tray::Away, Tray::Told].map(|tray| [on_keys(tray, false), on_keys(tray, true)]), [[Does::Open { takes_keyboard: true }; 2]; 2]);
    assert_eq!([on_keys(Tray::Open, false), on_keys(Tray::Open, true)], [Does::Open { takes_keyboard: true }, Does::PutAway]);
}

#[test]
fn an_open_chat_that_only_changes_its_size_takes_the_keyboard_from_nobody() {
    assert_eq!([Tray::Open, Tray::Away, Tray::Told].map(on_holds), [Some(Does::Open { takes_keyboard: false }), None, None]);
}

#[test]
fn a_reply_beside_tendy_shows_only_while_away_and_a_press_on_it_opens_the_tray() {
    assert_eq!([told_to(Tray::Away, true), told_to(Tray::Told, false)], [Some(Tray::Told), Some(Tray::Away)]);
    assert_eq!([told_to(Tray::Open, true), told_to(Tray::Open, false), told_to(Tray::Away, false), told_to(Tray::Told, true)], [None, None, None, None]);
    assert_eq!(pressed(Tray::Told), Tray::Open);
    let told = Shown { kind: Tray::Told, toward: Toward { left: true, up: true } };
    assert_eq!(serde_json::to_value(told).expect("told is written"), serde_json::json!({ "kind": "told", "left": true, "up": true }));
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

#[test]
fn put_away_from_the_chat_or_a_reply_the_page_leaves_before_the_window_shrinks_and_already_away_it_shrinks_at_once() {
    assert_eq!([Tray::Open, Tray::Told, Tray::Away].map(leaves_first), [true, true, false]);
}

#[test]
fn a_settle_shrinks_only_the_put_away_it_was_for_and_one_that_comes_after_a_reopen_is_ignored() {
    let away = Shown { kind: Tray::Away, toward: Toward { left: true, up: true } };
    let open = Shown { kind: Tray::Open, toward: away.toward };
    let elsewhere = Shown { kind: Tray::Away, toward: Toward { left: false, up: true } };
    assert!(settles(Some(away), away));
    assert!(!settles(None, away));
    assert!(!settles(Some(away), open));
    assert!(!settles(Some(open), open));
    assert!(!settles(Some(elsewhere), away));
}

#[test]
fn the_chat_and_the_reply_leave_room_for_their_shadow_and_tendy_stays_at_rest_size() {
    assert_eq!([(TRAY.width, TRAY.height), (LINE.width, LINE.height), (AT_REST.width, AT_REST.height)], [(520.0, 660.0), (400.0, 232.0), (112.0, 120.0)]);
}
