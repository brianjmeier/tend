//! R1's reads of how things stand: Home's health region (`health.view` with `automations.held`)
//! and the appearance Home's settings choose, which the app's root follows.

use serde_json::Value;
use tend_wire::next::{
    AutomationsHeld, HealthFoot, HealthFootShow, HealthKind, HealthShow, ListedSetting, ScarfId, ScarfOf, ScarfWords, ScarvesWords, TendiesLog, TendiesStop,
    TendyId, TendyLogLine, TendyOf,
};

use super::live::{Link, answered};
use crate::catalog::code_tendy::TendyBoard;
use crate::catalog::conversation::composer::Call;
use crate::catalog::health::{GroupKind, GroupRow, HealthReads, HealthView, LinkRow};
use crate::catalog::home_foot::FootReads;

/// The Home setting the appearance is chosen in.
pub const APPEARANCE: &str = "appearance.mode";

impl TendyBoard for Link {
    fn log<'a>(&'a self, tendy: &'a TendyId) -> Call<'a, Vec<TendyLogLine>> {
        Box::pin(async move { self.call::<TendiesLog>(&TendyOf { tendy: tendy.clone() }).await })
    }

    fn scarf<'a>(&'a self, scarf: &'a ScarfId) -> Call<'a, ScarfWords> {
        Box::pin(async move { self.call::<ScarvesWords>(&ScarfOf { scarf: scarf.clone() }).await })
    }

    fn pause<'a>(&'a self, tendy: &'a TendyId) -> Call<'a, ()> {
        Box::pin(async move { self.call::<TendiesStop>(&TendyOf { tendy: tendy.clone() }).await.and_then(answered) })
    }
}

impl FootReads for Link {
    fn foot(&self) -> Call<'_, HealthFoot> {
        Box::pin(self.call::<HealthFootShow>(&tend_wire::r#gen::types::NoInput {}))
    }
}

impl HealthReads for Link {
    fn health(&self) -> Call<'_, HealthView> {
        Box::pin(async move {
            let none = tend_wire::r#gen::types::NoInput {};
            let (health, held) = futures::future::join(self.call::<HealthShow>(&none), self.call::<AutomationsHeld>(&none)).await;
            let health = health?;
            let groups = health.groups.into_iter().map(|group| GroupRow {
                kind: match group.kind {
                    HealthKind::Fault => GroupKind::Fault,
                    HealthKind::Refused => GroupKind::Refused,
                    HealthKind::Stall => GroupKind::Stall,
                    HealthKind::Busy => GroupKind::Busy,
                    HealthKind::Warning => GroupKind::Warning,
                },
                reason: group.reason,
                subject: group.subject,
                count: group.count,
                first: group.first,
                last: group.last,
                words: group.words,
            });
            let links = health.links.into_iter().map(|link| LinkRow { machine: link.machine, state: link.link });
            Ok(HealthView { build: health.build, links: links.collect(), groups: groups.collect(), held: held? })
        })
    }
}

/// The appearance `settings` choose: `light`, `dark` or `system`; dark until one is read.
pub fn appearance(settings: &[ListedSetting]) -> String {
    let chosen = settings.iter().find(|listed| listed.setting.id.as_str() == APPEARANCE).map(|listed| &listed.setting.value);
    chosen.and_then(Value::as_str).unwrap_or("dark").to_owned()
}

/// Every page's first script: paints `data-appearance` before the page shows, dark until the setting
/// is read, and while the mode is `system` follows the system as it changes.
pub const APPEARANCE_SCRIPT: &str = r"
const system = matchMedia('(prefers-color-scheme: dark)');
let mode = 'dark';
const paint = () => {
  document.documentElement.dataset.appearance = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode;
};
system.addEventListener('change', paint);
window.tendAppearance = (chosen) => {
  mode = chosen;
  paint();
};
paint();
";

/// The script that shows the page in `mode`, quoted as a JSON string so no setting runs as code.
pub fn shows(mode: &str) -> String {
    format!("window.tendAppearance({}); return true;", Value::from(mode))
}

/// Follows Home's appearance for the app's life: each change shows at once, read every
/// [`crate::catalog::conversation::READ_EVERY`].
#[cfg(feature = "desktop")]
pub async fn follow_appearance(link: Link, world: tend_world::World) {
    let mut shown = None::<String>;
    loop {
        if let Ok(settings) = link.call::<tend_wire::next::SettingsList>(&tend_wire::r#gen::types::NoInput {}).await {
            let mode = appearance(&settings);
            if shown.as_ref() != Some(&mode) && dioxus::prelude::document::eval(&shows(&mode)).join::<bool>().await.is_ok() {
                shown = Some(mode);
            }
        }
        world.timers.sleep_until(world.clock.now() + crate::catalog::conversation::READ_EVERY).await;
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tend_wire::next::{Control, ListedSetting, Setting};

    use super::{appearance, shows};

    fn mode(value: serde_json::Value) -> ListedSetting {
        let control = Control::Select { options: vec!["light".to_owned(), "dark".to_owned(), "system".to_owned()] };
        ListedSetting {
            setting: Setting { id: super::APPEARANCE.parse().unwrap_or_else(|_| unreachable!()), path: Vec::new(), label: String::new(), value, control },
            chosen: true,
        }
    }

    #[test]
    fn the_page_is_told_the_chosen_appearance_as_a_quoted_string() {
        assert_eq!(appearance(&[mode(json!("light"))]), "light");
        assert_eq!(appearance(&[]), "dark");
        assert!(shows("light").contains("(\"light\")"));
    }
}
