//! New agent: the press opens a draft at once, the composer across the garden's Goal with the scarf,
//! the machine when one is linked and the model in its foot. Its words are kept as the person types
//! (`DraftOf::NewAgent`), so a draft left rests and opens again with them; Discard draft empties it.
//! Started, the agent's board opens in this pane.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{BoardPath, Data, ScarfInfo, Subject};
use tend_wire::next::{GardenId, ScarfId};

use super::composer::{Change, ComposerPorts, Composing, DraftOf, OfferedModel, Starting, Starts, edit, keep_drafts, restore, start};
use crate::catalog::garden_card::Glyph;
use crate::catalog::press::TRASH;
use crate::kit::tip::{Shows, Tip};

const PLUS: &str = "M5 12h14M12 5v14";
const PLAY: &str = "M7 4l13 8-13 8z";

/// The press, and once pressed, or with words kept from before, the draft. Drawn only where the root
/// gives `Rc<dyn Starts>`.
#[component]
pub fn NewAgent(garden: GardenId) -> Element {
    let (Some(starts), Some(ports)) = (try_use_context::<Rc<dyn Starts>>(), try_use_context::<ComposerPorts>()) else { return rsx! {} };
    let data = use_context::<Signal<Data>>();
    let path = use_context::<Signal<BoardPath>>();
    let mut open = use_signal(|| false);
    let mut state = use_signal(Composing::default);
    let mut picked = use_signal(|| None::<ScarfId>);
    let mut on = use_signal(|| None::<String>);
    let mut model = use_signal(|| None::<OfferedModel>);
    let mut starting = use_signal(|| false);
    // Left or discarded, the draft hands focus back to the press that opened it.
    let mut refocus = use_signal(|| false);
    let changer = move || {
        move |change: Change| {
            state.with_mut(|composing| {
                composing.apply(change);
                composing.text.clone()
            })
        }
    };
    let drafts = ports.drafts.clone();
    let saver = use_coroutine({
        let ports = ports.clone();
        move |drafts: UnboundedReceiver<String>| {
            let ports = ports.clone();
            async move { keep_drafts(&ports.drafts, &DraftOf::NewAgent, drafts, &mut changer()).await }
        }
    });
    let keep = move |words: String| saver.send(words);
    use_future(move || {
        let ports = ports.clone();
        async move {
            restore(&ports.drafts, &DraftOf::NewAgent, &mut changer()).await;
            if !state.peek().text.is_empty() {
                open.set(true);
            }
        }
    });
    let offered = use_resource({
        let starts = starts.clone();
        move || {
            let starts = starts.clone();
            async move { starts.models().await.unwrap_or_default() }
        }
    });
    let linked = use_resource({
        let starts = starts.clone();
        move || {
            let starts = starts.clone();
            async move { starts.machines().await.unwrap_or_default() }
        }
    });
    let wearable: Vec<ScarfInfo> = data.read().wearable_in(&garden).cloned().collect();
    let scarf = picked.read().clone().or_else(|| wearable.first().map(|scarf| scarf.id.clone()));
    let shown_scarf = scarf.clone();
    let on_start = move |()| {
        let (starts, garden, words, scarf, machine, chosen) =
            (starts.clone(), garden.clone(), state.peek().text.clone(), scarf.clone(), on.peek().clone(), model.peek().clone());
        let Some(scarf) = scarf.filter(|_| !*starting.peek() && !words.trim().is_empty()) else { return };
        starting.set(true);
        let drafts = drafts.clone();
        let mut done = starting;
        spawn(async move {
            let open_board = move |session| path.clone().write().open(Subject::Agent(session));
            // Opening the agent's board leaves this one, so the cleared draft cannot wait on this draft's saver.
            let settled = move |words: String| {
                let drafts = drafts.clone();
                dioxus::dioxus_core::spawn_forever(async move {
                    if let Err(error) = drafts.keep(&DraftOf::NewAgent, &words).await {
                        tracing::warn!(%error, "a new agent's draft was not cleared");
                    }
                });
            };
            let who = Starting { scarf: &scarf, garden: &garden, on: machine.as_deref(), model: chosen.as_ref() };
            start(starts.as_ref(), who, words, &mut changer(), &settled, &open_board).await;
            done.set(false);
        });
    };
    let composing = state.read().clone();
    let rest = use_callback(move |()| {
        open.set(false);
        refocus.set(true);
    });
    rsx! {
        if open() {
            Draft {
                wearable,
                linked: linked.read().clone().unwrap_or_default(),
                offered: offered.read().clone().unwrap_or_default(),
                scarf: shown_scarf,
                machine: on(),
                model: model(),
                starting: starting(),
                words: composing.text,
                refused: composing.refused,
                on_words: move |words: String| edit(words, &mut changer(), &keep),
                on_scarf: move |id: String| picked.set(ScarfId::parse(id).ok()),
                on_machine: move |machine: String| on.set(Some(machine).filter(|machine| !machine.is_empty())),
                on_model: move |choice: String| model.set(OfferedModel::parse(&choice)),
                on_start,
                on_rest: rest,
                on_discard: move |()| {
                    edit(String::new(), &mut changer(), &keep);
                    rest(());
                },
            }
        } else {
            button { r#type: "button", "data-btn": "sm", "data-new-agent": "", onmounted: move |event: MountedEvent| async move {
                    if *refocus.peek() {
                        refocus.set(false);
                        let _ = event.data().set_focus(true).await;
                    }
                }, onclick: move |_| open.set(true),
                Glyph { d: PLUS }
                "New agent"
            }
        }
    }
}

