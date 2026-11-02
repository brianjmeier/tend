//! The standing reads Home and Settings make: each is on the wire under its own name.

use tend_wire::Procedure;
use tend_wire::next::{AutomationsHeld, HealthShow, ModelsShow};

#[test]
fn the_models_health_and_held_reads_are_on_the_wire() {
    assert_eq!([ModelsShow::NAME, HealthShow::NAME, AutomationsHeld::NAME], ["models.view", "health.view", "automations.held"]);
}
