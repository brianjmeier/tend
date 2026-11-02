//! The build's commit set, which D7 reads: every commit the checkout's HEAD holds, newest first,
//! one per line, in `$OUT_DIR/commits`. Run again whenever HEAD moves.

use std::error::Error;
use std::path::Path;
use std::process::Command;

fn git(args: &[&str]) -> Result<String, Box<dyn Error>> {
    let out = Command::new("git").args(args).output().map_err(|error| format!("git {}: {error}", args.join(" ")))?;
    if !out.status.success() {
        return Err(format!("git {}: {}", args.join(" "), String::from_utf8_lossy(&out.stderr)).into());
    }
    Ok(String::from_utf8(out.stdout)?)
}

fn main() -> Result<(), Box<dyn Error>> {
    let dir = git(&["rev-parse", "--absolute-git-dir"])?;
    let dir = Path::new(dir.trim());
    println!("cargo:rerun-if-changed={}", dir.join("HEAD").display());
    println!("cargo:rerun-if-changed={}", dir.join("logs").join("HEAD").display());
    let out = std::env::var("OUT_DIR")?;
    std::fs::write(Path::new(&out).join("commits"), git(&["rev-list", "HEAD"])?)?;
    Ok(())
}
