//! A22's real scanner with no camera: frames are drawn by `qrcode` into luma, and the webview's
//! camera is a Dioxus document whose eval plays those frames and hears what Rust tells it.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;
use std::collections::VecDeque;
use std::rc::Rc;
use std::sync::Arc;
use std::task::{Context, Poll, Waker};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use dioxus::document::{Document, Eval, EvalError, Evaluator};
use dioxus::prelude::*;
use dioxus::signals::{Owner, UnsyncStorage};
use serde_json::{Value, json};
use tend_app::pairing::{Invitation, Scanner, read_frame, use_camera_scanner};

const WIDTH: usize = 640;
const HEIGHT: usize = 480;

fn invitation() -> Invitation {
    Invitation {
        doors: vec!["wss://relay.tend.test/home/7f3a".to_owned(), "ws://192.168.1.20:4823/".to_owned()],
        fingerprint: "MZXW6YTBOI3DEMRSGQ2TMNZYHE4TCMRTGQ2TMNZYHE".to_owned(),
        code: "K7QP-2MXD".to_owned(),
    }
}

/// `text` as a QR, four pixels a module inside its quiet zone, on a mid-grey frame.
fn frame_of(text: &str) -> Vec<u8> {
    let code = qrcode::QrCode::new(text).unwrap();
    let (modules, colors) = (code.width(), code.to_colors());
    let scale = 4;
    let side = (modules + 8) * scale;
    let (left, top) = ((WIDTH - side) / 2, (HEIGHT - side) / 2);
    let mut luma = vec![128; WIDTH * HEIGHT];
    for y in 0..side {
        for x in 0..side {
            let (mx, my) = ((x / scale).wrapping_sub(4), (y / scale).wrapping_sub(4));
            let dark = mx < modules && my < modules && colors[my * modules + mx] == qrcode::Color::Dark;
            luma[(top + y) * WIDTH + left + x] = if dark { 20 } else { 235 };
        }
    }
    luma
}

fn shown(luma: &[u8]) -> Value {
    json!({ "frame": { "width": WIDTH, "height": HEIGHT, "luma": STANDARD.encode(luma) } })
}

#[test]
fn a_frame_showing_the_invitation_qr_reads_back_its_text() {
    let text = invitation().text();

    assert_eq!(read_frame(WIDTH, HEIGHT, &frame_of(&text)), Some(text));
}

#[test]
fn a_frame_showing_no_code_or_another_code_reads_nothing() {
    assert_eq!(read_frame(WIDTH, HEIGHT, &vec![128; WIDTH * HEIGHT]), None);
    assert_eq!(read_frame(WIDTH, HEIGHT, &frame_of("https://example.test/menu")), None, "a QR that is not Tend's is not an invitation");
}

#[test]
fn a_frame_whose_pixels_do_not_fill_its_size_reads_nothing() {
    let luma = frame_of(&invitation().text());

    assert_eq!(read_frame(WIDTH, HEIGHT + 1, &luma), None);
    assert_eq!(read_frame(usize::MAX, 2, &luma), None);
    assert_eq!(read_frame(0, 0, &[]), None);
}

/// What the webview's camera shows Rust, and what Rust told it.
#[derive(Default)]
struct Camera {
    shows: VecDeque<Value>,
    heard: Vec<Value>,
    listening: Option<Waker>,
}

#[derive(Clone)]
struct CameraDocument {
    camera: Rc<RefCell<Camera>>,
    owners: Rc<RefCell<Vec<Owner<UnsyncStorage>>>>,
}

struct CameraEval(Rc<RefCell<Camera>>);

impl Evaluator for CameraEval {
    fn send(&self, data: Value) -> Result<(), EvalError> {
        let mut camera = self.0.borrow_mut();
        camera.heard.push(data);
        if let Some(listening) = camera.listening.take() {
            listening.wake();
        }
        Ok(())
    }

    /// Once its frames are shown the camera shows nothing more.
    fn poll_recv(&mut self, _: &mut Context<'_>) -> Poll<Result<Value, EvalError>> {
        self.0.borrow_mut().shows.pop_front().map_or(Poll::Pending, |shown| Poll::Ready(Ok(shown)))
    }

    fn poll_join(&mut self, _: &mut Context<'_>) -> Poll<Result<Value, EvalError>> {
        Poll::Pending
    }
}

