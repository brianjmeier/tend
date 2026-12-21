//! Single-pass deterministic tar.gz creation with streaming SHA-256 hashing and extraction.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Write};
use std::path::Path;

use anyhow::{Context, Result, bail};
use flate2::Compression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use sha2::{Digest, Sha256};

struct HashingWriter<W: Write> {
    inner: W,
    hasher: Sha256,
    bytes: u64,
}

impl<W: Write> HashingWriter<W> {
    fn new(inner: W) -> Self {
        Self {
            inner,
            hasher: Sha256::new(),
            bytes: 0,
        }
    }

    fn finish(mut self) -> io::Result<(W, String, u64)> {
        self.inner.flush()?;
        let digest = hex::encode(self.hasher.finalize());
        Ok((self.inner, digest, self.bytes))
    }
}

impl<W: Write> Write for HashingWriter<W> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let written = self.inner.write(buf)?;
        self.hasher.update(&buf[..written]);
        self.bytes += written as u64;
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

/// Summary returned from single-pass tar.gz creation.
#[derive(Debug, Clone)]
pub struct ArchiveSummary {
    pub sha256: String,
    pub bytes: u64,
}

/// Create a deterministic `.tar.gz` archive containing `entry_name` rooted at `base_dir`
/// (equivalent to `COPYFILE_DISABLE=1 tar -czf <out_path> -C <base_dir> <entry_name>`)
/// while computing its SHA-256 digest in the exact same write pass.
pub fn create_tar_gz_with_sha256(
    base_dir: &Path,
    entry_name: &str,
    out_path: &Path,
    compression: Compression,
) -> Result<ArchiveSummary> {
    let source = base_dir.join(entry_name);
    if fs::symlink_metadata(&source).is_err() {
        bail!("archive source {} does not exist", source.display());
    }
    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("create archive output parent {}", parent.display()))?;
    }

    let tmp_path = out_path.with_extension(format!("tar.gz.tmp.{}", std::process::id()));
    let write_res = (|| -> Result<(String, u64)> {
        let file = File::create(&tmp_path)
            .with_context(|| format!("create {}", tmp_path.display()))?;
        let buffered = BufWriter::with_capacity(256 * 1024, file);
        let hashing = HashingWriter::new(buffered);
        let encoder = GzEncoder::new(hashing, compression);
        let mut builder = tar::Builder::new(encoder);
        builder.follow_symlinks(false);

        append_sorted(&mut builder, &source, Path::new(entry_name))?;

        let encoder = builder.into_inner().context("finish tar stream")?;
        let hashing = encoder.finish().context("finish gzip stream")?;
        let (mut buffered, sha256, bytes) = hashing.finish().context("flush archive writer")?;
        buffered.flush().context("flush archive file")?;
        Ok((sha256, bytes))
    })();

    match write_res {
        Ok((sha256, bytes)) => {
            fs::rename(&tmp_path, out_path).with_context(|| {
                drop(fs::remove_file(&tmp_path));
                format!("rename {} -> {}", tmp_path.display(), out_path.display())
            })?;
            Ok(ArchiveSummary { sha256, bytes })
        }
        Err(err) => {
            drop(fs::remove_file(&tmp_path));
            Err(err)
        }
    }
}

fn append_sorted<W: Write>(
    builder: &mut tar::Builder<W>,
    src: &Path,
    tar_path: &Path,
) -> Result<()> {
    let meta = fs::symlink_metadata(src)
        .with_context(|| format!("stat {}", src.display()))?;
    let ft = meta.file_type();
    if ft.is_symlink() {
        let target = fs::read_link(src)
            .with_context(|| format!("readlink {}", src.display()))?;
        let mut header = tar::Header::new_gnu();
        header.set_entry_type(tar::EntryType::Symlink);
        header.set_size(0);
        header.set_mode(0o777);
        header.set_mtime(meta_mtime(&meta));
        header.set_uid(0);
        header.set_gid(0);
        builder
            .append_link(&mut header, tar_path, target)
            .with_context(|| format!("append symlink {}", tar_path.display()))?;
        return Ok(());
    }
    if ft.is_file() {
        builder
            .append_path_with_name(src, tar_path)
            .with_context(|| format!("append file {}", tar_path.display()))?;
        return Ok(());
    }
    if ft.is_dir() {
        builder
            .append_dir(tar_path, src)
            .with_context(|| format!("append dir {}", tar_path.display()))?;
        let mut entries = fs::read_dir(src)
            .with_context(|| format!("readdir {}", src.display()))?
            .collect::<io::Result<Vec<_>>>()
            .with_context(|| format!("collect readdir {}", src.display()))?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            // Never package AppleDouble metadata files if any exist.
            if name.to_string_lossy().starts_with("._") {
                continue;
            }
            append_sorted(builder, &entry.path(), &tar_path.join(&name))?;
        }
        return Ok(());
    }
    bail!("unsupported entry type in archive at {}", src.display());
}

fn meta_mtime(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs())
}

