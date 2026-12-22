use std::path::{Component, Path, PathBuf};

use serde::Deserialize;

use crate::door::Door;

pub const PLACE_FILE: &str = "place.json";
pub const DAEMON_UNIT: &str = "dev.tend.daemon.service";

pub fn place_file_for(executable: &Path) -> Result<PathBuf, String> {
    crate::platform::place_file_for(executable)
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Place {
    pub data: String,
    pub socket: String,
    pub credential: String,
    pub worktrees: String,
    pub log: String,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Told {
    Installed { home: PathBuf },
    Under { folder: PathBuf },
}

pub const USAGE: &str = "usage: tend-window [--under <folder>]";

fn inside(path: &str) -> bool {
    !path.is_empty() && Path::new(path).components().all(|part| matches!(part, Component::Normal(_)))
}

pub fn read_place(path: &Path) -> Result<Place, String> {
    let bytes = std::fs::read(path).map_err(|error| format!("Tend has no file saying where its daemon is at {}: {error}. Build the app with bun run build.", path.display()))?;
    let place: Place = serde_json::from_slice(&bytes).map_err(|error| format!("{} does not say where the daemon is: {error}", path.display()))?;
    if let Some((what, value)) = [("data", &place.data), ("socket", &place.socket), ("credential", &place.credential), ("worktrees", &place.worktrees), ("log", &place.log)]
        .into_iter()
        .find(|(_, value)| !inside(value))
    {
        return Err(format!("{} names its {what} as {value:?}, and each must be a relative path with no \"..\"", path.display()));
    }
    Ok(place)
}

pub fn told(args: &[String], home: Option<PathBuf>) -> Result<Told, String> {
    match args {
        [] => home
            .filter(|home| home.is_absolute())
            .map(|home| Told::Installed { home })
            .ok_or_else(|| "Tend finds its daemon under your home folder, and HOME is not an absolute path".to_owned()),
        [flag, folder] if flag == "--under" && Path::new(folder).is_absolute() => Ok(Told::Under { folder: PathBuf::from(folder) }),
        [flag, folder] if flag == "--under" => Err(format!("--under must be an absolute path, not {folder:?}; {USAGE}")),
        _ => Err(USAGE.to_owned()),
    }
}

pub fn data_of(place: &Place, told: &Told) -> PathBuf {
    match told {
        Told::Installed { home } => home.join(&place.data),
        Told::Under { folder } => folder.clone(),
    }
}

pub fn door_of(place: &Place, told: &Told) -> Door {
    let folder = data_of(place, told);
    Door { socket: folder.join(&place.socket), credential: folder.join(&place.credential) }
}
