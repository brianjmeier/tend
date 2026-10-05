use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const TREE_SHA: &str = "31ab093b56785d44543dcc691e9522c4d24683d7b1f6e3e72e245f37bf7f52ca";
const ARCHIVE_SHA: &str = "186f9871daa55fd9c016578b810d149de58367113db7fb72b462d2323ce19514";
const PATCH_SHA: &str = "65d30424381d8c4e8d8f71bb8cbdc778bb559295521ce3787364948f2e4169e6";
const RECEIPT_SHA: &str = "6f049056478c1834a47722d15cfd4d8ef672201b0917cf7246b084e5b99867e0";

#[allow(clippy::expect_used, reason = "source provenance is a fail-closed build gate")]
pub fn verify() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let source = root.join(".cache/native-sources/wry-0.55.1");
    let receipt = root.join(".cache/native-sources/wry-0.55.1.receipt.json");
    let patch = root.join("tooling/build/patches/wry-0.55.1-android-main-frame.patch");
    let archive = root.join("tooling/build/patches/upstream/wry-0.55.1.crate");
    for path in [&source, &receipt, &patch, &archive] {
        println!("cargo:rerun-if-changed={}", path.display());
    }
    let digest = |path: &Path| format!("{:x}", Sha256::digest(std::fs::read(path).expect("read pinned Wry input")));
    assert_eq!(digest(&archive), ARCHIVE_SHA, "the original Wry archive changed");
    assert_eq!(digest(&patch), PATCH_SHA, "the reviewed Wry patch changed");
    let receipt_bytes = std::fs::read(&receipt).expect("run bun tooling/build/prepare-wry-android.ts before Cargo");
    assert_eq!(format!("{:x}", Sha256::digest(&receipt_bytes)), RECEIPT_SHA, "the exact Wry source receipt changed");
    let record: serde_json::Value = serde_json::from_slice(&receipt_bytes).expect("valid pinned Wry source receipt");
    assert_eq!(record["version"], 1);
    assert_eq!(record["name"], "wry");
    assert_eq!(record["packageVersion"], "0.55.1");
    assert_eq!(record["archiveSha256"], ARCHIVE_SHA);
    assert_eq!(record["patchSha256"], PATCH_SHA);
    assert_eq!(record["treeSha256"], TREE_SHA);

    fn collect(root: &Path, at: &Path, files: &mut Vec<(String, Vec<u8>)>) {
        let metadata = std::fs::symlink_metadata(at).expect("read Wry source directory");
        assert!(metadata.is_dir() && !metadata.file_type().is_symlink(), "Wry source cannot be a symlink");
        for entry in std::fs::read_dir(at).expect("read Wry source") {
            let entry = entry.expect("read Wry source entry");
            let kind = entry.file_type().expect("read Wry source entry type");
            let path = entry.path();
            assert!(!kind.is_symlink(), "Wry source cannot contain symlinks");
            if kind.is_dir() { collect(root, &path, files); }
            else if kind.is_file() {
                let name = path.strip_prefix(root).expect("Wry path under owned source").to_str().expect("UTF-8 Wry source path").replace('\\', "/");
                files.push((name, std::fs::read(path).expect("read Wry source bytes")));
            } else { panic!("Wry source contains an unknown entry"); }
        }
    }
    let mut files = Vec::new();
    collect(&source, &source, &mut files);
    assert_eq!(files.len(), 81, "Wry source membership changed");
    assert_eq!(record["sourceFiles"], 81);
    files.sort_by(|left, right| left.0.cmp(&right.0));
    let mut hash = Sha256::new();
    for (name, bytes) in files {
        hash.update(format!("{name}\0{}\0", bytes.len()).as_bytes());
        hash.update(bytes);
    }
    assert_eq!(format!("{:x}", hash.finalize()), TREE_SHA, "Wry source changed; review it instead of silently repairing it");
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("Cargo supplies OUT_DIR"));
    std::fs::write(out.join("wry-source-receipt.json"), &receipt_bytes).expect("record compiled Wry source receipt");
    println!("cargo:rustc-env=TEND_WRY_SOURCE_TREE_SHA256={TREE_SHA}");
}
