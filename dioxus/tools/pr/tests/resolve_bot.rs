#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{REST, TEND, agent, answer, comment, done, facts, garden, person_author, pr_ref, shows};
use futures::executor::block_on;
use serde_json::json;
use tend_sdk::SettingId;
use tend_sdk::world::{Bytes, HttpResponse, Method};

// traces: T3 test "pr.resolve_bot posts only the comment the person's github.bot_nudge names, once per head, and a post GitHub did not answer that landed is not repeated"
#[test]
fn resolve_bot_posts_its_one_comment_once_per_head_and_never_repeats_one_that_landed_unanswered() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    let comments = format!("{REST}/issues/7/comments");
    shows(world, &facts());
    answer(world, Method::Post, &comments, HttpResponse { status: 502, headers: Vec::new(), body: Bytes::from("{}") });
    let mut landed = facts();
    landed.comments.push(github::Comment { body: "@coderabbitai resolve".to_owned(), ..comment("C1", person_author(TEND)) });
    shows(world, &landed);

    let first = done(block_on(pr::resolve_bot(&cx, &pr_ref())));
    shows(world, &landed);
    let again = done(block_on(pr::resolve_bot(&cx, &pr_ref())));

    let posts: Vec<_> = world.http.sent().into_iter().filter(|sent| sent.method == Method::Post && sent.url == comments).collect();
    assert_eq!(posts.len(), 1, "the landed post is not repeated, and the same head is not asked twice");
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&posts[0].body).unwrap(), json!({ "body": "@coderabbitai resolve" }));
    assert!(first.fields()["done"].as_str().unwrap().starts_with("Asked the review bot to resolve its threads on #7"), "{first:?}");
    assert!(again.fields()["done"].as_str().unwrap().contains("already asked at head000"), "{again:?}");
}

#[test]
fn resolve_bot_posts_the_comment_the_person_chose_and_refuses_when_there_is_none() {
    let garden = garden();
    let world = garden.world();
    let comments = format!("{REST}/issues/7/comments");
    garden.choose(SettingId::parse("github.bot_nudge").unwrap(), json!(""));
    shows(world, &facts());
    let none = block_on(pr::resolve_bot(&agent(&garden), &pr_ref()));
    garden.choose(SettingId::parse("github.bot_nudge").unwrap(), json!("/greptile resolve"));
    shows(world, &facts());
    answer(world, Method::Post, &comments, HttpResponse { status: 201, headers: Vec::new(), body: Bytes::from("{}") });

    done(block_on(pr::resolve_bot(&agent(&garden), &pr_ref())));

    assert!(matches!(none, tend_sdk::Answer::Refused(_)), "{none:?}");
    let posts: Vec<_> = world.http.sent().into_iter().filter(|sent| sent.method == Method::Post && sent.url == comments).collect();
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&posts[0].body).unwrap(), json!({ "body": "/greptile resolve" }));
}