/// Extract a `.tar.gz` archive safely into `dest_dir`.
pub fn extract_tar_gz(archive_path: &Path, dest_dir: &Path) -> Result<()> {
    fs::create_dir_all(dest_dir)
        .with_context(|| format!("create extract dir {}", dest_dir.display()))?;
    let file = File::open(archive_path)
        .with_context(|| format!("open archive {}", archive_path.display()))?;
    let reader = BufReader::with_capacity(256 * 1024, file);
    let decoder = GzDecoder::new(reader);
    let mut archive = tar::Archive::new(decoder);
    archive.set_preserve_permissions(true);
    archive
        .unpack(dest_dir)
        .with_context(|| format!("extract {} into {}", archive_path.display(), dest_dir.display()))?;
    Ok(())
}

/// Stream SHA-256 hex digest of a file on disk.
#[cfg(test)]
pub fn sha256_file(path: &Path) -> Result<String> {
    use std::io::Read;
    let mut file = File::open(path).with_context(|| format!("open {}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Verify a file against a Tauri/minisign base64-encoded public key and detached signature string.
pub fn verify_minisign_file(file_path: &Path, sig_text: &str, pubkey_b64: &str) -> Result<()> {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;

    let pubkey_box = String::from_utf8(
        STANDARD
            .decode(pubkey_b64.trim())
            .context("decode base64 updater public key")?,
    )
    .context("updater public key is not UTF-8")?;
    let pk = minisign::PublicKey::from_box(
        minisign::PublicKeyBox::from_string(&pubkey_box)
            .map_err(|e| anyhow::anyhow!("parse minisign public key box: {e}"))?,
    )
    .map_err(|e| anyhow::anyhow!("extract minisign public key: {e}"))?;

    let sig_box_text = match STANDARD.decode(sig_text.trim()) {
        Ok(bytes) => String::from_utf8(bytes).unwrap_or_else(|_| sig_text.to_string()),
        Err(_) => sig_text.to_string(),
    };
    let sig_box = minisign::SignatureBox::from_string(&sig_box_text)
        .map_err(|e| anyhow::anyhow!("parse minisign signature box: {e}"))?;
    let reader = BufReader::new(
        File::open(file_path).with_context(|| format!("open {} for verify", file_path.display()))?,
    );
    minisign::verify(&pk, &sig_box, reader, true, false, false)
        .map_err(|e| anyhow::anyhow!("minisign verification failed for {}: {e}", file_path.display()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;

    #[test]
    fn single_pass_tar_gz_matches_independent_sha256_and_roundtrips() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let bundle = tmp.path().join("Tend.app");
        fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap_or_else(|e| panic!("{e}"));
        let bin = bundle.join("Contents/MacOS/tend-daemon");
        fs::write(&bin, b"binary-bytes-here").unwrap_or_else(|e| panic!("{e}"));
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o755))
            .unwrap_or_else(|e| panic!("{e}"));
        std::os::unix::fs::symlink("MacOS/tend-daemon", bundle.join("Contents/link"))
            .unwrap_or_else(|e| panic!("{e}"));

        let out = tmp.path().join("update.tar.gz");
        let summary =
            create_tar_gz_with_sha256(tmp.path(), "Tend.app", &out, Compression::fast())
                .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(summary.sha256, sha256_file(&out).unwrap_or_else(|e| panic!("{e}")));
        assert!(summary.bytes > 0);

        let extracted = tmp.path().join("out");
        extract_tar_gz(&out, &extracted).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            fs::read(extracted.join("Tend.app/Contents/MacOS/tend-daemon"))
                .unwrap_or_else(|e| panic!("{e}")),
            b"binary-bytes-here"
        );
        assert_eq!(
            fs::read_link(extracted.join("Tend.app/Contents/link"))
                .unwrap_or_else(|e| panic!("{e}")),
            PathBuf::from("MacOS/tend-daemon")
        );
    }

    #[test]
    fn minisign_verification_accepts_valid_and_rejects_tampered() {
        use base64::Engine;
        use base64::engine::general_purpose::STANDARD;

        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let payload = tmp.path().join("payload.tar.gz");
        fs::write(&payload, b"hello tend release").unwrap_or_else(|e| panic!("{e}"));

        let kp = minisign::KeyPair::generate_unencrypted_keypair()
            .unwrap_or_else(|e| panic!("{e}"));
        let sig = minisign::sign(
            Some(&kp.pk),
            &kp.sk,
            File::open(&payload).unwrap_or_else(|e| panic!("{e}")),
            Some("test"),
            None,
        )
        .unwrap_or_else(|e| panic!("{e}"));
        let pk_b64 = STANDARD.encode(kp.pk.to_box().unwrap_or_else(|e| panic!("{e}")).to_string());
        let sig_b64 = STANDARD.encode(sig.into_string());

        verify_minisign_file(&payload, &sig_b64, &pk_b64).unwrap_or_else(|e| panic!("{e}"));

        fs::write(&payload, b"tampered").unwrap_or_else(|e| panic!("{e}"));
        assert!(verify_minisign_file(&payload, &sig_b64, &pk_b64).is_err());
    }
}
