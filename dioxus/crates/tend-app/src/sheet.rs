//! The compiled Tailwind sheet (`build.rs` makes it from `tailwind.css`, the fonts inside it), which
//! every root puts on its page.

pub const SHEET: &str = include_str!(concat!(env!("OUT_DIR"), "/tailwind.css"));