impl Document for CameraDocument {
    fn eval(&self, _: String) -> Eval {
        let owner = Owner::<UnsyncStorage>::default();
        let eval = Eval::new(owner.insert(Box::new(CameraEval(self.camera.clone())) as Box<dyn Evaluator>));
        self.owners.borrow_mut().push(owner);
        eval
    }
}

#[derive(Clone, Default)]
struct Made(Rc<RefCell<Option<Arc<dyn Scanner>>>>);

#[allow(non_snake_case)]
fn ScanScreen() -> Element {
    let scanner = use_camera_scanner();
    consume_context::<Made>().0.borrow_mut().get_or_insert(scanner);
    rsx! {}
}

struct Phone {
    dom: VirtualDom,
    camera: Rc<RefCell<Camera>>,
    scanner: Arc<dyn Scanner>,
}

fn phone(shows: Vec<Value>) -> Phone {
    let camera = Rc::new(RefCell::new(Camera { shows: shows.into(), ..Camera::default() }));
    let document = CameraDocument { camera: camera.clone(), owners: Rc::default() };
    let made = Made::default();
    let mut dom = VirtualDom::new(ScanScreen).with_root_context(Rc::new(document) as Rc<dyn Document>).with_root_context(made.clone());
    dom.rebuild_in_place();
    let scanner = made.0.borrow_mut().take().unwrap();
    Phone { dom, camera, scanner }
}

impl Phone {
    async fn scan(&mut self) -> Result<String, String> {
        let mut scan = self.scanner.scan();
        loop {
            tokio::select! {
                read = &mut scan => return read,
                () = self.dom.wait_for_work() => self.dom.render_immediate(&mut dioxus::dioxus_core::NoOpMutations),
            }
        }
    }

    /// Runs the phone until Rust has told the camera `n` things.
    async fn hear(&mut self, n: usize) {
        let camera = self.camera.clone();
        let mut heard = std::pin::pin!(std::future::poll_fn(move |cx| {
            let mut camera = camera.borrow_mut();
            if camera.heard.len() >= n {
                return Poll::Ready(());
            }
            camera.listening = Some(cx.waker().clone());
            Poll::Pending
        }));
        loop {
            tokio::select! {
                () = &mut heard => return,
                () = self.dom.wait_for_work() => self.dom.render_immediate(&mut dioxus::dioxus_core::NoOpMutations),
            }
        }
    }

    fn heard(&self) -> Vec<Value> {
        self.camera.borrow().heard.clone()
    }
}

#[tokio::test]
async fn the_camera_scans_until_a_frame_shows_an_invitation_then_stops() {
    let text = invitation().text();
    let mut p = phone(vec![shown(&vec![128; WIDTH * HEIGHT]), shown(&frame_of("https://example.test/menu")), shown(&frame_of(&text))]);

    assert_eq!(p.scan().await, Ok(text));
    assert_eq!(p.heard(), vec![json!("next"), json!("next"), json!("stop")], "each missed frame asks for the next; the read one stops the camera");
}

#[tokio::test]
async fn a_camera_the_phone_refuses_answers_in_words_naming_what_to_do() {
    for (name, words) in [
        ("NotAllowedError", "Allow it in this phone's settings"),
        ("NotFoundError", "no camera Tend can use"),
        ("NotReadableError", "Another app is using the camera"),
        ("AbortError", "The camera did not start (AbortError)."),
    ] {
        let mut p = phone(vec![json!({ "refused": name })]);

        let refused = p.scan().await.unwrap_err();

        assert!(refused.contains(words), "{name}: {refused}");
    }
}

#[tokio::test]
async fn a_scan_dropped_before_it_reads_a_code_stops_the_camera() {
    let mut p = phone(vec![shown(&vec![128; WIDTH * HEIGHT])]);
    let scanner = p.scanner.clone();
    let scan = scanner.scan();
    p.hear(1).await;
    assert_eq!(p.heard(), vec![json!("next")], "the frame showed no code, so the camera keeps scanning");

    drop(scan);
    p.hear(2).await;

    assert_eq!(p.heard(), vec![json!("next"), json!("stop")]);
}

#[tokio::test]
async fn a_scan_after_its_screen_is_gone_says_the_screen_closed() {
    let p = phone(vec![]);
    let scanner = p.scanner.clone();
    drop(p);

    assert_eq!(scanner.scan().await, Err("the scan screen closed".to_owned()));
}
