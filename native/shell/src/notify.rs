pub const TITLE_BOUND: usize = 256;
pub const BODY_BOUND: usize = 1024;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Note {
    pub title: String,
    pub body: String,
}

fn printable(text: &str) -> String {
    text.chars().filter(|character| !character.is_control()).collect()
}

pub fn note_of(title: &str, body: &str) -> Result<Note, String> {
    let title = printable(title);
    let body = printable(body);
    if title.trim().is_empty() {
        return Err("a notification needs a title".to_owned());
    }
    if title.chars().count() > TITLE_BOUND {
        return Err(format!("a notification's title is at most {TITLE_BOUND} characters"));
    }
    if body.chars().count() > BODY_BOUND {
        return Err(format!("a notification's body is at most {BODY_BOUND} characters"));
    }
    Ok(Note { title, body })
}
