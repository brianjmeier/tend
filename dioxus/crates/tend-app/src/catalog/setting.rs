//! One setting's field: a select, a switch, a text, a secret or a JSON field, by its control. A
//! write shows at once and rolls back to what showed before when the daemon refuses it, with why.
//! A secret is never shown: its field says whether it is given, and empties once sent.

use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::Value;
use tend_wire::next::{Control, Setting as SettingEntry, SettingId};

use super::conversation::composer::Call;

/// A setting as Settings shows it, as `settings.list` answers it: the field, and whether its value
/// is chosen (for a secret, given) or the default it inherits.
pub use tend_wire::next::ListedSetting as SettingView;

/// The daemon's one settings write: `value` at `path` inside setting `id`, null clearing the choice.
pub trait SettingWrites {
    fn write<'a>(&'a self, id: &'a SettingId, path: &'a [String], value: &'a Value) -> Call<'a, ()>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Sent(Value),
    Done,
    Refused(String),
}

/// A field as the person sees it: what it shows, whether that is chosen, and a write in flight
/// with what showed before it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Writing {
    pub shown: Value,
    pub chosen: bool,
    pub refused: Option<String>,
    secret: bool,
    before: Option<(Value, bool)>,
}

impl Writing {
    pub fn of(s: &SettingView) -> Writing {
        Writing { shown: s.setting.value.clone(), chosen: s.chosen, refused: None, secret: s.setting.control == Control::Secret, before: None }
    }

    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Sent(value) => {
                self.before = Some((self.shown.clone(), self.chosen));
                self.chosen = !value.is_null();
                if !self.secret {
                    self.shown = value;
                }
                self.refused = None;
            }
            Change::Done => self.before = None,
            Change::Refused(why) => {
                if let Some((shown, chosen)) = self.before.take() {
                    (self.shown, self.chosen) = (shown, chosen);
                }
                self.refused = Some(why);
            }
        }
    }
}

/// Writes `value` into `setting`, showing it at once and rolling back if the daemon refuses.
pub async fn write(writes: &dyn SettingWrites, setting: &SettingEntry, value: Value, apply: &mut dyn FnMut(Change)) {
    apply(Change::Sent(value.clone()));
    match writes.write(&setting.id, &setting.path, &value).await {
        Ok(()) => apply(Change::Done),
        Err(why) => apply(Change::Refused(why)),
    }
}

/// A JSON field's text as a value, or why it is not JSON. An empty field clears the choice.
pub fn json(text: &str) -> Result<Value, String> {
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(text).map_err(|error| format!("That is not JSON: {error}"))
}

#[component]
pub fn Setting(s: SettingView) -> Element {
    // shortcut: until C8 names `Rc<dyn SettingWrites>` as a root context, a setting without one is
    // drawn disabled.
    let writes = try_use_context::<Rc<dyn SettingWrites>>();
    let mut state = use_signal(|| Writing::of(&s));
    let mut secret = use_signal(String::new);
    let off = writes.is_none();
    let SettingEntry { id, label, control, .. } = s.setting.clone();
    let secret_field = control == Control::Secret;
    let send = use_callback(move |value: Result<Value, String>| match (value, writes.clone()) {
        (Err(why), _) => state.write().refused = Some(why),
        (Ok(value), Some(writes)) => {
            let setting = s.setting.clone();
            spawn(async move { write(writes.as_ref(), &setting, value, &mut |change| state.write().apply(change)).await });
        }
        (Ok(_), None) => {}
    });
    let Writing { shown, chosen, refused, .. } = state.read().clone();
    let text = match &shown {
        Value::Null => String::new(),
        Value::String(words) => words.clone(),
        other => other.to_string(),
    };
    rsx! {
        div { "data-view": "setting", "data-setting": "{id}",
            label {
                span { "{label}" }
                match control {
                    Control::Select { options } => rsx! {
                        select { disabled: off, onchange: move |event| send(Ok(Value::String(event.value()))),
                            for option in options {
                                option { key: "{option}", value: "{option}", selected: shown.as_str() == Some(option.as_str()), "{option}" }
                            }
                        }
                    },
                    Control::Toggle => rsx! {
                        input { r#type: "checkbox", role: "switch", disabled: off, checked: shown == Value::Bool(true),
                            onchange: move |event| send(Ok(Value::Bool(event.checked()))) }
                    },
                    Control::Text => rsx! {
                        input { r#type: "text", disabled: off, value: "{text}", onchange: move |event| send(Ok(Value::String(event.value()))) }
                    },
                    Control::Json => rsx! {
                        textarea { disabled: off, value: "{text}", onchange: move |event| send(json(&event.value())) }
                    },
                    Control::Secret => rsx! {
                        input { r#type: "password", disabled: off, autocomplete: "off", value: "{secret}", oninput: move |event| secret.set(event.value()) }
                        button { r#type: "button", disabled: off,
                            onclick: move |_| send(Ok(Value::String(std::mem::take(&mut *secret.write())))),
                            "Save secret" }
                    },
                }
            }
            if secret_field {
                span { "data-given": "{chosen}", if chosen { "Given" } else { "Needed" } }
            } else if !chosen {
                span { "data-default": "", "default" }
            }
            if let Some(why) = refused {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}

/// A setting a station or agent drew, such as a column's Auto switch. A drawn setting says nothing
/// of its default: it shows as chosen.
#[component]
pub fn ShowSetting(entry: SettingEntry) -> Element {
    rsx! { Setting { s: SettingView { setting: entry, chosen: true } } }
}
