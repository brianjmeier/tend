//! The integrator's file: R2's compose behind `Harness`, and the modules R2 wires so far. A
//! scenario is armed once every module it needs is listed here.

use crate::{Harness, ModuleId};

pub const WIRED: &[ModuleId] = &[];

/// `None` until `tend-daemon` exports `compose`.
pub fn harness() -> Option<Box<dyn Harness>> {
    None
}
