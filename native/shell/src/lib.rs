#[cfg(desktop)]
pub mod builds;
#[cfg(desktop)]
pub mod daemon_start;
#[cfg(desktop)]
pub mod door;
#[cfg(desktop)]
pub mod download;
#[cfg(desktop)]
pub mod http_head;
#[cfg(desktop)]
pub mod machine_file;
#[cfg(mobile)]
mod mobile;
#[cfg(target_os = "macos")]
mod notification_center;
#[cfg(desktop)]
pub mod notify;
#[cfg(desktop)]
pub mod outside;
#[cfg(target_os = "macos")]
pub mod overlay;
pub mod page;
pub mod phone;
#[cfg(desktop)]
pub mod place;
#[cfg(desktop)]
pub mod platform;
#[cfg(desktop)]
pub mod update_checks;
#[cfg(desktop)]
pub mod update_choice;
#[cfg(desktop)]
pub mod update_hold;
#[cfg(desktop)]
pub mod update_port;
#[cfg(desktop)]
pub mod update_stager;
#[cfg(desktop)]
mod update_state;
#[cfg(desktop)]
pub mod updater;
#[cfg(desktop)]
pub mod updates;
#[cfg(desktop)]
pub mod window;
