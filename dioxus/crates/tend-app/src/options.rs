use std::path::PathBuf;
use std::time::Duration;

use tend_world::{Build, Placement};

pub const UNDER_ENV: &str = "TEND_APP_UNDER";

#[derive(Debug, Clone, PartialEq)]
pub struct Options {
    /// The folder that holds the install the app and its daemon share: its data and its socket.
    /// Without it, a development build runs on its checkout's install.
    pub under: Option<PathBuf>,
    pub self_check: Option<Duration>,
    pub session: Option<String>,
    /// Words the self-check types into the picked session's composer and sends, as the person would.
    pub say: Option<String>,
}

impl Options {
    pub fn parse(args: Vec<String>, env_under: Option<String>) -> Result<Self, String> {
        let mut under = env_under.map(PathBuf::from);
        let mut self_check = None;
        let mut session = None;
        let mut say = None;
        let mut args = args.into_iter();
        while let Some(arg) = args.next() {
            let mut value = || args.next().ok_or(format!("{arg} needs a value"));
            match arg.as_str() {
                "--under" => under = Some(PathBuf::from(value()?)),
                "--session" => session = Some(value()?),
                "--say" => say = Some(value()?),
                "--self-check" => {
                    let seconds = value()?.parse::<u64>().map_err(|_| "--self-check takes whole seconds".to_string())?;
                    self_check = Some(Duration::from_secs(seconds));
                }
                other => return Err(format!("unknown argument {other}")),
            }
        }
        Ok(Self { under, self_check, session, say })
    }

    /// shortcut: a release with no folder is refused until D32 settles what a bundle Finder launches
    /// runs on.
    pub fn placement(&self, build: &Build) -> Result<Placement, String> {
        match (&self.under, build) {
            (Some(under), _) => Ok(Placement::Under(under.clone())),
            (None, Build::Checkout(checkout)) => Ok(Placement::Checkout(checkout.clone())),
            (None, Build::Released) => Err(format!("pass --under <folder> or set {UNDER_ENV}; a release has no default install yet")),
        }
    }
}
