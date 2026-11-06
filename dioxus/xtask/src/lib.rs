//! The checks that keep the workspace's shape, and the release tooling. Each check is a function
//! over what it reads, so its own tests run it on fixture workspaces; `main.rs` reads the real one
//! and git.

pub mod boundaries;
pub mod history;
pub mod leaks;
pub mod publish;
pub mod release;
pub mod traceability;
pub mod workspace;
