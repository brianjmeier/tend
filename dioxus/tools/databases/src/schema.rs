//! A checkout's schema, as the pool keeps it: its config and migrations are read once, when they are
//! leased, into a snapshot under the pool's folder named by their digest. A database is built from
//! that snapshot, checked against the digest, and its config is Pantry's own template, taking only
//! the Postgres version from the checkout's.

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tend_sdk::world::Bytes;
use tend_sdk::{Cx, Refusal, RefusalKind};

use crate::broken;
use crate::record::Database;

fn snapshot_of(root: &Path, schema: &str) -> PathBuf {
    root.join("schemas").join(schema)
}

fn digest(config: &[u8], migrations: &[(String, Bytes)]) -> String {
    let mut digest = Sha256::new();
    digest.update(config);
    for (name, bytes) in migrations {
        digest.update(name.as_bytes());
        digest.update(bytes);
    }
    digest.finalize().iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// The Postgres major version the checkout's `[db]` asks for, when it names one.
fn major_version(config: &[u8]) -> Result<Option<u32>, String> {
    let mut section = "";
    for line in String::from_utf8_lossy(config).lines() {
        let line = line.split('#').next().unwrap_or_default().trim();
        if let Some(name) = line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
            section = if name.trim() == "db" { "db" } else { "" };
            continue;
        }
        match line.split_once('=').map(|(key, value)| (key.trim(), value.trim())) {
            Some(("major_version", value)) if section == "db" => {
                return value.parse().map(Some).map_err(|_| format!("supabase/config.toml's [db] major_version is {value}, not a plain number"));
            }
            _ => {}
        }
    }
    Ok(None)
}

/// Reads the checkout's schema once and keeps it under the pool's folder: its digest and its
/// migrations, by file name. Two migrations of one version are refused.
///
/// # Errors
///
/// `Invalid` naming what is broken in the checkout; `Unreachable` when the snapshot cannot be kept.
pub(crate) async fn snapshot(cx: &Cx, root: &Path, worktree: &Path) -> Result<(String, Vec<String>), Refusal> {
    let files = &cx.world().files;
    let source = worktree.join("supabase");
    let config =
        files.read(&source.join("config.toml")).await.map_err(|error| broken(format!("{} has no supabase/config.toml ({error})", worktree.display())))?;
    major_version(&config).map_err(broken)?;
    let mut migrations: Vec<(String, Bytes)> = Vec::new();
    for path in files.list(&source.join("migrations")).await.unwrap_or_default() {
        let Some(name) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else { continue };
        let version = name.split('_').next().unwrap_or_default();
        if let Some((twin, _)) = migrations.iter().find(|(other, _)| other.split('_').next() == Some(version)) {
            return Err(broken(format!("the migrations {twin} and {name} share the version {version}; renumber one")));
        }
        let bytes = files.read(&path).await.map_err(|error| broken(format!("{} cannot be read: {error}", path.display())))?;
        migrations.push((name, bytes));
    }
    let schema = digest(&config, &migrations);
    let kept = snapshot_of(root, &schema);
    let failed =
        |error: std::io::Error| Refusal { kind: RefusalKind::Unreachable, why: format!("Pantry cannot keep the schema in {}: {error}", kept.display()) };
    files.write_atomic(&kept.join("config.toml"), config).await.map_err(failed)?;
    for (name, bytes) in &migrations {
        files.write_atomic(&kept.join("migrations").join(name), bytes.clone()).await.map_err(failed)?;
    }
    Ok((schema, migrations.into_iter().map(|(name, _)| name).collect()))
}

/// The instance config: Pantry's template on the database's own project and port block.
fn template(db: &Database, version: Option<u32>) -> String {
    let base = db.base();
    let version = version.map_or_else(String::new, |v| format!("major_version = {v}\n"));
    format!(
        "project_id = \"pantry-{}\"\n\n[api]\nport = {}\n\n[db]\nport = {}\nshadow_port = {}\n{version}\n[db.pooler]\nport = {}\n\n[studio]\nport = {}\n\n[inbucket]\nport = {}\nsmtp_port = {}\npop3_port = {}\n\n[analytics]\nport = {}\n",
        db.id,
        base + 21,
        base + 22,
        base + 20,
        base + 29,
        base + 23,
        base + 24,
        base + 25,
        base + 26,
        base + 27,
    )
}

/// Writes the database's `supabase` folder into `dir` from the snapshot of its schema, once the
/// snapshot still matches its digest.
pub(crate) async fn build(cx: &Cx, root: &Path, db: &Database, dir: &Path) -> Result<(), String> {
    let files = &cx.world().files;
    let kept = snapshot_of(root, &db.schema);
    let read = |path: PathBuf| async move { files.read(&path).await.map_err(|error| format!("Pantry could not read {}: {error}", path.display())) };
    let config = read(kept.join("config.toml")).await?;
    let mut migrations = Vec::new();
    for name in &db.migrations {
        migrations.push((name.clone(), read(kept.join("migrations").join(name)).await?));
    }
    if digest(&config, &migrations) != db.schema {
        return Err(format!("the schema snapshot {} does not match its digest", kept.display()));
    }
    let written = |error: std::io::Error| format!("Pantry could not write {}: {error}", dir.display());
    files.write_atomic(&dir.join("config.toml"), template(db, major_version(&config)?).into()).await.map_err(written)?;
    for (name, bytes) in migrations {
        files.write_atomic(&dir.join("migrations").join(name), bytes).await.map_err(written)?;
    }
    Ok(())
}