/// The draft as the person sees it: the composer, the scarves an agent can wear here, the machines
/// it may start on when any is linked, and the models on offer beside its ladder's.
#[component]
pub fn Draft(
    wearable: Vec<ScarfInfo>,
    linked: Vec<String>,
    offered: Vec<OfferedModel>,
    scarf: Option<ScarfId>,
    machine: Option<String>,
    model: Option<OfferedModel>,
    starting: bool,
    words: String,
    refused: Option<String>,
    on_words: EventHandler<String>,
    on_scarf: EventHandler<String>,
    on_machine: EventHandler<String>,
    on_model: EventHandler<String>,
    on_start: EventHandler<()>,
    on_rest: EventHandler<()>,
    on_discard: EventHandler<()>,
) -> Element {
    let empty = words.trim().is_empty();
    rsx! {
        div { "data-new-agent-draft": "",
            div { "data-composer": "",
                textarea {
                    aria_label: "First message",
                    placeholder: "What should the new agent do?",
                    onmounted: move |event: MountedEvent| async move {
                        let _ = event.data().set_focus(true).await;
                    },
                    value: words,
                    oninput: move |event: FormEvent| on_words.call(event.value()),
                    onkeydown: move |event: KeyboardEvent| match event.key() {
                        Key::Enter if !event.modifiers().shift() => {
                            event.prevent_default();
                            on_start.call(());
                        }
                        Key::Escape => {
                            event.stop_propagation();
                            on_rest.call(());
                        }
                        _ => {}
                    },
                }
                div { "data-composer-foot": "",
                    select { aria_label: "Scarf", onchange: move |event: FormEvent| on_scarf.call(event.value()),
                        for info in wearable {
                            option { key: "{info.id}", value: "{info.id}", selected: scarf.as_ref() == Some(&info.id), "{info.name}" }
                        }
                    }
                    if !linked.is_empty() {
                        select { aria_label: "Machine", onchange: move |event: FormEvent| on_machine.call(event.value()),
                            option { value: "", "This machine" }
                            for linked in linked {
                                option { key: "{linked}", value: "{linked}", selected: machine.as_deref() == Some(linked.as_str()), "{linked}" }
                            }
                        }
                    }
                    if !offered.is_empty() {
                        select { aria_label: "Model", onchange: move |event: FormEvent| on_model.call(event.value()),
                            option { value: "", "Its ladder's model" }
                            for (program, choices) in by_program(&offered) {
                                optgroup { key: "{program}", label: "{program}",
                                    for choice in choices {
                                        option {
                                            key: "{choice.program}: {choice.model}",
                                            value: "{choice.program}: {choice.model}",
                                            selected: model.as_ref() == Some(choice),
                                            "{choice.model}"
                                        }
                                    }
                                }
                            }
                        }
                    }
                    span { "data-grow": "" }
                    button { r#type: "button", "data-btn": "sm-quiet", onclick: move |_| on_discard.call(()),
                        Glyph { d: TRASH }
                        "Discard draft"
                    }
                    Tip { words: "Start", keys: Some("↵"), shows: Shows::Always,
                        press: move |tipped: Vec<Attribute>| rsx! {
                            button {
                                r#type: "button",
                                "data-btn": "sm",
                                disabled: starting || empty,
                                aria_busy: starting,
                                onclick: move |_| on_start.call(()),
                                ..tipped,
                                Glyph { d: PLAY }
                                "Start"
                            }
                        },
                    }
                }
                if let Some(why) = refused {
                    p { role: "alert", {why} }
                }
            }
        }
    }
}

/// The models on offer under each program, programs in the order they first come.
fn by_program(offered: &[OfferedModel]) -> Vec<(&str, Vec<&OfferedModel>)> {
    let mut groups: Vec<(&str, Vec<&OfferedModel>)> = Vec::new();
    for choice in offered {
        match groups.iter_mut().find(|(program, _)| *program == choice.program) {
            Some((_, choices)) => choices.push(choice),
            None => groups.push((choice.program.as_str(), vec![choice])),
        }
    }
    groups
}
