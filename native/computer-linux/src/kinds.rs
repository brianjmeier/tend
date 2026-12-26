//! What the kinds of things are called that apps tell a screen reader of.

/// By the number of each kind, as the driver calls them in a look. Later kinds than these have no name here.
#[rustfmt::skip]
const NAMES: &[&str] = &[
    "invalid", "accelerator label", "alert", "animation", "arrow", "calendar", "canvas", "check box", "check menu item", "color chooser", "column header",
    "combo box", "date editor", "desktop icon", "desktop frame", "dial", "dialog", "directory pane", "drawing area", "file chooser", "filler",
    "focus traversable", "font chooser", "frame", "glass pane", "html container", "icon", "image", "internal frame", "label", "layered pane", "list",
    "list item", "menu", "menu bar", "menu item", "option pane", "page tab", "page tab list", "panel", "password text", "popup menu", "progress bar",
    "button", "radio button", "radio menu item", "root pane", "row header", "scroll bar", "scroll pane", "separator", "slider", "spin button",
    "split pane", "status bar", "table", "table cell", "table column header", "table row header", "tearoff menu item", "terminal", "text",
    "toggle button", "tool bar", "tool tip", "tree", "tree table", "unknown", "viewport", "window", "extended", "header", "footer", "paragraph", "ruler",
    "application", "autocomplete", "editbar", "embedded", "entry", "chart", "caption", "document frame", "heading", "page", "section", "redundant object",
    "form", "link", "input method window", "table row", "tree item", "document spreadsheet", "document presentation", "document text", "document web",
    "document email", "comment", "list box", "grouping", "image map", "notification", "info bar", "level bar", "title bar", "block quote", "audio",
    "video", "definition", "article", "landmark", "log", "marquee", "math", "rating", "timer", "static", "math fraction", "math root", "subscript",
    "superscript", "description list", "description term", "description value", "footnote", "content deletion", "content insertion", "mark", "suggestion",
    "push button menu",
];

/// The name an app gave for a kind, or the one of its number when it gave none. WebKit leaves the name empty.
pub fn called(told: Option<String>, number: impl FnOnce() -> Option<u32>) -> Option<String> {
    let of_number = || NAMES.get(usize::try_from(number()?).ok()?).map(|name| (*name).to_owned());
    told.filter(|name| !name.is_empty()).or_else(of_number)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_kind_without_a_name_goes_by_its_number() {
        let said = |told: Option<&str>, number: Option<u32>| called(told.map(str::to_owned), || number);
        assert_eq!(said(Some("push button"), Some(43)).as_deref(), Some("push button"), "an app's own word comes first");
        for (number, name) in [(7, "check box"), (40, "password text"), (43, "button"), (61, "text"), (79, "entry"), (88, "link"), (95, "document web"), (129, "push button menu")] {
            assert_eq!(said(Some(""), Some(number)).as_deref(), Some(name));
            assert_eq!(said(None, Some(number)).as_deref(), Some(name));
        }
        assert_eq!(said(Some(""), Some(4000)), None);
        assert_eq!(said(None, None), None);
    }
}
