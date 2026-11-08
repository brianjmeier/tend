//! The one menu button, on the `dropdown_menu` primitive: a ⋯ press that names what it is more
//! for, and a `menu` of `menuitem`s, or `menuitemradio`s where a section is one choice. Arrows walk
//! it and Enter picks; Esc, a pick, Tab or a click outside closes it. Esc and a pick give the focus
//! back to the ⋯, and the board under it never hears that Esc.

use std::rc::Rc;

use dioxus::core::{AttributeValue, ListenerCallback};
use dioxus::html::PlatformEventData;
use dioxus::prelude::*;
use dioxus_primitives::dioxus_attributes::attributes;
use dioxus_primitives::dropdown_menu::{DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger};
use dioxus_primitives::merge_attributes;

use super::glyph::Glyph;
use super::modal::use_opener;
use super::tip::{Shows, Tip};

const MORE: &str = "M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z";
const CHECK: &str = "M20 6 9 17l-5-5";

/// One row of a menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub words: String,
    pub glyph: Option<&'static str>,
    /// Whether it is the one chosen, in a section that is one choice.
    pub chosen: bool,
    /// It ends or deletes something, so it reads red.
    pub ends: bool,
    /// What it does, where its words alone don't say.
    pub tip: Option<&'static str>,
}

impl Item {
    pub fn new(words: impl Into<String>, glyph: Option<&'static str>) -> Item {
        Item { words: words.into(), glyph, chosen: false, ends: false, tip: None }
    }
}

/// Rows that belong together. A rule stands between sections, and a named one says its name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Section {
    pub name: Option<&'static str>,
    /// Its rows are choices, one of them chosen, not verbs.
    pub one_choice: bool,
    pub items: Vec<Item>,
}

impl Section {
    pub fn verbs(items: Vec<Item>) -> Section {
        Section { name: None, one_choice: false, items }
    }
}

/// `menu`'s attributes with `also` run when the element mounts, as well as the primitive's own: an
/// element calls only one listener per event. It goes once the primitive gives the focus back to its
/// trigger itself (05, Primitive gaps).
fn also_mounted(menu: Vec<Attribute>, mut also: impl FnMut(Rc<MountedData>) + 'static) -> Vec<Attribute> {
    let theirs = menu.iter().find_map(|attribute| match &attribute.value {
        AttributeValue::Listener(listener) if attribute.name == "onmounted" => Some(listener.clone()),
        _ => None,
    });
    let both = ListenerCallback::new(move |event: Event<PlatformEventData>| {
        also(event.map(|data| -> MountedData { data.into() }).data());
        if let Some(theirs) = &theirs {
            theirs.call(event.into_any());
        }
    });
    let mut menu: Vec<Attribute> = menu.into_iter().filter(|attribute| attribute.name != "onmounted").collect();
    menu.push(Attribute::new("onmounted", AttributeValue::Listener(both.erase()), None, false));
    menu
}

/// A menu row's words on one line, cut with an ellipsis; a row with a `tip` of its own shows it, and
/// one without shows its words whole once they are cut.
#[component]
pub fn MenuWords(words: String, tip: Option<&'static str>) -> Element {
    let (tipped_words, shows) = tip.map_or_else(|| (words.clone(), Shows::WhenCut), |tip| (tip.to_owned(), Shows::Always));
    rsx! {
        Tip { words: tipped_words, keys: None, shows,
            press: move |tipped: Vec<Attribute>| rsx! { span { "data-menu-words": "", ..tipped, "{words}" } },
        }
    }
}

/// The ⋯ named `label`, and `sections` behind it; a pick calls `on_pick` with the row's place among
/// all the rows, first to last. `disabled` draws it pressless; `busy` keeps it open to the keys but
/// takes no pick while the last one waits.
#[component]
pub fn Menu(label: String, sections: Vec<Section>, disabled: bool, busy: bool, on_pick: Callback<usize>) -> Element {
    let mut open = use_signal(|| false);
    let more = use_opener();
    // Heard before the primitive's own keys, while it still reads open: Esc closes it here, so what is
    // under it never hears that Esc, and ArrowDown on the closed ⋯ opens it.
    let held = move |event: KeyboardEvent| match event.key() {
        Key::Escape if open() => {
            event.stop_propagation();
            open.set(false);
            spawn(more.focus());
        }
        Key::ArrowDown if !open() && !disabled => {
            event.stop_propagation();
            event.prevent_default();
            open.set(true);
        }
        _ => {}
    };
    // Heard after the primitive's own keys: the arrows that walk an open menu walk nothing under it.
    let walked = move |event: KeyboardEvent| {
        if open() && matches!(event.key(), Key::ArrowUp | Key::ArrowDown | Key::Home | Key::End) {
            event.stop_propagation();
        }
    };
    let sections: Vec<(usize, Section)> = sections
        .into_iter()
        .scan(0, |at, section| {
            let first = *at;
            *at += section.items.len();
            Some((first, section))
        })
        .collect();
    rsx! {
        div { "data-menu-keys": "", onkeydown: walked,
            DropdownMenu { disabled, "data-menu": "", open: Some(open()), on_open_change: move |now| open.set(now),
                DropdownMenuTrigger {
                    r#as: move |menu: Vec<Attribute>| {
                        let menu = also_mounted(menu, move |press| more.holds(press));
                        let label = label.clone();
                        rsx! {
                            span { "data-menu-press": "", onkeydown: held,
                                Tip { words: label.clone(), keys: None, shows: Shows::Always,
                                    press: move |tipped: Vec<Attribute>| rsx! {
                                        button { "data-more": "", aria_label: "{label}", aria_busy: busy,
                                            ..merge_attributes(vec![menu.clone(), tipped, attributes!(button { aria_haspopup: "menu" })]),
                                            Glyph { d: MORE }
                                        }
                                    },
                                }
                            }
                        }
                    },
                    {}
                }
                DropdownMenuContent { "data-menu-rows": "", role: "menu",
                    div { "data-menu-keys": "", onkeydown: held,
                        for (s, (first, Section { name, one_choice, items })) in sections.into_iter().enumerate() {
                            Fragment { key: "{first}",
                                if s > 0 {
                                    hr {}
                                }
                                div { role: "group", aria_label: name,
                                    if let Some(name) = name {
                                        span { "data-menu-group": "", aria_hidden: "true", "{name}" }
                                    }
                                    for (at, Item { words, glyph, chosen, ends, tip }) in items.into_iter().enumerate().map(|(n, item)| (first + n, item)) {
                                        DropdownMenuItem::<usize> {
                                            key: "{at}",
                                            index: at,
                                            value: at,
                                            disabled: busy,
                                            role: if one_choice { "menuitemradio" } else { "menuitem" },
                                            "aria-checked": one_choice.then_some(chosen),
                                            "data-menu-row": if ends { "bad" } else { "" },
                                            on_select: move |at: usize| {
                                                spawn(more.focus());
                                                on_pick(at);
                                            },
                                            if let Some(glyph) = glyph {
                                                Glyph { d: glyph }
                                            }
                                            MenuWords { words, tip }
                                            if chosen {
                                                span { "data-tick": "", Glyph { d: CHECK } }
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
