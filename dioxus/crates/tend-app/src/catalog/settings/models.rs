//! Settings › Models: Home's ladders, each listing the scarves it serves; then each scarf's fence
//! (F9) as two tables, a row per scarf with a choice per program, and a row per model on offer with
//! a switch per scarf for its provider. Both edit `fence.<scarf>` through the one settings write,
//! and any crossing of a ladder over a fence shows in the one sentence D6 words it in, its remedy
//! among the words. A scarf never names a ladder; only a ladder names the scarves it serves.

use std::rc::Rc;

use dioxus::prelude::*;
use dioxus_primitives::switch::{Switch, SwitchThumb};
use serde_json::{Map, Value, json};
use tend_view::{Data, Dot, Pose, Resolved, ScarfId};

use crate::catalog::setting::{SettingWrites, Writing, write};
use crate::face::{Edition, Face};

/// Each ladder with its rungs in words and the scarves it serves, each scarf's fence with any
/// crossing of it, and the models on offer, as `models.view` answers.
pub use tend_wire::next::{FenceView, LadderView, ModelsView};

/// The choices a fence offers one program, as its select's values and words. A choice of several
/// kinds the fence already holds is offered too, so no choice is lost by showing it.
pub const CHOICES: [(&str, &str); 5] =
    [("any", "Any sign-in"), ("home", "Account homes only"), ("tag", "Key tags only"), ("own", "Its own sign-in only"), ("off", "Not allowed")];

fn name_of(scarf: &ScarfId, data: &Data) -> String {
    data.scarves.iter().find(|info| info.id == *scarf).map_or_else(|| scarf.to_string(), |info| info.name.clone())
}

/// A ladder's served scarves in words.
pub fn serves(ladder: &LadderView, data: &Data) -> String {
    match ladder.serves.as_slice() {
        [] => "Serves no scarf".to_owned(),
        scarves => format!("Serves {}", scarves.iter().map(|scarf| name_of(scarf, data)).collect::<Vec<_>>().join(", ")),
    }
}

