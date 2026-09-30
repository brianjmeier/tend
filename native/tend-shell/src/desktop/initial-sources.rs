use crate::desktop::atomic_file::replace_private_file;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs, io,
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_BUNDLE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_RECEIPT_BYTES: u64 = 64 * 1024;

#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) enum InitialSourcesOutcome {
    Pending,
    Complete,
    Attempted,
    SkippedExisting,
    Failed(String),
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InitialSourcesMetadata {
    pub(crate) available: Vec<AvailableInitialSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) preparation: Option<InitialSourcePreparation>,
    pub(crate) outcome: InitialSourcesMetadataOutcome,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AvailableInitialSource {
    pub(crate) name: String,
    pub(crate) directory: String,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InitialSourcePreparation {
    pub(crate) script: String,
    pub(crate) source_directory: String,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InitialSourcesMetadataOutcome {
    pub(crate) status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) detail: Option<&'static str>,
}

#[derive(Clone, Debug)]
pub(crate) struct InitialSources {
    bundle_directory: PathBuf,
    receipt_path: PathBuf,
    data_directory: PathBuf,
    outcome: Arc<Mutex<InitialSourcesOutcome>>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Bundle {
    version: u8,
    files: Vec<BundleFile>,
    initial_copies: Vec<InitialCopy>,
    configuration: Configuration,
    preparation: Preparation,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Preparation {
    script: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct BundleFile {
    path: String,
    utf8: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct InitialCopy {
    source_prefix: String,
    destination: Destination,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Destination {
    root: DestinationRoot,
    path: String,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum DestinationRoot {
    Stations,
    Examples,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Configuration {
    path: String,
    slots: Vec<ConfigurationSlot>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfigurationSlot {
    placeholder: String,
    value: ConfigurationValue,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum ConfigurationValue {
    ExamplesRoot,
    DraftsRoot,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum ReceiptStatus {
    Attempted,
    Complete,
    SkippedExisting,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Receipt {
    version: u8,
    status: ReceiptStatus,
    /// Receipts written before the station rename name it `contextsRoot`.
    #[serde(alias = "contextsRoot")]
    stations_root: String,
    bundle_digest: String,
    destinations: Vec<String>,
}

impl InitialSources {
    pub(crate) fn new(
        bundle_directory: PathBuf,
        receipt_path: PathBuf,
        data_directory: PathBuf,
    ) -> Self {
        Self {
            bundle_directory,
            receipt_path,
            data_directory,
            outcome: Arc::new(Mutex::new(InitialSourcesOutcome::Pending)),
        }
    }

    pub(crate) fn outcome(&self) -> InitialSourcesOutcome {
        self.outcome.lock().map_or_else(
            |_| InitialSourcesOutcome::Failed("initial source outcome lock is unavailable".into()),
            |outcome| outcome.clone(),
        )
    }

    pub(crate) fn metadata(&self) -> Option<InitialSourcesMetadata> {
        let current = self.outcome();
        let preparation = (|| {
            assert_safe_existing_ancestors(&self.bundle_directory).ok()?;
            require_absolute_clean(&self.bundle_directory, "source bundle directory").ok()?;
            let manifest_path = self.bundle_directory.join("manifest.json");
            let bytes = read_regular_limited(&manifest_path, MAX_BUNDLE_BYTES, "source manifest").ok()?;
            let bundle: Bundle = serde_json::from_slice(&bytes).ok()?;
            validate_bundle(&bundle).ok()?;
            let script = self.bundle_directory.join(clean_relative(&bundle.preparation.script, "preparation script").ok()?);
            assert_safe_existing_ancestors(&script).ok()?;
            let expected = bundle
                .files
                .iter()
                .find(|file| file.path == bundle.preparation.script)?;
            if read_regular_limited(&script, MAX_BUNDLE_BYTES, "preparation script").ok()?
                != expected.utf8.as_bytes()
            {
                return None;
            }
            Some(InitialSourcePreparation {
                script: script.to_string_lossy().into_owned(),
                source_directory: self.bundle_directory.to_string_lossy().into_owned(),
            })
        })();
        if preparation.is_none() && current == InitialSourcesOutcome::Pending {
            return None;
        }
        let outcome = match current {
            InitialSourcesOutcome::Complete => InitialSourcesMetadataOutcome {
                status: "complete",
                detail: None,
            },
            InitialSourcesOutcome::SkippedExisting => InitialSourcesMetadataOutcome {
                status: "skipped-existing",
                detail: None,
            },
            InitialSourcesOutcome::Attempted => InitialSourcesMetadataOutcome {
                status: "incomplete",
                detail: Some("Initial source delivery was interrupted."),
            },
            InitialSourcesOutcome::Failed(_) => InitialSourcesMetadataOutcome {
                status: "incomplete",
                detail: Some("Initial source delivery failed."),
            },
            InitialSourcesOutcome::Pending => InitialSourcesMetadataOutcome {
                status: "incomplete",
                detail: Some("Initial source delivery has not run."),
            },
        };
        Some(InitialSourcesMetadata {
            available: Vec::new(),
            preparation,
            outcome,
        })
    }

    pub(crate) fn initialize(&self, settings_path: &Path, stations_root: &Path) {
        let outcome = match self.initialize_inner(settings_path, stations_root) {
            Ok(outcome) => outcome,
            Err(error) => InitialSourcesOutcome::Failed(error.to_string()),
        };
        if let InitialSourcesOutcome::Failed(message) = &outcome {
            eprintln!("Tend initial source delivery is incomplete: {message}");
        }
        if let Ok(mut stored) = self.outcome.lock() {
            *stored = outcome;
        }
    }

    fn initialize_inner(
        &self,
        settings_path: &Path,
        stations_root: &Path,
    ) -> io::Result<InitialSourcesOutcome> {
        if let Some(receipt) = read_receipt(&self.receipt_path)? {
            return Ok(match receipt.status {
                ReceiptStatus::Complete => InitialSourcesOutcome::Complete,
                ReceiptStatus::Attempted => InitialSourcesOutcome::Attempted,
                ReceiptStatus::SkippedExisting => InitialSourcesOutcome::SkippedExisting,
            });
        }

        assert_safe_existing_ancestors(&self.bundle_directory)?;
        let manifest_path = self.bundle_directory.join("manifest.json");
        let bundle_bytes =
            read_regular_limited(&manifest_path, MAX_BUNDLE_BYTES, "source manifest")?;
        let bundle: Bundle = serde_json::from_slice(&bundle_bytes)
            .map_err(|error| invalid_data(format!("source bundle is invalid: {error}")))?;
        validate_bundle(&bundle)?;
        let digest = bundle_digest(&self.bundle_directory, &bundle_bytes, &bundle)?;
        let roots = Roots::new(stations_root)?;
        let destinations = destination_labels(&bundle, &roots)?;

        if installation_exists(
            settings_path,
            &self.data_directory,
            &self.receipt_path,
            &roots,
        )? {
            write_receipt(
                &self.receipt_path,
                &Receipt::new(
                    ReceiptStatus::SkippedExisting,
                    stations_root,
                    digest,
                    destinations,
                ),
            )?;
            return Ok(InitialSourcesOutcome::SkippedExisting);
        }

        write_receipt(
            &self.receipt_path,
            &Receipt::new(
                ReceiptStatus::Attempted,
                stations_root,
                digest.clone(),
                destinations.clone(),
            ),
        )?;
        deliver(&self.bundle_directory, &bundle, &roots, settings_path)?;
        write_receipt(
            &self.receipt_path,
            &Receipt::new(ReceiptStatus::Complete, stations_root, digest, destinations),
        )?;
        Ok(InitialSourcesOutcome::Complete)
    }
}

impl Receipt {
    fn new(
        status: ReceiptStatus,
        stations_root: &Path,
        bundle_digest: String,
        destinations: Vec<String>,
    ) -> Self {
        Self {
            version: 1,
            status,
            stations_root: stations_root.to_string_lossy().into_owned(),
            bundle_digest,
            destinations,
        }
    }
}

struct Roots {
    stations: PathBuf,
    examples: PathBuf,
    drafts: PathBuf,
    configuration: PathBuf,
}

impl Roots {
    fn new(stations: &Path) -> io::Result<Self> {
        require_absolute_clean(stations, "stations root")?;
        let configuration = stations
            .parent()
            .ok_or_else(|| invalid_data("stations root has no configuration parent"))?
            .to_path_buf();
        Ok(Self {
            stations: stations.to_path_buf(),
            examples: configuration.join("examples"),
            drafts: configuration.join("drafts"),
            configuration,
        })
    }

    fn destination(&self, destination: &Destination) -> io::Result<PathBuf> {
        let relative = clean_relative(&destination.path, "destination")?;
        Ok(match destination.root {
            DestinationRoot::Stations => self.stations.join(relative),
            DestinationRoot::Examples => self.examples.join(relative),
        })
    }
}

fn validate_bundle(bundle: &Bundle) -> io::Result<()> {
    if bundle.version != 1 || bundle.files.is_empty() || bundle.initial_copies.is_empty() {
        return Err(invalid_data(
            "source bundle version or inventory is invalid",
        ));
    }
    clean_relative(&bundle.configuration.path, "configuration path")?;
    let mut paths = BTreeSet::new();
    for file in &bundle.files {
        clean_relative(&file.path, "source path")?;
        if !paths.insert(&file.path) {
            return Err(invalid_data("source bundle contains duplicate paths"));
        }
    }
    if !paths.contains(&bundle.configuration.path) {
        return Err(invalid_data(
            "configuration source is absent from the bundle",
        ));
    }
    clean_relative(&bundle.preparation.script, "preparation script")?;
    if !paths.contains(&bundle.preparation.script) {
        return Err(invalid_data(
            "preparation script is absent from the bundle",
        ));
    }
    let mut destinations = BTreeSet::new();
    for copy in &bundle.initial_copies {
        clean_relative(&copy.source_prefix, "source prefix")?;
        clean_relative(&copy.destination.path, "destination")?;
        let prefix = format!("{}/", copy.source_prefix);
        if !bundle
            .files
            .iter()
            .any(|file| file.path.starts_with(&prefix))
        {
            return Err(invalid_data("initial copy has no source files"));
        }
        let destination = format!("{:?}/{}", copy.destination.root, copy.destination.path);
        if !destinations.insert(destination) {
            return Err(invalid_data(
                "initial copies contain duplicate destinations",
            ));
        }
    }
    let mut placeholders = BTreeSet::new();
    for slot in &bundle.configuration.slots {
        if slot.placeholder.is_empty() || !placeholders.insert(&slot.placeholder) {
            return Err(invalid_data("configuration placeholders are invalid"));
        }
    }
    Ok(())
}

fn installation_exists(
    settings_path: &Path,
    data_directory: &Path,
    receipt_path: &Path,
    roots: &Roots,
) -> io::Result<bool> {
    if path_exists(settings_path)? || tree_has_entries(&roots.stations)? {
        return Ok(true);
    }
    if tree_has_entries(&roots.examples)? || tree_has_entries(&roots.drafts)? {
        return Ok(true);
    }
    if let Some(entries) = read_directory_if_present(data_directory)? {
        for entry in entries {
            let entry = entry?;
            if entry.path() != receipt_path {
                return Ok(true);
            }
        }
    }
    if let Some(entries) = read_directory_if_present(&roots.configuration)? {
        for entry in entries {
            let path = entry?.path();
            if path != settings_path
                && path != roots.stations
                && path != roots.examples
                && path != roots.drafts
            {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

fn deliver(
    bundle_directory: &Path,
    bundle: &Bundle,
    roots: &Roots,
    settings_path: &Path,
) -> io::Result<()> {
    assert_safe_existing_ancestors(&roots.configuration)?;
    let destinations: Vec<PathBuf> = bundle
        .initial_copies
        .iter()
        .map(|copy| roots.destination(&copy.destination))
        .collect::<io::Result<_>>()?;
    for destination in &destinations {
        if fs::symlink_metadata(destination).is_ok() {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                format!(
                    "initial source destination already exists: {}",
                    destination.display()
                ),
            ));
        }
        assert_safe_existing_ancestors(destination)?;
    }

    fs::create_dir_all(&roots.configuration)?;
    assert_safe_existing_ancestors(settings_path)?;
    let stage = unique_stage(&roots.configuration)?;
    let result = (|| {
        for (copy, destination) in bundle.initial_copies.iter().zip(&destinations) {
            let staged = stage
                .join(match copy.destination.root {
                    DestinationRoot::Stations => "stations",
                    DestinationRoot::Examples => "examples",
                })
                .join(clean_relative(&copy.destination.path, "destination")?);
            stage_copy(bundle_directory, bundle, copy, &staged, roots)?;
            let parent = destination
                .parent()
                .ok_or_else(|| invalid_data("destination has no parent"))?;
            fs::create_dir_all(parent)?;
            assert_safe_existing_ancestors(parent)?;
        }
        for (copy, destination) in bundle.initial_copies.iter().zip(&destinations) {
            let staged = stage
                .join(match copy.destination.root {
                    DestinationRoot::Stations => "stations",
                    DestinationRoot::Examples => "examples",
                })
                .join(clean_relative(&copy.destination.path, "destination")?);
            publish_no_replace(&staged, destination)?;
            sync_directory(
                destination
                    .parent()
                    .ok_or_else(|| invalid_data("destination has no parent"))?,
            )?;
        }
        Ok(())
    })();
    #[allow(
        clippy::let_underscore_must_use,
        reason = "staging cleanup is best effort after the delivery result is known"
    )]
    let _ = fs::remove_dir_all(&stage);
    result
}

#[cfg(target_os = "macos")]
fn publish_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let source = CString::new(source.as_os_str().as_bytes())
        .map_err(|_| invalid_data("source publication path contains NUL"))?;
    let destination = CString::new(destination.as_os_str().as_bytes())
        .map_err(|_| invalid_data("source destination path contains NUL"))?;
    let result = unsafe {
        libc::renameatx_np(
            libc::AT_FDCWD,
            source.as_ptr(),
            libc::AT_FDCWD,
            destination.as_ptr(),
            libc::RENAME_EXCL,
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(target_os = "linux")]
fn publish_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let source = CString::new(source.as_os_str().as_bytes())
        .map_err(|_| invalid_data("source publication path contains NUL"))?;
    let destination = CString::new(destination.as_os_str().as_bytes())
        .map_err(|_| invalid_data("source destination path contains NUL"))?;
    let result = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            source.as_ptr(),
            libc::AT_FDCWD,
            destination.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(target_os = "windows")]
fn publish_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
    if path_exists(destination)? {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "initial source destination already exists",
        ));
    }
    fs::rename(source, destination)
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn publish_no_replace(_source: &Path, _destination: &Path) -> io::Result<()> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "exclusive initial source publication is unsupported",
    ))
}

fn stage_copy(
    bundle_directory: &Path,
    bundle: &Bundle,
    copy: &InitialCopy,
    staged: &Path,
    roots: &Roots,
) -> io::Result<()> {
    let prefix = format!("{}/", copy.source_prefix);
    for file in bundle
        .files
        .iter()
        .filter(|file| file.path.starts_with(&prefix))
    {
        let relative = clean_relative(&file.path[prefix.len()..], "copied source path")?;
        let target = staged.join(relative);
        let parent = target
            .parent()
            .ok_or_else(|| invalid_data("source target has no parent"))?;
        fs::create_dir_all(parent)?;
        let source = bundle_directory.join(clean_relative(&file.path, "source path")?);
        assert_safe_existing_ancestors(&source)?;
        let source_bytes = read_regular_limited(&source, MAX_BUNDLE_BYTES, "source file")?;
        if source_bytes != file.utf8.as_bytes() {
            return Err(invalid_data("source file does not match its manifest"));
        }
        let mut bytes = file.utf8.clone();
        if file.path == bundle.configuration.path {
            for slot in &bundle.configuration.slots {
                let needle = serde_json::to_string(&slot.placeholder)
                    .map_err(|error| invalid_data(error.to_string()))?;
                let value = match slot.value {
                    ConfigurationValue::ExamplesRoot => &roots.examples,
                    ConfigurationValue::DraftsRoot => &roots.drafts,
                };
                let replacement = serde_json::to_string(&value.to_string_lossy())
                    .map_err(|error| invalid_data(error.to_string()))?;
                if bytes.matches(&needle).count() != 1 {
                    return Err(invalid_data("configuration placeholder is not unique"));
                }
                bytes = bytes.replacen(&needle, &replacement, 1);
            }
        }
        fs::write(target, bytes.as_bytes())?;
    }
    sync_tree(staged)
}

fn bundle_digest(directory: &Path, manifest: &[u8], bundle: &Bundle) -> io::Result<String> {
    let mut digest = Sha256::new();
    digest.update(manifest);
    for file in &bundle.files {
        let path = directory.join(clean_relative(&file.path, "source path")?);
        let bytes = read_regular_limited(&path, MAX_BUNDLE_BYTES, "source file")?;
        if bytes != file.utf8.as_bytes() {
            return Err(invalid_data("source file does not match its manifest"));
        }
        digest.update(file.path.as_bytes());
        digest.update([0]);
        digest.update(&bytes);
    }
    Ok(format!("{:x}", digest.finalize()))
}

fn destination_labels(bundle: &Bundle, roots: &Roots) -> io::Result<Vec<String>> {
    bundle
        .initial_copies
        .iter()
        .map(|copy| {
            roots
                .destination(&copy.destination)
                .map(|path| path.to_string_lossy().into_owned())
        })
        .collect()
}

fn read_receipt(path: &Path) -> io::Result<Option<Receipt>> {
    match fs::symlink_metadata(path) {
        Ok(metadata)
            if metadata.file_type().is_symlink()
                || !metadata.is_file()
                || metadata.len() > MAX_RECEIPT_BYTES =>
        {
            Err(invalid_data(
                "initial source receipt is not a valid private file",
            ))
        }
        Ok(_) => {
            assert_private_owner(path)?;
            let receipt: Receipt = serde_json::from_slice(&fs::read(path)?).map_err(|error| {
                invalid_data(format!("initial source receipt is invalid: {error}"))
            })?;
            if receipt.version != 1 {
                return Err(invalid_data("initial source receipt version is invalid"));
            }
            Ok(Some(receipt))
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn path_exists(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

#[cfg(unix)]
fn assert_private_owner(path: &Path) -> io::Result<()> {
    use std::os::unix::fs::MetadataExt;
    let metadata = fs::symlink_metadata(path)?;
    if metadata.uid() != unsafe { libc::geteuid() } || metadata.mode() & 0o077 != 0 {
        return Err(invalid_data("initial source receipt is not privately owned"));
    }
    Ok(())
}

#[cfg(not(unix))]
fn assert_private_owner(_path: &Path) -> io::Result<()> {
    Ok(())
}

fn write_receipt(path: &Path, receipt: &Receipt) -> io::Result<()> {
    if fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink()) {
        return Err(invalid_data("initial source receipt is a symlink"));
    }
    let mut bytes =
        serde_json::to_vec_pretty(receipt).map_err(|error| invalid_data(error.to_string()))?;
    bytes.push(b'\n');
    replace_private_file(path, &bytes)
}

fn read_regular_limited(path: &Path, limit: u64, label: &str) -> io::Result<Vec<u8>> {
    let metadata = fs::symlink_metadata(path)?;
    if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() > limit {
        return Err(invalid_data(format!("{label} is unavailable or too large")));
    }
    fs::read(path)
}

fn clean_relative(value: &str, label: &str) -> io::Result<PathBuf> {
    let path = Path::new(value);
    if value.is_empty()
        || path.is_absolute()
        || path
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err(invalid_data(format!("{label} is not a safe relative path")));
    }
    Ok(path.to_path_buf())
}

fn require_absolute_clean(path: &Path, label: &str) -> io::Result<()> {
    if !path.is_absolute()
        || path
            .components()
            .any(|component| matches!(component, Component::CurDir | Component::ParentDir))
    {
        return Err(invalid_data(format!(
            "{label} is not an unambiguous absolute path"
        )));
    }
    Ok(())
}

fn assert_safe_existing_ancestors(path: &Path) -> io::Result<()> {
    let mut current = PathBuf::new();
    for component in path.components() {
        current.push(component.as_os_str());
        match fs::symlink_metadata(&current) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err(invalid_data(format!(
                    "source destination crosses a symlink: {}",
                    current.display()
                )));
            }
            Ok(metadata) if current != path && !metadata.is_dir() => {
                return Err(invalid_data(format!(
                    "source destination crosses a non-directory: {}",
                    current.display()
                )));
            }
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => break,
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

fn tree_has_entries(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_dir() => Ok(true),
        Ok(_) => Ok(fs::read_dir(path)?.next().is_some()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

fn read_directory_if_present(path: &Path) -> io::Result<Option<fs::ReadDir>> {
    match fs::read_dir(path) {
        Ok(entries) => Ok(Some(entries)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn unique_stage(parent: &Path) -> io::Result<PathBuf> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| invalid_data("system clock is unavailable"))?
        .as_nanos();
    let stage = parent.join(format!(
        ".initial-sources-stage-{}-{nanos}",
        std::process::id()
    ));
    fs::create_dir(&stage)?;
    Ok(stage)
}

fn sync_tree(path: &Path) -> io::Result<()> {
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            sync_tree(&entry.path())?;
        } else {
            fs::File::open(entry.path())?.sync_all()?;
        }
    }
    sync_directory(path)
}

fn sync_directory(path: &Path) -> io::Result<()> {
    fs::File::open(path)?.sync_all()
}

fn invalid_data(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(name: &str) -> (PathBuf, InitialSources, PathBuf, PathBuf) {
        let root = std::env::temp_dir()
            .canonicalize()
            .expect("canonical platform temporary directory")
            .join(format!(
                "tend-initial-sources-{}-{name}",
                std::process::id()
            ));
        if root.exists() {
            fs::remove_dir_all(&root).expect("remove stale fixture");
        }
        let config = root.join("config");
        let data = root.join("data");
        fs::create_dir_all(&data).expect("data directory");
        let bundle = root.join("bundle");
        fs::create_dir_all(bundle.join("station-builder")).expect("builder directory");
        fs::create_dir_all(bundle.join("shells")).expect("shells directory");
        let configuration_source =
            "export const examples = \"__EXAMPLES__\"; export const drafts = \"__DRAFTS__\";";
        fs::write(
            bundle.join("station-builder/configuration.ts"),
            configuration_source,
        )
        .expect("configuration source");
        fs::write(
            bundle.join("station-builder/tend.station.ts"),
            "export default {};",
        )
        .expect("builder source");
        fs::write(
            bundle.join("station-builder/prepare-source.ts"),
            "export {};",
        )
        .expect("preparation source");
        fs::write(bundle.join("shells/tend.station.ts"), "export default {};")
            .expect("shell source");
        fs::write(bundle.join("manifest.json"), serde_json::to_vec(&serde_json::json!({
            "version": 1,
            "files": [
                {"path":"station-builder/configuration.ts","utf8":configuration_source},
                {"path":"station-builder/prepare-source.ts","utf8":"export {};"},
                {"path":"station-builder/tend.station.ts","utf8":"export default {};"},
                {"path":"shells/tend.station.ts","utf8":"export default {};"}
            ],
            "initialCopies": [
                {"sourcePrefix":"station-builder","destination":{"root":"stations","path":"station-builder"}},
                {"sourcePrefix":"shells","destination":{"root":"examples","path":"shells"}}
            ],
            "configuration":{"path":"station-builder/configuration.ts","slots":[
                {"placeholder":"__EXAMPLES__","value":"examplesRoot"},
                {"placeholder":"__DRAFTS__","value":"draftsRoot"}
            ]},
            "preparation":{"script":"station-builder/prepare-source.ts"}
        })).expect("bundle json")).expect("bundle manifest");
        let receipt = data.join("initial-sources.json");
        let initial = InitialSources::new(bundle, receipt, data);
        let settings = config.join("settings.json");
        let stations = config.join("stations");
        (root, initial, settings, stations)
    }

    #[test]
    fn a_receipt_written_before_the_station_rename_still_reads() {
        let receipt: super::Receipt = serde_json::from_str(
            r#"{"version":1,"status":"complete","contextsRoot":"/Users/brian/.config/tend/contexts","bundleDigest":"d","destinations":[]}"#,
        )
        .expect("a pre-rename receipt decodes");
        assert_eq!(receipt.stations_root, "/Users/brian/.config/tend/contexts");
        assert!(serde_json::to_string(&receipt).expect("encode").contains(r#""stationsRoot":"#));
    }

    #[test]
    fn fresh_install_publishes_owned_sources_once_and_records_complete() {
        let (root, initial, settings, stations) = fixture("fresh");
        initial.initialize(&settings, &stations);
        assert_eq!(initial.outcome(), InitialSourcesOutcome::Complete);
        assert!(stations.join("station-builder/tend.station.ts").is_file());
        assert!(
            root.join("config/examples/shells/tend.station.ts")
                .is_file()
        );
        let metadata = initial.metadata().expect("source metadata");
        assert!(
            metadata.available.is_empty(),
            "raw packaged source is never offered as loadable input"
        );
        assert_eq!(
            metadata.preparation,
            Some(InitialSourcePreparation {
                script: root
                    .join("bundle/station-builder/prepare-source.ts")
                    .to_string_lossy()
                    .into_owned(),
                source_directory: root.join("bundle").to_string_lossy().into_owned(),
            })
        );
        let configuration = fs::read_to_string(stations.join("station-builder/configuration.ts"))
            .expect("configuration");
        assert!(configuration.contains(
            &serde_json::to_string(&root.join("config/examples").to_string_lossy()).unwrap()
        ));
        fs::write(
            stations.join("station-builder/tend.station.ts"),
            "user edit",
        )
        .expect("edit");
        initial.initialize(&settings, &stations);
        assert_eq!(
            fs::read_to_string(stations.join("station-builder/tend.station.ts")).unwrap(),
            "user edit"
        );
        fs::rename(
            stations.join("station-builder"),
            stations.join("renamed-builder"),
        )
        .expect("rename owned source");
        initial.initialize(&settings, &root.join("config/other-stations"));
        assert!(!stations.join("station-builder").exists());
        assert!(!root.join("config/other-stations").exists());
        fs::remove_dir_all(stations.join("renamed-builder")).expect("delete owned source");
        initial.initialize(&settings, &stations);
        assert!(!stations.join("station-builder").exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn existing_settings_are_never_looked_up_under_the_default_stations_root() {
        use crate::desktop::settings::{SettingsStore, TendSettings};
        let (root, initial, settings, default_stations) = fixture("custom-stations");
        let chosen = root.join("preview/stations");
        fs::create_dir_all(settings.parent().unwrap()).expect("settings parent");
        fs::write(&settings, serde_json::to_vec(&serde_json::json!({
            "stationsDirectory": chosen,
        })).unwrap()).expect("preview settings");
        let defaults = TendSettings {
            stations_directory: default_stations.to_string_lossy().into_owned(),
            ..TendSettings::defaults(&root.join("home"))
        };
        let store = SettingsStore::new(settings, defaults).with_initial_sources(initial.clone());
        assert_eq!(store.load_or_create().unwrap().stations_directory, chosen.to_string_lossy());
        let receipt: serde_json::Value = serde_json::from_slice(&fs::read(&initial.receipt_path).unwrap()).unwrap();
        assert_eq!(receipt["stationsRoot"], chosen.to_string_lossy().as_ref());
        assert!(!default_stations.exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn settings_initialization_serializes_the_one_delivery() {
        use crate::desktop::settings::{SettingsStore, TendSettings};
        let (root, initial, settings, stations) = fixture("serialized");
        let defaults = TendSettings {
            stations_directory: stations.to_string_lossy().into_owned(),
            ..TendSettings::defaults(&root.join("home"))
        };
        let store = Arc::new(
            SettingsStore::new(settings, defaults.clone()).with_initial_sources(initial.clone()),
        );
        let threads: Vec<_> = (0..4)
            .map(|_| {
                let store = Arc::clone(&store);
                std::thread::spawn(move || store.load_or_create())
            })
            .collect();
        for thread in threads {
            assert_eq!(thread.join().expect("initialization thread"), Ok(defaults.clone()));
        }
        assert_eq!(initial.outcome(), InitialSourcesOutcome::Complete);
        assert!(stations.join("station-builder/tend.station.ts").is_file());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn existing_install_is_receipted_without_copy_and_never_reconsidered() {
        let (root, initial, settings, stations) = fixture("existing");
        fs::create_dir_all(&stations).expect("stations");
        fs::write(&settings, "existing").expect("settings");
        initial.initialize(&settings, &stations);
        assert_eq!(initial.outcome(), InitialSourcesOutcome::SkippedExisting);
        fs::remove_file(settings).expect("remove settings");
        initial.initialize(&root.join("config/settings.json"), &stations);
        assert_eq!(initial.outcome(), InitialSourcesOutcome::SkippedExisting);
        assert!(!stations.join("station-builder").exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn attempted_receipt_never_replays_after_delete_or_root_change() {
        let (root, initial, settings, stations) = fixture("attempted");
        write_receipt(
            &initial.receipt_path,
            &Receipt::new(ReceiptStatus::Attempted, &stations, "digest".into(), vec![]),
        )
        .expect("attempted");
        initial.initialize(&settings, &root.join("other-stations"));
        assert_eq!(initial.outcome(), InitialSourcesOutcome::Attempted);
        assert!(!root.join("other-stations").exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn collisions_symlinks_and_malformed_receipts_never_overwrite() {
        let (root, initial, settings, stations) = fixture("unsafe");
        fs::create_dir_all(stations.join("station-builder")).expect("collision");
        initial.initialize(&settings, &stations);
        assert_eq!(initial.outcome(), InitialSourcesOutcome::SkippedExisting);
        fs::remove_file(&initial.receipt_path).expect("receipt");
        fs::write(&initial.receipt_path, "bad").expect("bad receipt");
        initial.initialize(&settings, &stations);
        assert!(matches!(
            initial.outcome(),
            InitialSourcesOutcome::Failed(_)
        ));
        assert!(stations.join("station-builder").is_dir());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_destination_root_is_skipped_as_existing_source() {
        use std::os::unix::fs::symlink;
        let (root, initial, settings, stations) = fixture("symlink");
        fs::create_dir_all(root.join("elsewhere")).expect("target");
        fs::create_dir_all(stations.parent().unwrap()).expect("config");
        symlink(root.join("elsewhere"), &stations).expect("symlink");
        initial.initialize(&settings, &stations);
        assert_eq!(initial.outcome(), InitialSourcesOutcome::SkippedExisting);
        assert!(
            fs::read_dir(root.join("elsewhere"))
                .unwrap()
                .next()
                .is_none()
        );
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[cfg(unix)]
    #[test]
    fn failed_attempt_receipt_write_prevents_all_publication() {
        use std::os::unix::fs::PermissionsExt;
        let (root, initial, settings, stations) = fixture("receipt-failure");
        fs::set_permissions(&initial.data_directory, fs::Permissions::from_mode(0o500))
            .expect("make receipt directory read-only");
        initial.initialize(&settings, &stations);
        assert!(matches!(
            initial.outcome(),
            InitialSourcesOutcome::Failed(_)
        ));
        assert!(!stations.exists());
        fs::set_permissions(&initial.data_directory, fs::Permissions::from_mode(0o700))
            .expect("restore receipt directory");
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn a_missing_packaged_bundle_is_visible_after_initialization_fails() {
        let (root, initial, settings, stations) = fixture("missing-bundle");
        fs::remove_dir_all(&initial.bundle_directory).expect("remove bundle");
        assert!(initial.metadata().is_none(), "an uninitialized development tree omits metadata");
        initial.initialize(&settings, &stations);
        let metadata = initial.metadata().expect("failed delivery metadata");
        assert!(metadata.available.is_empty());
        assert!(metadata.preparation.is_none());
        assert_eq!(metadata.outcome.status, "incomplete");
        assert_eq!(metadata.outcome.detail, Some("Initial source delivery failed."));
        assert!(!stations.exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn preparation_metadata_refuses_paths_outside_the_manifest_inventory() {
        let (root, initial, settings, stations) = fixture("unsafe-preparation");
        let manifest_path = initial.bundle_directory.join("manifest.json");
        let mut manifest: serde_json::Value = serde_json::from_slice(
            &fs::read(&manifest_path).expect("read manifest"),
        )
        .expect("decode manifest");
        manifest["preparation"]["script"] = serde_json::json!("../prepare-source.ts");
        fs::write(
            &manifest_path,
            serde_json::to_vec(&manifest).expect("encode manifest"),
        )
        .expect("write malformed manifest");
        assert!(initial.metadata().is_none());
        initial.initialize(&settings, &stations);
        let metadata = initial.metadata().expect("failed delivery remains visible");
        assert!(metadata.available.is_empty());
        assert!(metadata.preparation.is_none());
        assert_eq!(metadata.outcome.status, "incomplete");
        assert!(!stations.exists());
        fs::remove_dir_all(root).expect("cleanup");
    }
}
