//! A rendered page as the browser would hold it, walked from a `VirtualDom` with the app's root
//! context: the fixture `Data`, a board path and a wall clock.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use dioxus::dioxus_core::{AttributeValue, DynamicNode, ScopeId, TemplateAttribute, TemplateNode, VNode, VirtualDom};
use dioxus::prelude::*;
use tend_view::{BoardPath, Data};
use tend_world::FakeWorld;

/// An element as the page would hold it: its tag, its attributes, its own text and its children.
pub struct El {
    pub tag: &'static str,
    pub attrs: Vec<(String, String)>,
    pub text: String,
    pub children: Vec<El>,
}

impl El {
    pub fn attr(&self, name: &str) -> Option<&str> {
        self.attrs.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }

    pub fn all(&self) -> Vec<&El> {
        std::iter::once(self).chain(self.children.iter().flat_map(El::all)).collect()
    }

    pub fn with(&self, name: &str) -> Vec<&El> {
        self.all().into_iter().filter(|el| el.attr(name).is_some()).collect()
    }

    pub fn tagged(&self, tag: &str) -> Vec<&El> {
        self.all().into_iter().filter(|el| el.tag == tag).collect()
    }

    /// The kit's tip on `press`, somewhere on this page: the scope holding it, its words in
    /// `data-tip` and its keys in `data-tip-keys`.
    pub fn tip_of(&self, press: &El) -> Option<&El> {
        self.with("data-tip-scope").into_iter().find(|scope| scope.children.iter().any(|child| std::ptr::eq(child, press)))
    }

    pub fn words(&self) -> String {
        let text: Vec<&str> = self.all().into_iter().flat_map(|el| el.text.split_whitespace()).collect();
        text.join(" ")
    }
}

/// The body of the first rule for `selector` in the sheet `within`.
pub fn rule<'a>(selector: &str, within: &'a str) -> &'a str {
    let start = within.find(&format!("{selector} {{")).unwrap_or_else(|| panic!("no rule for {selector}"));
    let body = &within[start..];
    &body[..body.find('}').unwrap()]
}

pub fn render<P: Clone + 'static>(component: fn(P) -> Element, props: P, path: BoardPath) -> El {
    render_with(component, props, Data::fixture(), path)
}

pub fn render_with<P: Clone + 'static>(component: fn(P) -> Element, props: P, data: Data, path: BoardPath) -> El {
    render_in(component, props, data, path, |_| {})
}

/// `render_with`, the root also given whatever contexts `provide` adds or replaces. The wall clock
/// is a `FakeWorld`'s unless `provide` gives another.
pub fn render_in<P: Clone + 'static>(component: fn(P) -> Element, props: P, data: Data, path: BoardPath, provide: impl FnOnce(&VirtualDom)) -> El {
    page_of(&mounted_in(component, props, data, path, provide))
}

/// `render_in` once the page stops changing: a primitive (a dialog, a combobox) draws its content
/// over the renders after its effects run.
pub fn render_settled_in<P: Clone + 'static>(component: fn(P) -> Element, props: P, data: Data, path: BoardPath, provide: impl FnOnce(&VirtualDom)) -> El {
    let mut dom = mounted_in(component, props, data, path, provide);
    settle(&mut dom);
    page_of(&dom)
}

fn settle(dom: &mut VirtualDom) {
    for _ in 0..64 {
        if dom.render_immediate_to_vec().edits.is_empty() {
            return;
        }
    }
    panic!("the page was still changing after 64 renders: an effect writes what it reads");
}

fn mounted_in<P: Clone + 'static>(component: fn(P) -> Element, props: P, data: Data, path: BoardPath, provide: impl FnOnce(&VirtualDom)) -> VirtualDom {
    let mut dom = VirtualDom::new_with_props(component, props);
    let world = FakeWorld::new().world;
    dom.provide_root_context(world.clock);
    dom.provide_root_context(world.timers);
    dom.provide_root_context(jiff::tz::TimeZone::UTC);
    provide(&dom);
    let data = dom.in_scope(ScopeId::ROOT, || Signal::new(data));
    let path = dom.in_scope(ScopeId::ROOT, || Signal::new(path));
    dom.provide_root_context(data);
    dom.provide_root_context(path);
    dom.rebuild_in_place();
    dom
}

/// `component` as a browser launches it: under no context but the ones it provides itself.
pub fn render_bare(component: fn() -> Element) -> El {
    let mut dom = VirtualDom::new(component);
    dom.rebuild_in_place();
    page_of(&dom)
}

/// `component` once the page stops changing: what its first render threw draws on the next.
pub fn render_settled(component: fn() -> Element) -> El {
    let mut dom = VirtualDom::new(component);
    dom.rebuild_in_place();
    settle(&mut dom);
    page_of(&dom)
}

fn page_of(dom: &VirtualDom) -> El {
    let mut page = El { tag: "page", attrs: Vec::new(), text: String::new(), children: Vec::new() };
    walk(dom, dom.base_scope().root_node(), &mut page);
    page
}

fn walk(dom: &VirtualDom, vnode: &VNode, parent: &mut El) {
    vnode.template.roots.iter().for_each(|root| node(dom, vnode, root, parent));
}

fn node(dom: &VirtualDom, vnode: &VNode, at: &TemplateNode, parent: &mut El) {
    match at {
        TemplateNode::Element { tag, attrs, children, .. } => {
            let mut el = El { tag, attrs: attrs.iter().flat_map(|attr| attributes(vnode, attr)).collect(), text: String::new(), children: Vec::new() };
            children.iter().for_each(|child| node(dom, vnode, child, &mut el));
            parent.children.push(el);
        }
        TemplateNode::Text { text } => parent.text.push_str(text),
        TemplateNode::Dynamic { id } => match &vnode.dynamic_nodes[*id] {
            DynamicNode::Component(component) => walk(dom, component.mounted_scope(*id, vnode, dom).unwrap().root_node(), parent),
            DynamicNode::Fragment(nodes) => nodes.iter().for_each(|nested| walk(dom, nested, parent)),
            DynamicNode::Text(text) => parent.text.push_str(&text.value),
            DynamicNode::Placeholder(_) => {}
        },
    }
}

fn attributes(vnode: &VNode, attr: &TemplateAttribute) -> Vec<(String, String)> {
    match attr {
        TemplateAttribute::Static { name, value, .. } => vec![(name.to_string(), value.to_string())],
        TemplateAttribute::Dynamic { id } => vnode.dynamic_attrs[*id]
            .iter()
            .filter_map(|attr| match &attr.value {
                AttributeValue::Text(text) => Some((attr.name.to_owned(), text.clone())),
                AttributeValue::Bool(on) => Some((attr.name.to_owned(), on.to_string())),
                AttributeValue::Int(n) => Some((attr.name.to_owned(), n.to_string())),
                AttributeValue::Float(n) => Some((attr.name.to_owned(), n.to_string())),
                AttributeValue::Listener(_) => Some((format!("on{}", attr.name.trim_start_matches("on")), String::new())),
                _ => None,
            })
            .collect(),
    }
}