fn strings(value: Option<&Value>) -> Vec<String> {
    value.and_then(Value::as_array).map(|items| items.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default()
}

/// The program a model on offer runs under and its id, from `program: provider/model`.
pub fn offered(model: &str) -> Option<(&str, &str)> {
    model.split_once(": ")
}

/// The provider a model belongs to: what its id names before the first `/`.
pub fn provider(model: &str) -> &str {
    model.split_once('/').map_or(model, |(provider, _)| provider)
}

/// Every program a choice can be made for: those on offer, those a rung runs, and those a fence
/// names, each once.
pub fn programs(view: &ModelsView) -> Vec<String> {
    let mut programs: Vec<String> = Vec::new();
    let mut add = |program: &str| {
        if !program.is_empty() && !programs.iter().any(|known| known == program) {
            programs.push(program.to_owned());
        }
    };
    view.ladders.iter().flat_map(|ladder| ladder.rungs.iter()).for_each(|rung| add(rung.split(" · ").next().unwrap_or_default()));
    view.offered.iter().filter_map(|model| offered(model)).for_each(|(program, _)| add(program));
    for fence in &view.fences {
        strings(fence.fence.setting.value.get("programs")).iter().for_each(|program| add(program));
        fence.fence.setting.value.get("kinds").and_then(Value::as_object).into_iter().flat_map(Map::keys).for_each(|program| add(program));
    }
    programs
}

/// The programs `fence` lists, when it lists any.
fn listed(fence: &Value) -> Option<Vec<String>> {
    fence.get("programs").filter(|programs| !programs.is_null()).map(|programs| strings(Some(programs)))
}

/// The choice `fence` makes for `program`: `off` when its programs leave it out, else its kinds
/// joined by `+`, or `any` when it names none.
pub fn choice_of(fence: &Value, program: &str) -> String {
    if listed(fence).is_some_and(|listed| !listed.iter().any(|known| known == program)) {
        return "off".to_owned();
    }
    match strings(fence.get("kinds").and_then(|kinds| kinds.get(program))).as_slice() {
        [] => "any".to_owned(),
        kinds => kinds.join("+"),
    }
}

/// `fence` with `choice` made for `program`, `known` being every program a choice is offered for.
pub fn with_choice(fence: &Value, program: &str, choice: &str, known: &[String]) -> Value {
    let programs = match (choice, listed(fence)) {
        ("off", listed) => Some(listed.unwrap_or_else(|| known.to_vec()).into_iter().filter(|known| known != program).collect()),
        (_, Some(mut listed)) => {
            if !listed.iter().any(|known| known == program) {
                listed.push(program.to_owned());
            }
            Some(listed)
        }
        (_, None) => None,
    };
    let mut fence = fence.as_object().cloned().unwrap_or_default();
    match programs {
        Some(programs) => fence.insert("programs".to_owned(), json!(programs)),
        None => fence.remove("programs"),
    };
    let mut kinds = fence.remove("kinds").and_then(|kinds| kinds.as_object().cloned()).unwrap_or_default();
    match choice {
        "any" | "off" => kinds.remove(program),
        several => kinds.insert(program.to_owned(), json!(several.split('+').collect::<Vec<_>>())),
    };
    if !kinds.is_empty() {
        fence.insert("kinds".to_owned(), Value::Object(kinds));
    }
    Value::Object(fence)
}

/// Whether `fence` lets its scarf reach `provider`.
pub fn reaches(fence: &Value, provider: &str) -> bool {
    !strings(fence.get("denyProviders")).iter().any(|denied| denied == provider)
}

/// `fence` letting its scarf reach `provider`, or not.
pub fn with_reach(fence: &Value, provider: &str, reach: bool) -> Value {
    let mut fence = fence.as_object().cloned().unwrap_or_default();
    let mut denied: Vec<String> = strings(fence.get("denyProviders")).into_iter().filter(|denied| denied != provider).collect();
    if !reach {
        denied.push(provider.to_owned());
    }
    match denied.is_empty() {
        true => fence.remove("denyProviders"),
        false => fence.insert("denyProviders".to_owned(), json!(denied)),
    };
    Value::Object(fence)
}

fn choice_words(choice: &str) -> String {
    CHOICES.iter().find(|(value, _)| *value == choice).map_or_else(|| format!("{} only", choice.replace('+', " and ")), |(_, words)| (*words).to_owned())
}

fn face(scarf: &ScarfId, data: &Data) -> Element {
    let info = data.scarves.iter().find(|info| info.id == *scarf);
    let edition = info.map_or(Edition::Grey, Edition::of);
    let name = name_of(scarf, data);
    let resolved = Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    rsx! { Face { key: "{scarf}", callsign: name.clone(), scarf: name, edition, resolved } }
}

#[component]
pub fn Models(view: ModelsView) -> Element {
    let data = use_context::<Signal<Data>>();
    let writes = try_use_context::<Rc<dyn SettingWrites>>();
    let mut fences = use_signal(|| view.fences.iter().map(|fence| (fence.scarf.clone(), Writing::of(&fence.fence))).collect::<Vec<_>>());
    let known = programs(&view);
    let off = writes.is_none();
    let settings: Vec<(ScarfId, tend_wire::next::Setting)> = view.fences.iter().map(|fence| (fence.scarf.clone(), fence.fence.setting.clone())).collect();
    let set = use_callback(move |(scarf, value): (ScarfId, Value)| {
        let (Some(writes), Some(fence)) = (writes.clone(), settings.iter().find(|(held, _)| *held == scarf).map(|(_, setting)| setting.clone())) else {
            return;
        };
        spawn(async move {
            write(writes.as_ref(), &fence, value, &mut |change| {
                if let Some((_, held)) = fences.write().iter_mut().find(|(held, _)| *held == scarf) {
                    held.apply(change);
                }
            })
            .await;
        });
    });
    let held = fences.read().clone();
    let shown = |scarf: &ScarfId| held.iter().find(|(held, _)| held == scarf).map_or(Value::Null, |(_, writing)| writing.shown.clone());
    let data = data.read();
    let agents: Vec<ScarfId> =
        view.fences.iter().map(|fence| fence.scarf.clone()).filter(|scarf| data.scarves.iter().any(|info| info.id == *scarf && !info.code_only)).collect();
    let models: Vec<(String, String)> =
        view.offered.iter().filter_map(|model| offered(model)).map(|(program, model)| (program.to_owned(), model.to_owned())).collect();
    rsx! {
        div { "data-models": "",
            ul { "data-ladders": "",
                for ladder in view.ladders.iter() {
                    li { key: "{ladder.name}", "data-ladder": "{ladder.name}",
                        h3 { "{ladder.name}" }
                        for scarf in ladder.serves.iter() {
                            {face(scarf, &data)}
                        }
                        p { "{serves(ladder, &data)}" }
                        ol {
                            for (at, rung) in ladder.rungs.iter().enumerate() {
                                li { key: "{at}", "{rung}" }
                            }
                        }
                    }
                }
            }
            h3 { "data-table-head": "", "What each scarf may run on" }
            table { "data-settings-table": "fences",
                thead {
                    tr {
                        th { "Scarf" }
                        for program in known.iter() {
                            th { key: "{program}", "{program}" }
                        }
                    }
                }
                tbody {
                    for FenceView { scarf, .. } in view.fences.iter().cloned() {
                        tr { key: "{scarf}", "data-fence": "{scarf}",
                            td { "data-cell-name": "",
                                {face(&scarf, &data)}
                                "{name_of(&scarf, &data)}"
                            }
                            for program in known.iter().cloned() {
                                {
                                    let fence = shown(&scarf);
                                    let chosen = choice_of(&fence, &program);
                                    let mut options: Vec<String> = CHOICES.iter().map(|(value, _)| (*value).to_owned()).collect();
                                    if !options.contains(&chosen) {
                                        options.insert(options.len() - 1, chosen.clone());
                                    }
                                    let (known, scarf, label) = (known.clone(), scarf.clone(), format!("{} on {program}", name_of(&scarf, &data)));
                                    rsx! {
                                        td { key: "{program}",
                                            select { aria_label: "{label}", disabled: off,
                                                onchange: move |event: FormEvent| set((scarf.clone(), with_choice(&fence, &program, &event.value(), &known))),
                                                for option in options {
                                                    option { key: "{option}", value: "{option}", selected: option == chosen, {choice_words(&option)} }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            for FenceView { scarf, crossings, .. } in view.fences.iter() {
                for words in crossings.iter() {
                    p { key: "{scarf}-{words}", role: "alert", "data-crossing": "", "{words}" }
                }
            }
            for (scarf, writing) in held.iter() {
                if let Some(why) = writing.refused.clone() {
                    p { key: "{scarf}", role: "alert", "data-refused": "", "{name_of(scarf, &data)}: {why}" }
                }
            }
            if !models.is_empty() {
                h3 { "data-table-head": "", "Models on offer" }
                table { "data-settings-table": "offered",
                    thead {
                        tr {
                            th { "Model" }
                            th { "Program" }
                            for scarf in agents.iter() {
                                th { key: "{scarf}", "{name_of(scarf, &data)}" }
                            }
                        }
                    }
                    tbody {
                        for (program, model) in models {
                            tr { key: "{program}: {model}", "data-offered": "{program}: {model}",
                                td { "data-mono": "", "{model}" }
                                td { "{program}" }
                                for scarf in agents.iter().cloned() {
                                    {
                                        let fence = shown(&scarf);
                                        let provider = provider(&model).to_owned();
                                        let on = reaches(&fence, &provider);
                                        let label = format!("{} may reach {provider}", name_of(&scarf, &data));
                                        rsx! {
                                            td { key: "{scarf}",
                                                Switch {
                                                    "data-switch": "",
                                                    aria_label: "{label}",
                                                    checked: on,
                                                    disabled: off,
                                                    on_checked_change: move |reach| set((scarf.clone(), with_reach(&fence, &provider, reach))),
                                                    SwitchThumb {}
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
