//! One native shell, with platform composition and shared connection ownership.
pub mod connection;
mod request_limits;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop;
#[cfg(any(target_os = "android", target_os = "ios", test))]
mod mobile;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use desktop::run;
#[cfg(any(target_os = "android", target_os = "ios"))]
pub use mobile::run;
