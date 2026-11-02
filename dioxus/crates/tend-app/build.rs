//! Compiles `tailwind.css` for every build, the plain `cargo build` included, which never runs dx's
//! Tailwind step. The fonts go into the sheet as data, so they load wherever the binary runs: the
//! desktop's asset route only looks inside a bundle. `tailwindcss` comes from `mise.toml`.

use std::path::Path;
use std::process::Command;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

const FONTS: [&str; 2] = ["caveat-latin.woff2", "geist-latin.woff2"];

fn main() -> Result<(), String> {
    for watched in ["tailwind.css", "src", "assets/fonts"] {
        println!("cargo:rerun-if-changed={watched}");
    }
    let out = std::env::var("OUT_DIR").map_err(|error| format!("OUT_DIR: {error}"))?;
    let run = Command::new("tailwindcss")
        .args(["--input", "tailwind.css", "--minify"])
        .output()
        .map_err(|error| format!("tailwindcss: {error}; it is pinned in mise.toml, so build through `mise exec -- cargo …`"))?;
    if !run.status.success() {
        return Err(format!("tailwindcss failed: {}", String::from_utf8_lossy(&run.stderr)));
    }
    let mut sheet = String::from_utf8(run.stdout).map_err(|error| format!("the compiled sheet: {error}"))?;
    for font in FONTS {
        let bytes = std::fs::read(format!("assets/fonts/{font}")).map_err(|error| format!("{font}: {error}"))?;
        sheet = sheet.replace(&format!("/assets/fonts/{font}"), &format!("data:font/woff2;base64,{}", STANDARD.encode(bytes)));
    }
    let compiled = Path::new(&out).join("tailwind.css");
    std::fs::write(&compiled, sheet).map_err(|error| format!("{}: {error}", compiled.display()))
}
