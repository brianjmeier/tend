#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_view::fixture::templates;
use tend_view::{Subject, Templates};

// traces: C8 keep "`home` for Home, `garden` for a garden, `agent` for an agent, `code-tendy` for a code Tendy, `settings` for Settings"
#[test]
fn each_subject_opens_the_shipped_template_of_its_kind() {
    let shipped = Templates::new(templates()).unwrap();
    let subjects = [
        Subject::Home,
        Subject::Garden("payments".parse().unwrap()),
        Subject::Agent("s-bold-finch".parse().unwrap()),
        Subject::CodeTendy("larder".parse().unwrap()),
        Subject::Settings,
    ];

    let ids: Vec<&str> = subjects.iter().map(|subject| shipped.for_subject(subject).id.as_str()).collect();

    assert_eq!(ids, ["home", "garden", "agent", "code-tendy", "settings"]);
}

#[test]
fn home_is_looked_up_like_any_other_template() {
    let mut edited = templates();
    edited[0].regions.truncate(1);

    let shipped = Templates::new(edited).unwrap();

    assert_eq!(shipped.for_subject(&Subject::Home).regions.len(), 1);
}

#[test]
fn a_set_missing_a_template_a_board_needs_is_refused_naming_it() {
    let without_garden: Vec<_> = templates().into_iter().filter(|template| template.id.as_str() != "garden").collect();

    let refused = Templates::new(without_garden).err().map(|missing| missing.to_string());

    assert_eq!(refused.as_deref(), Some("no `garden` template"));
}
