use std::sync::Mutex;

pub const TITLE_BOUND: usize = 256;
pub const BODY_BOUND: usize = 1024;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Note {
    pub title: String,
    pub body: String,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Permission {
    Granted,
    Denied,
    Ask,
}

pub trait Poster {
    fn permission(&self) -> Result<Permission, String>;
    fn request(&self) -> Result<bool, String>;
    fn post(&self, note: &Note) -> Result<(), String>;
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

#[derive(Default)]
pub struct Notices {
    allowed: Mutex<Option<bool>>,
}

impl Notices {
    fn allowed(&self, poster: &impl Poster) -> Result<bool, String> {
        let mut held = self.allowed.lock().map_err(|_| "the notification permission could not be read".to_owned())?;
        if let Some(allowed) = *held {
            return Ok(allowed);
        }
        let allowed = match poster.permission()? {
            Permission::Granted => true,
            Permission::Denied => false,
            Permission::Ask => poster.request()?,
        };
        *held = Some(allowed);
        Ok(allowed)
    }

    pub fn notify(&self, poster: &impl Poster, title: &str, body: &str) -> Result<(), String> {
        let note = note_of(title, body)?;
        if !self.allowed(poster)? {
            return Ok(());
        }
        poster.post(&note)
    }
}
