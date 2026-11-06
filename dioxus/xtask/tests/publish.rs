//! `cargo xtask publish`: what it asks `gh` to do with a release folder, run against a fake `gh`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Mutex;

use xtask::publish::{Process, Ran, Ready, publish};
use xtask::release::{artifact_base, artifact_name, feed};

/// A `gh` that answers `release view` as told and notes every call.
struct FakeGh {
    feed_release: Ran,
    calls: Mutex<Vec<String>>,
}

impl Process for FakeGh {
    fn run(&self, program: &str, args: &[String]) -> Result<Ran, String> {
        self.calls.lock().unwrap().push(format!("{program} {}", args.join(" ")));
        if args.first().map(String::as_str) == Some("release") && args.get(1).map(String::as_str) == Some("view") {
            return Ok(self.feed_release.clone());
        }
        Ok(Ran { ok: true, out: String::new(), err: String::new() })
    }
}

fn gh(feed_release: Ran) -> FakeGh {
    FakeGh { feed_release, calls: Mutex::new(Vec::new()) }
}

fn exists() -> Ran {
    Ran { ok: true, out: "{\"tagName\":\"rust-latest\"}".into(), err: String::new() }
}

fn absent() -> Ran {
    Ran { ok: false, out: String::new(), err: "release not found".into() }
}

fn ready(version: &str) -> Ready {
    let dir = PathBuf::from("/out");
    let name = artifact_name(version);
    Ready {
        version: version.to_owned(),
        commit: "0123abcd".into(),
        artifact: dir.join(&name),
        signature: dir.join(format!("{name}.sig")),
        feed: dir.join("latest.json"),
        feed_text: feed(&artifact_base(version), &name, "c2ln"),
    }
}

fn run(r: &Ready, dry_run: bool, fake: &FakeGh) -> (Result<(), String>, Vec<String>) {
    let mut said = Vec::new();
    let done = publish(r, dry_run, fake, &mut |line| said.push(line));
    (done, said)
}

#[test]
fn a_dry_run_only_reads_and_says_each_upload_it_would_make() {
    let fake = gh(exists());

    let (done, said) = run(&ready("0.2.0"), true, &fake);

    done.unwrap();
    let calls = fake.calls.lock().unwrap();
    assert_eq!(*calls, vec!["gh release view rust-latest --repo brianjmeier/tend --json tagName".to_owned()]);
    let said = said.join("\n");
    assert!(
        said.contains(
            "gh release create rust-v0.2.0 /out/Tend-0.2.0.app.tar.gz /out/Tend-0.2.0.app.tar.gz.sig /out/latest.json --repo brianjmeier/tend --target 0123abcd"
        ),
        "{said}"
    );
    assert!(said.contains("gh release upload rust-latest /out/latest.json --repo brianjmeier/tend --clobber"), "{said}");
    assert!(said.contains("Dry run"), "{said}");
}

#[test]
fn the_version_is_published_before_the_feed_moves_to_it() {
    let fake = gh(exists());

    run(&ready("0.2.0"), false, &fake).0.unwrap();

    let calls = fake.calls.lock().unwrap();
    assert!(calls[0].starts_with("gh release view rust-latest"), "{calls:?}");
    assert!(calls[1].starts_with("gh release create rust-v0.2.0 "), "{calls:?}");
    assert!(calls[2].starts_with("gh release upload rust-latest /out/latest.json"), "{calls:?}");
    assert_eq!(calls.len(), 3);
}

#[test]
fn the_first_publish_makes_the_feed_release() {
    let fake = gh(absent());

    run(&ready("0.2.0"), false, &fake).0.unwrap();

    let calls = fake.calls.lock().unwrap();
    assert!(calls[2].starts_with("gh release create rust-latest /out/latest.json --repo brianjmeier/tend --target 0123abcd"), "{calls:?}");
}

#[test]
fn neither_release_becomes_the_repositorys_latest_and_a_candidate_is_a_prerelease() {
    let fake = gh(absent());

    run(&ready("0.2.0-rc1"), false, &fake).0.unwrap();

    let calls = fake.calls.lock().unwrap();
    assert!(calls[1].contains("--latest=false") && calls[1].contains("--prerelease"), "{calls:?}");
    assert!(calls[2].contains("--latest=false") && !calls[2].contains("--prerelease"), "{calls:?}");
}

#[test]
fn a_feed_naming_another_release_is_refused_before_anything_is_asked() {
    let fake = gh(exists());
    let mut r = ready("0.2.0");
    r.feed_text = feed(&artifact_base("0.1.9"), &artifact_name("0.1.9"), "c2ln");

    let (done, _) = run(&r, false, &fake);

    assert!(done.is_err());
    assert!(fake.calls.lock().unwrap().is_empty());
}

#[test]
fn a_feed_release_gh_cannot_read_stops_the_publish() {
    let fake = gh(Ran { ok: false, out: String::new(), err: "HTTP 401: Bad credentials".into() });

    let (done, said) = run(&ready("0.2.0"), true, &fake);

    assert!(done.unwrap_err().contains("Bad credentials"));
    assert!(!said.join("\n").contains("gh release create"), "{said:?}");
}
