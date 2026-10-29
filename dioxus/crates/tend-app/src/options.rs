use std::path::PathBuf;
use std::time::Duration;

pub const SOCKET_ENV: &str = "TEND_APP_SOCKET";

#[derive(Debug, Clone, PartialEq)]
pub struct Options {
    pub socket: PathBuf,
    pub self_check: Option<Duration>,
    pub session: Option<String>,
    /// Words the self-check types into the picked session's composer and sends, as the person would.
    pub say: Option<String>,
}

impl Options {
    pub fn parse(args: Vec<String>, env_socket: Option<String>) -> Result<Self, String> {
        let mut socket = env_socket.map(PathBuf::from);
        let mut self_check = None;
        let mut session = None;
        let mut say = None;
        let mut args = args.into_iter();
        while let Some(arg) = args.next() {
            let mut value = || args.next().ok_or(format!("{arg} needs a value"));
            match arg.as_str() {
                "--socket" => socket = Some(PathBuf::from(value()?)),
                "--session" => session = Some(value()?),
                "--say" => say = Some(value()?),
                "--self-check" => {
                    let seconds = value()?.parse::<u64>().map_err(|_| "--self-check takes whole seconds".to_string())?;
                    self_check = Some(Duration::from_secs(seconds));
                }
                other => return Err(format!("unknown argument {other}")),
            }
        }
        let socket = socket.ok_or(format!("pass --socket <path> or set {SOCKET_ENV}; there is no default daemon"))?;
        Ok(Self { socket, self_check, session, say })
    }
}
