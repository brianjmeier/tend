//! Files in the composer: what may come, and words sent while some are on their way.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;
use std::rc::Rc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::executor::block_on;
use tend_app::catalog::conversation::attaching::{Attachments, MOST_FILES, MOST_IMAGES, Picked, Ready, Standing, Uploads, upload};
use tend_app::catalog::conversation::composer::Call;
use tend_view::SessionId;
use tend_wire::r#gen::types::{MachinesDiscardInputType, SessionsPromptInputDelivery, UploadedFile};

fn picked(name: &str, mime: &str, size: usize) -> Picked {
    Picked { name: name.to_owned(), mime_type: mime.to_owned(), bytes: Rc::from(vec![7u8; size]) }
}

fn stored(name: &str) -> UploadedFile {
    UploadedFile {
        r#type: MachinesDiscardInputType::File,
        machine: "local".to_owned(),
        id: format!("id-{name}"),
        name: name.to_owned(),
        mime_type: "text/plain".to_owned(),
        size_bytes: 1u64.into(),
    }
}

#[test]
fn at_most_eight_files_and_four_images_come_and_an_empty_or_huge_image_is_refused() {
    let mut files = Attachments::default();

    for at in 0..MOST_IMAGES {
        files.add(picked(&format!("{at}.png"), "image/png", 1)).unwrap();
    }
    assert!(files.add(picked("more.png", "image/png", 1)).unwrap_err().contains("images"));
    for at in MOST_IMAGES..MOST_FILES {
        files.add(picked(&format!("{at}.txt"), "text/plain", 1)).unwrap();
    }
    assert!(files.add(picked("more.txt", "text/plain", 1)).unwrap_err().contains("files"));

    let mut fresh = Attachments::default();
    assert!(fresh.add(picked("empty.txt", "text/plain", 0)).unwrap_err().contains("empty"));
    assert!(fresh.add(picked("huge.png", "image/png", 8 * 1024 * 1024 + 1)).unwrap_err().contains("8 MiB"));
}

#[test]
fn words_without_files_or_with_every_file_in_go_at_once() {
    let mut files = Attachments::default();
    assert_eq!(files.send("plain".to_owned()), Some(Ready { words: "plain".to_owned(), files: Vec::new() }));

    let key = files.add(picked("a.txt", "text/plain", 1)).unwrap();
    files.settled(key, Ok(stored("a.txt")));
    assert_eq!(files.send("with".to_owned()), Some(Ready { words: "with".to_owned(), files: vec![stored("a.txt")] }));
    assert!(files.draft.is_empty());
}

#[test]
fn words_sent_while_a_file_is_on_its_way_wait_for_it_and_later_words_wait_their_turn() {
    let mut files = Attachments::default();
    let key = files.add(picked("a.txt", "text/plain", 1)).unwrap();

    assert_eq!(files.send("first".to_owned()), None);
    assert!(files.draft.is_empty(), "the draft clears at once");
    assert_eq!(files.send("second".to_owned()), None, "words said later never pass words still waiting");
    assert_eq!(files.next_ready(), None);

    files.settled(key, Ok(stored("a.txt")));

    assert_eq!(files.next_ready(), Some(Ready { words: "first".to_owned(), files: vec![stored("a.txt")] }));
    assert_eq!(files.next_ready(), Some(Ready { words: "second".to_owned(), files: Vec::new() }));
    assert_eq!(files.next_ready(), None);
}

#[test]
fn a_failed_file_holds_its_words_until_retried_sent_without_or_taken_back() {
    let mut files = Attachments::default();
    let key = files.add(picked("a.txt", "text/plain", 1)).unwrap();
    assert_eq!(files.send("words".to_owned()), None);
    files.settled(key, Err("no room".to_owned()));
    assert_eq!(files.next_ready(), None);
    let waiting = files.waiting[0].key;

    let again = files.retry(key).unwrap();
    assert_eq!(again.name, "a.txt");
    assert_eq!(files.waiting[0].slots[0].standing, Standing::Attaching);
    assert_eq!(files.retry(key), None, "only a failed file retries");

    files.settled(key, Err("still no room".to_owned()));
    files.without_failed(waiting);
    assert_eq!(files.next_ready(), Some(Ready { words: "words".to_owned(), files: Vec::new() }));

    let key = files.add(picked("b.txt", "text/plain", 1)).unwrap();
    assert_eq!(files.send("more".to_owned()), None);
    files.settled(key, Err("no room".to_owned()));
    let waiting = files.waiting[0].key;
    assert_eq!(files.take_back(waiting).as_deref(), Some("more"));
    assert!(files.waiting.is_empty());
    assert_eq!(files.draft.len(), 1, "the file returns to the draft");
}

#[test]
fn a_file_taken_out_lets_go_of_what_the_daemon_holds_even_when_it_lands_afterwards() {
    let mut files = Attachments::default();
    let in_flight = files.add(picked("a.txt", "text/plain", 1)).unwrap();
    assert_eq!(files.remove(in_flight), None);
    assert_eq!(files.settled(in_flight, Ok(stored("a.txt"))), Some(stored("a.txt")), "it landed after it was taken out");

    let held = files.add(picked("b.txt", "text/plain", 1)).unwrap();
    assert_eq!(files.settled(held, Ok(stored("b.txt"))), None);
    assert_eq!(files.remove(held), Some(stored("b.txt")));
}

#[derive(Default)]
struct Daemon {
    pieces: RefCell<Vec<(u64, Vec<u8>)>>,
    refuse: RefCell<Option<String>>,
}

impl Uploads for Daemon {
    fn begin<'a>(&'a self, _name: &'a str, _mime_type: &'a str, _size_bytes: u64) -> Call<'a, String> {
        Box::pin(async move { self.refuse.borrow().clone().map_or(Ok("token".to_owned()), Err) })
    }

    fn append<'a>(&'a self, _token: &'a str, offset: u64, data: String) -> Call<'a, ()> {
        Box::pin(async move {
            self.pieces.borrow_mut().push((offset, STANDARD.decode(data).unwrap()));
            Ok(())
        })
    }

    fn complete<'a>(&'a self, _token: &'a str) -> Call<'a, UploadedFile> {
        Box::pin(async move { Ok(stored("big.bin")) })
    }

    fn discard<'a>(&'a self, _file: &'a UploadedFile) -> Call<'a, ()> {
        Box::pin(async move { Ok(()) })
    }

    fn say<'a>(&'a self, _session: &'a SessionId, _words: &'a str, _files: &'a [UploadedFile], _delivery: SessionsPromptInputDelivery) -> Call<'a, ()> {
        Box::pin(async move { Ok(()) })
    }
}

#[test]
fn a_file_goes_in_pieces_each_at_its_offset_and_a_refusal_comes_back_in_its_words() {
    let daemon = Daemon::default();
    let file = picked("big.bin", "application/octet-stream", 2 * 1024 * 1024 + 5);

    assert_eq!(block_on(upload(&daemon, &file)), Ok(stored("big.bin")));

    let pieces = daemon.pieces.borrow();
    assert_eq!(pieces.iter().map(|(offset, _)| *offset).collect::<Vec<_>>(), [0, 1024 * 1024, 2 * 1024 * 1024]);
    assert_eq!(pieces.iter().map(|(_, piece)| piece.len()).sum::<usize>(), file.bytes.len());

    *daemon.refuse.borrow_mut() = Some("no room".to_owned());
    assert_eq!(block_on(upload(&daemon, &file)), Err("no room".to_owned()));
}
