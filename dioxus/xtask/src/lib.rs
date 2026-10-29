//! The checks that keep the workspace's shape. Each check is a function over what it reads, so its
//! own tests run it on fixture workspaces; `main.rs` reads the real one and git.

pub mod boundaries;
pub mod history;
pub mod leaks;
pub mod traceability;
pub mod workspace;
