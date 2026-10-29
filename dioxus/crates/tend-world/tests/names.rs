#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_world::{Branch, CommitId, GroupId, MachineId, RefName};

#[test]
fn a_branch_ref_commit_or_machine_outside_its_grammar_is_refused() {
    for good in ["main", "brian/the-1234-notifications", "release/0.1"] {
        assert_eq!(Branch::parse(good).unwrap().as_str(), good);
    }
    for bad in ["", "-x", "a..b", "a b", "a~1", "a^", "a:b", "a?", "a*", "a[b", "a\\b", "a/", "/a", "a//b", ".a", "a/.b", "a.lock", "a.", "a@{b", "@", "HEAD"] {
        assert!(Branch::parse(bad).is_err(), "{bad:?} passed as a branch");
    }

    assert!(RefName::parse("refs/tend/archive/quiet-heron/1").is_ok());
    assert!(RefName::parse("heads/main").is_err() && RefName::parse("refs/").is_err());

    assert!(CommitId::parse(&"a".repeat(40)).is_ok() && CommitId::parse(&"0".repeat(64)).is_ok());
    for bad in ["A".repeat(40), "a".repeat(39), "g".repeat(40), "a".repeat(41)] {
        assert!(CommitId::parse(&bad).is_err(), "{bad} passed as a commit");
    }

    assert!(MachineId::parse("devbox").is_ok() && MachineId::parse("mac-mini.local").is_ok());
    for bad in ["", "-mac", "mac-", "two words", "a_b", &"m".repeat(65)] {
        assert!(MachineId::parse(bad).is_err(), "{bad:?} passed as a machine");
    }
}

#[test]
fn a_branch_names_its_full_ref() {
    assert_eq!(Branch::parse("main").unwrap().refname(), RefName::parse("refs/heads/main").unwrap());
}

#[test]
fn a_stored_group_id_reads_back_and_text_outside_its_grammar_is_refused() {
    assert_eq!(GroupId::parse("4242@1767603600").unwrap().to_string(), "4242@1767603600");
    for bad in ["", "4242", "@1767603600", "4242@", "pid@1767603600", "4242@boot", "4242@1@2", "-1@1767603600", "4294967296@1"] {
        assert!(GroupId::parse(bad).is_err(), "{bad:?} passed as a group id");
    }
}
