// tend_journal.rs — the journal READ path (reimagine-tend slice 3; design of
// record: docs/reimagine-tend.md). Local profiles read the segment files
// directly (the journal is plain JSONL on this machine — no reason to shell
// out to the CLI for a byte-offset read); remote profiles ride the same
// one-shot `tend journal --json` transport every other remote command uses.
//
// Reader semantics mirror agent/extensions/journal-core.mjs readRecords, field
// for field ({ records, cursor: {segment, offset}, hasMore }):
// - Segments `seg-NNNNNN.jsonl` are walked in numeric order; cursors are byte
//   offsets and stay valid forever (segments are never renamed).
// - A final line WITHOUT a trailing newline on the NEWEST segment is an
//   in-flight write: never consumed, the cursor stops before it. The same
//   shape on an older segment is crash garbage: skipped for good.
// - Unparseable complete lines are skipped, never fatal.
// - A cursor below the first existing segment resumes from what remains
//   (old segments are droppable — the journal is a delta stream, not state).

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::tend_state::resolve_state_dir;
use crate::tend_transport::{
    resolve_profile, run_recovered, transport_for, ExecSpec, ProcessRecoveryRunner, Profile,
    RecoveryError, RecoveryRunner, RunPlan, Transport, REMOTE_USER_BIN_PATH,
};
use crate::tend_util::first_non_empty;

const DEFAULT_READ_LIMIT: usize = 200;
const DEFAULT_READ_MAX_BYTES: usize = 5_000_000;

#[derive(Debug)]
pub struct JournalError {
    pub code: String,
    pub message: String,
}

impl JournalError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn journal_get(request: &Value) -> Result<Value, JournalError> {
    let profile = resolve_profile(request).map_err(journal_err)?;
    let transport = transport_for(&profile).map_err(journal_err)?;
    if transport.is_remote() {
        let mut runner = ProcessRecoveryRunner;
        return journal_get_remote(request, &profile, transport.as_ref(), &mut runner);
    }
    let state_dir = resolve_state_dir(request)
        .map_err(|error| JournalError::new(&error.code, error.message))?;
    let dir = state_dir.join("journal");
    if request
        .get("bootstrap")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        return Ok(read_recent_journal_records(
            &dir,
            read_limit(request.get("limit")),
        ));
    }
    if request_wants_latest(request) {
        // Anchor a tail point without reading history: the cursor at the end of
        // the journal, from which the next append is visible.
        let (segment, offset) = latest_cursor(&dir);
        return Ok(json!({
            "records": [],
            "cursor": { "segment": segment, "offset": offset },
            "hasMore": false,
        }));
    }
    Ok(read_journal_records(
        &dir,
        request.get("cursor"),
        read_limit(request.get("limit")),
    ))
}

/// True when the request asks for the tail anchor rather than a page: either the
/// `{ latest: true }` flag (the local anchor shape) or the `"latest"` cursor
/// sentinel (the same wire the CLI's `--since latest` accepts).
fn request_wants_latest(request: &Value) -> bool {
    request.get("latest").and_then(Value::as_bool).unwrap_or(false)
        || request.get("cursor").and_then(Value::as_str) == Some("latest")
}

/// The byte position at the current end of the journal (start of an empty one).
/// Mirrors journal-core's `latestCursor`.
fn latest_cursor(dir: &Path) -> (u64, u64) {
    let segments = list_segments(dir);
    match segments.last() {
        None => (1, 0),
        Some(&segment) => {
            let len = fs::metadata(segment_path(dir, segment))
                .map(|meta| meta.len())
                .unwrap_or(0);
            (segment, len)
        }
    }
}

/// The byte immediately after the newest complete line. Unlike the raw tail
/// cursor, this stays before an in-flight write so its eventual completion is
/// visible to the first forward catch-up.
fn latest_complete_cursor(dir: &Path) -> (u64, u64) {
    let segments = list_segments(dir);
    let Some(&segment) = segments.last() else {
        return (1, 0);
    };
    let buf = fs::read(segment_path(dir, segment)).unwrap_or_default();
    if buf.last() == Some(&b'\n') {
        return (segment, buf.len() as u64);
    }
    let offset = buf
        .iter()
        .rposition(|byte| *byte == b'\n')
        .map_or(0, |index| index + 1);
    (segment, offset as u64)
}

// --- local reader ------------------------------------------------------------

fn read_journal_records(dir: &Path, cursor: Option<&Value>, limit: usize) -> Value {
    let segments = list_segments(dir);
    let (start_segment, start_offset) = normalize_cursor(cursor, &segments);

    let mut records: Vec<Value> = Vec::new();
    let mut cursor_segment = start_segment;
    let mut cursor_offset = start_offset;
    let mut has_more = false;

    'outer: for (index, &segment) in segments.iter().enumerate() {
        if segment < start_segment {
            continue;
        }
        let is_newest = index == segments.len() - 1;
        let buf = fs::read(segment_path(dir, segment)).unwrap_or_default();
        let mut pos = if segment == start_segment {
            (start_offset as usize).min(buf.len())
        } else {
            0
        };
        cursor_segment = segment;
        cursor_offset = pos as u64;

        loop {
            let Some(found) = buf[pos..].iter().position(|byte| *byte == b'\n') else {
                if pos < buf.len() && !is_newest {
                    // Crash garbage at the tail of a sealed segment: skip for good.
                    pos = buf.len();
                    cursor_offset = pos as u64;
                }
                break; // newest-segment torn tail stays in flight, cursor untouched
            };
            let newline = pos + found;
            if records.len() >= limit {
                has_more = true;
                break 'outer;
            }
            let line = &buf[pos..newline];
            pos = newline + 1;
            cursor_offset = pos as u64;
            if let Ok(text) = std::str::from_utf8(line) {
                if !text.trim().is_empty() {
                    if let Ok(parsed) = serde_json::from_str::<Value>(text) {
                        if parsed.is_object() {
                            records.push(parsed);
                        }
                    }
                }
            }
        }
    }

    json!({
        "records": records,
        "cursor": { "segment": cursor_segment, "offset": cursor_offset },
        "hasMore": has_more,
    })
}

/// Read a bounded suffix of complete records, preserving append order, and
/// anchor the response at the authoritative journal head. This is a startup
/// snapshot rather than a forward page: `truncated` discloses omitted older
/// history while `hasMore` stays false so renderers never replay the Journal.
fn read_recent_journal_records(dir: &Path, limit: usize) -> Value {
    let (cursor_segment, cursor_offset) = latest_complete_cursor(dir);
    let segments: Vec<u64> = list_segments(dir)
        .into_iter()
        .filter(|segment| *segment <= cursor_segment)
        .collect();
    let mut records: Vec<Value> = Vec::new();
    let mut budget = DEFAULT_READ_MAX_BYTES;
    let mut truncated = false;

    'outer: for &segment in segments.iter().rev() {
        let file_path = segment_path(dir, segment);
        let size = fs::metadata(&file_path)
            .map(|metadata| metadata.len() as usize)
            .unwrap_or(0);
        let global_end = if segment == cursor_segment {
            (cursor_offset as usize).min(size)
        } else {
            size
        };
        let bytes_to_read = global_end.min(budget);
        let start_offset = global_end - bytes_to_read;
        let mut buf = vec![0; bytes_to_read];
        if bytes_to_read > 0 {
            if let Ok(mut file) = fs::File::open(&file_path) {
                if file.seek(SeekFrom::Start(start_offset as u64)).is_ok() {
                    let _ = file.read_exact(&mut buf);
                }
            }
        }
        budget -= bytes_to_read;
        let mut end = buf.len();
        if end > 0 && buf[end - 1] != b'\n' {
            end = buf.iter().rposition(|byte| *byte == b'\n').map_or(0, |index| index + 1);
        }
        let mut pos = end;
        let floor = if start_offset > 0 && buf.first() == Some(&b'\n') {
            1
        } else {
            0
        };
        while pos > floor {
            if records.len() >= limit {
                truncated = true;
                break 'outer;
            }
            let line_end = pos - 1;
            let line_start = buf[..line_end]
                .iter()
                .rposition(|byte| *byte == b'\n')
                .map_or(0, |index| index + 1);
            if line_start == 0 && start_offset > 0 {
                truncated = true;
                break 'outer;
            }
            if let Ok(text) = std::str::from_utf8(&buf[line_start..line_end]) {
                if !text.trim().is_empty() {
                    if let Ok(parsed) = serde_json::from_str::<Value>(text) {
                        if parsed.is_object() {
                            records.push(parsed);
                        }
                    }
                }
            }
            pos = line_start;
        }
        if start_offset > 0 || budget == 0 {
            truncated = true;
            break;
        }
    }

    records.reverse();
    json!({
        "bootstrapVersion": 1,
        "records": records,
        "cursor": { "segment": cursor_segment, "offset": cursor_offset },
        "hasMore": false,
        "truncated": truncated,
    })
}

fn list_segments(dir: &Path) -> Vec<u64> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut numbers: Vec<u64> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| segment_number(&entry.file_name().to_string_lossy()))
        .collect();
    numbers.sort_unstable();
    numbers
}

/// Matches journal-core's `^seg-(\d{6})\.jsonl$` exactly (six digits, nothing else).
fn segment_number(name: &str) -> Option<u64> {
    let digits = name.strip_prefix("seg-")?.strip_suffix(".jsonl")?;
    if digits.len() != 6 || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    digits.parse::<u64>().ok()
}

fn segment_path(dir: &Path, segment: u64) -> PathBuf {
    dir.join(format!("seg-{segment:06}.jsonl"))
}

fn normalize_cursor(cursor: Option<&Value>, segments: &[u64]) -> (u64, u64) {
    let first = segments.first().copied().unwrap_or(1);
    let Some(cursor) = cursor.filter(|value| value.is_object()) else {
        return (first, 0);
    };
    let segment = cursor.get("segment").and_then(Value::as_u64).unwrap_or(first);
    let offset = cursor.get("offset").and_then(Value::as_u64).unwrap_or(0);
    if segment < first {
        // The cursor points into dropped segments: resume from what remains.
        return (first, 0);
    }
    (segment, offset)
}

fn read_limit(value: Option<&Value>) -> usize {
    value
        .and_then(Value::as_u64)
        .filter(|number| *number > 0)
        .map(|number| number as usize)
        .unwrap_or(DEFAULT_READ_LIMIT)
}

// --- remote leg --------------------------------------------------------------

fn journal_get_remote(
    request: &Value,
    profile: &Profile,
    transport: &dyn Transport,
    runner: &mut dyn RecoveryRunner,
) -> Result<Value, JournalError> {
    let program =
        std::env::var("PI_TEND_BOARD_COMMAND").unwrap_or_else(|_| "tend".to_string());
    let mut spec = ExecSpec::new(program.trim().to_string(), journal_command_args(request));
    if transport.is_remote() {
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    if let Some(dir) = profile_home(profile) {
        spec = spec.env("PI_TEND_HOME", dir);
    }
    let plan = transport.plan(&spec).map_err(journal_err)?;
    let plan = RunPlan::new(plan.command, plan.args).with_env(plan.env);
    let output = run_recovered(&plan, transport, runner).map_err(|error| match error {
        RecoveryError::Spawn(message) => JournalError::new(
            "JOURNAL_REMOTE_FAILED",
            first_non_empty(&[message.as_str()])
                .unwrap_or("could not run remote tend journal command"),
        ),
        RecoveryError::Ssh(err) => JournalError::new(&err.code, err.message),
    })?;
    if !output.success {
        return Err(JournalError::new(
            "JOURNAL_REMOTE_FAILED",
            first_non_empty(&[output.stderr.trim(), output.stdout.trim()])
                .unwrap_or("remote tend journal command failed"),
        ));
    }
    serde_json::from_str::<Value>(output.stdout.trim()).map_err(|error| {
        JournalError::new(
            "JOURNAL_REMOTE_INVALID_JSON",
            format!("Remote tend journal JSON was invalid: {error}"),
        )
    })
}

/// The devbox argv: `journal --json [--since <cursor>] --limit <n>`. The cursor
/// is serialized `{"segment":N,"offset":M}` by hand so field order matches
/// journal-core's cursor shape regardless of serde_json's map ordering; a
/// request with no usable cursor omits `--since` (read from the start).
fn journal_command_args(request: &Value) -> Vec<String> {
    let mut args = vec!["journal".to_string(), "--json".to_string()];
    let bootstrap = request
        .get("bootstrap")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if bootstrap {
        args.push("--bootstrap".to_string());
    }
    // `latest:true` (the tail-anchor flag) maps to the CLI's `--since latest`;
    // otherwise a `{segment,offset}` (or "latest") cursor is passed through.
    let since = if bootstrap {
        None
    } else if request.get("latest").and_then(Value::as_bool).unwrap_or(false) {
        Some("latest".to_string())
    } else {
        since_arg(request.get("cursor"))
    };
    if let Some(since) = since {
        args.push("--since".to_string());
        args.push(since);
    }
    args.push("--limit".to_string());
    args.push(read_limit(request.get("limit")).to_string());
    args
}

fn since_arg(cursor: Option<&Value>) -> Option<String> {
    let cursor = cursor?;
    if cursor.as_str() == Some("latest") {
        return Some("latest".to_string());
    }
    let segment = cursor.get("segment").and_then(Value::as_u64)?;
    let offset = cursor.get("offset").and_then(Value::as_u64)?;
    Some(format!("{{\"segment\":{segment},\"offset\":{offset}}}"))
}

/// The state dir to expose as `PI_TEND_HOME` on the target, mirroring
/// tend_workspace's resolution: local override or remote state dir.
fn profile_home(profile: &Profile) -> Option<String> {
    match profile {
        Profile::Local { state_dir } => state_dir.clone(),
        Profile::Ssh {
            remote_state_dir, ..
        } => remote_state_dir.clone(),
    }
}

fn journal_err(error: crate::tend_transport::TransportError) -> JournalError {
    JournalError::new(&error.code, error.message)
}

// --- tail (push) --------------------------------------------------------------

/// The Tauri/SSE event carrying a batch of newly-appended journal records. The
/// renderer's push feed listens on this exactly as it listens on the terminal
/// output event; the payload shape is byte-parity-locked in transport-invoke.test.mjs.
pub const TEND_JOURNAL_RECORDS: &str = "tend:journal-records";

/// Records emitted per tail step, bounding a burst so one tick never floods the
/// channel. A backlog drains across successive ticks.
const TAIL_BATCH: usize = 200;

/// A cursor-advancing view over the journal head. `tick` reads the complete
/// records that appeared since the last position and reports the lineage
/// ({fromCursor, cursor, records}) the push feed's gap rule checks; the reader
/// internals are the same `read_journal_records` the one-shot get uses, so the
/// desktop thread and the serve loop share exactly one reader.
pub struct JournalTail {
    dir: PathBuf,
    cursor: Value,
}

impl JournalTail {
    pub fn new(journal_dir: impl Into<PathBuf>, cursor: Value) -> Self {
        Self {
            dir: journal_dir.into(),
            cursor,
        }
    }

    /// Read up to `max_records` new complete records from the current cursor.
    /// Returns `Some({fromCursor, cursor, records})` and advances the cursor when
    /// anything new was read; `None` when the head has produced nothing since.
    pub fn tick(&mut self, max_records: usize) -> Option<Value> {
        let from_cursor = self.cursor.clone();
        let page = read_journal_records(&self.dir, Some(&from_cursor), max_records);
        let records = page.get("records").and_then(Value::as_array);
        if records.map(|records| records.is_empty()).unwrap_or(true) {
            // The cursor only moves past complete records, so a torn tail leaves
            // it untouched; nothing to emit and nothing to advance.
            return None;
        }
        self.cursor = page.get("cursor").cloned().unwrap_or(from_cursor.clone());
        Some(json!({
            "fromCursor": from_cursor,
            "cursor": self.cursor.clone(),
            "records": page.get("records").cloned().unwrap_or_else(|| json!([])),
        }))
    }
}

use crate::tend_terminal::EventSink;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

/// Poll cadence for the desktop tail thread. Sub-second so local push feels live
/// while staying cheap (a few directory reads per second).
const TAIL_POLL: Duration = Duration::from_millis(300);

/// Owns the single desktop journal-tail thread. Re-subscribing bumps the
/// generation so the previous loop exits the next time it wakes — exactly one
/// tail runs at a time, mirroring TerminalManager's single-owner discipline.
pub struct JournalTailManager {
    sink: Arc<dyn EventSink + Send + Sync>,
    generation: Arc<AtomicU64>,
    emission_gate: Arc<std::sync::Mutex<()>>,
}

impl JournalTailManager {
    pub fn new(sink: Arc<dyn EventSink + Send + Sync>) -> Self {
        Self {
            sink,
            generation: Arc::new(AtomicU64::new(0)),
            emission_gate: Arc::new(std::sync::Mutex::new(())),
        }
    }
}

/// Start (or replace) the desktop journal tail from a cursor, emitting
/// TEND_JOURNAL_RECORDS batches through the shared event sink. Local profiles
/// only: a remote profile returns JOURNAL_SUBSCRIBE_LOCAL_ONLY because there is
/// no SSE-over-SSH — remote is cursor-poll (docs/reimagine-tend.md, Transport
/// honesty). Re-subscribing replaces the previous tail (generation bump).
pub fn journal_subscribe(
    manager: &JournalTailManager,
    request: &Value,
) -> Result<Value, JournalError> {
    let profile = resolve_profile(request).map_err(journal_err)?;
    let transport = transport_for(&profile).map_err(journal_err)?;
    if transport.is_remote() {
        return Err(JournalError::new(
            "JOURNAL_SUBSCRIBE_LOCAL_ONLY",
            "Journal push is local only; remote profiles tail via cursor-poll.",
        ));
    }
    let state_dir = resolve_state_dir(request)
        .map_err(|error| JournalError::new(&error.code, error.message))?;
    let dir = state_dir.join("journal");
    let cursor = subscribe_cursor(request, &dir);

    // Claim this subscription's generation; the previous loop exits when it sees
    // a newer one. Reads/writes use SeqCst so the running thread observes the bump.
    let generation = manager.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let mine = Arc::clone(&manager.generation);
    let sink = Arc::clone(&manager.sink);
    let emission_gate = Arc::clone(&manager.emission_gate);
    let mut tail = JournalTail::new(dir, cursor.clone());
    std::thread::spawn(move || loop {
        if mine.load(Ordering::SeqCst) != generation {
            return; // a newer subscription replaced us
        }
        if let Some(payload) = tail.tick(TAIL_BATCH) {
            // Serialize the final ownership check with unsubscribe so no event
            // can begin after cancellation has returned to the renderer.
            let _emitting = emission_gate
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            if mine.load(Ordering::SeqCst) != generation {
                return;
            }
            sink.emit(TEND_JOURNAL_RECORDS, payload);
        } else {
            std::thread::sleep(TAIL_POLL);
        }
    });
    Ok(json!({
        "eventName": TEND_JOURNAL_RECORDS,
        "cursor": cursor,
        "subscriptionId": generation,
    }))
}

/// Cancel one desktop tail generation. The subscription id makes delayed or
/// repeated cleanup harmless: it can only invalidate the generation it owns.
pub fn journal_unsubscribe(
    manager: &JournalTailManager,
    request: &Value,
) -> Result<Value, JournalError> {
    let subscription_id = request
        .get("subscriptionId")
        .and_then(Value::as_u64)
        .ok_or_else(|| {
            JournalError::new(
                "JOURNAL_UNSUBSCRIBE_INVALID",
                "Journal unsubscribe requires a numeric subscriptionId.",
            )
        })?;
    let _emitting = manager
        .emission_gate
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let unsubscribed = manager
        .generation
        .compare_exchange(
            subscription_id,
            subscription_id.wrapping_add(1),
            Ordering::SeqCst,
            Ordering::SeqCst,
        )
        .is_ok();
    Ok(json!({
        "eventName": TEND_JOURNAL_RECORDS,
        "unsubscribed": unsubscribed,
    }))
}

/// The cursor the tail resumes from: an explicit `{segment,offset}` request
/// cursor, else the journal's current end (default: tail only new records).
fn subscribe_cursor(request: &Value, dir: &Path) -> Value {
    if let Some(cursor) = request.get("cursor").filter(|value| value.is_object()) {
        return cursor.clone();
    }
    let (segment, offset) = latest_cursor(dir);
    json!({ "segment": segment, "offset": offset })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tend_transport::LocalTransport;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_journal_root(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("tend-journal-{tag}-{nanos}"));
        fs::create_dir_all(dir.join("journal")).unwrap();
        dir
    }

    /// The shared golden vectors (packages/core/test/journal-golden-vectors.json) seed the
    /// segments, making Rust the third consumer of the fixture: each vector's
    /// `line` is the exact serialized record journal-core appends.
    fn golden_lines() -> Vec<String> {
        let manifest_dir = env!("CARGO_MANIFEST_DIR");
        let fixture_path = Path::new(manifest_dir)
            .parent()
            .expect("src-tauri has a parent")
            .join("packages")
            .join("core")
            .join("test")
            .join("journal-golden-vectors.json");
        let fixture_text = fs::read_to_string(&fixture_path)
            .unwrap_or_else(|e| panic!("Could not read {}: {}", fixture_path.display(), e));
        let fixture: Value = serde_json::from_str(&fixture_text)
            .expect("journal-golden-vectors.json must be valid JSON");
        fixture["vectors"]
            .as_array()
            .expect("vectors array must exist in fixture")
            .iter()
            .map(|vector| {
                vector["line"]
                    .as_str()
                    .expect("vector line must be a string")
                    .to_string()
            })
            .collect()
    }

    fn write_segment(root: &Path, segment: u64, lines: &[&str], torn_tail: Option<&str>) {
        let mut content = String::new();
        for line in lines {
            content.push_str(line);
            content.push('\n');
        }
        if let Some(tail) = torn_tail {
            content.push_str(tail);
        }
        fs::write(segment_path(&root.join("journal"), segment), content).unwrap();
    }

    fn record_ids(result: &Value) -> Vec<String> {
        result["records"]
            .as_array()
            .expect("records array")
            .iter()
            .map(|record| record["id"].as_str().expect("record id").to_string())
            .collect()
    }

    #[test]
    fn reads_golden_vector_segments_in_order_across_rotation() {
        let root = temp_journal_root("order");
        let lines = golden_lines();
        assert!(lines.len() >= 4, "fixture must carry enough vectors");
        // Rotation mid-stream: two records per segment.
        write_segment(&root, 1, &[&lines[0], &lines[1]], None);
        write_segment(&root, 2, &[&lines[2], &lines[3]], None);

        let result = journal_get(&json!({ "stateDir": root.to_string_lossy() }))
            .expect("journal reads");
        assert_eq!(
            record_ids(&result),
            vec!["j_0001", "j_0002", "j_0003", "j_0004"]
        );
        // The fixture's class taxonomy survives the Rust read untouched.
        assert_eq!(result["records"][0]["kind"], "event_claimed");
        assert_eq!(result["records"][1]["class"], "heartbeat");
        assert_eq!(result["hasMore"], false);
        let seg2_len = fs::metadata(segment_path(&root.join("journal"), 2))
            .unwrap()
            .len();
        assert_eq!(result["cursor"], json!({ "segment": 2, "offset": seg2_len }));
    }

    #[test]
    fn pages_with_exact_cursor_resume_across_segments() {
        let root = temp_journal_root("paging");
        let lines = golden_lines();
        write_segment(&root, 1, &[&lines[0], &lines[1]], None);
        write_segment(&root, 2, &[&lines[2], &lines[3]], None);

        let first = journal_get(&json!({ "stateDir": root.to_string_lossy(), "limit": 2 }))
            .expect("first page reads");
        assert_eq!(record_ids(&first), vec!["j_0001", "j_0002"]);
        assert_eq!(first["hasMore"], true);

        let rest = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "cursor": first["cursor"],
        }))
        .expect("resume reads");
        assert_eq!(record_ids(&rest), vec!["j_0003", "j_0004"]);
        assert_eq!(rest["hasMore"], false);
    }

    #[test]
    fn torn_final_line_on_newest_segment_stays_in_flight() {
        let root = temp_journal_root("torn");
        let lines = golden_lines();
        write_segment(&root, 1, &[&lines[0]], None);
        // An in-flight append: the newest segment ends mid-record, no newline.
        write_segment(&root, 2, &[&lines[1]], Some("{\"v\":1,\"id\":\"j_torn"));

        let result = journal_get(&json!({ "stateDir": root.to_string_lossy() }))
            .expect("journal reads");
        assert_eq!(record_ids(&result), vec!["j_0001", "j_0002"]);
        assert_eq!(result["hasMore"], false);
        // Cursor stops before the torn tail; re-reading from it yields nothing new.
        let complete_len = (lines[1].len() + 1) as u64;
        assert_eq!(
            result["cursor"],
            json!({ "segment": 2, "offset": complete_len })
        );
        let again = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "cursor": result["cursor"],
        }))
        .expect("re-read from cursor");
        assert_eq!(record_ids(&again), Vec::<String>::new());
    }

    #[test]
    fn sealed_segment_crash_garbage_and_bad_lines_are_skipped() {
        let root = temp_journal_root("garbage");
        let lines = golden_lines();
        // Sealed segment: a good line, an unparseable complete line, then a
        // crash-torn tail with no newline — reader must advance past all of it.
        write_segment(&root, 1, &[&lines[0], "not json at all"], Some("{\"half"));
        write_segment(&root, 2, &[&lines[1]], None);

        let result = journal_get(&json!({ "stateDir": root.to_string_lossy() }))
            .expect("journal reads");
        assert_eq!(record_ids(&result), vec!["j_0001", "j_0002"]);
        assert_eq!(result["hasMore"], false);
        assert_eq!(result["cursor"]["segment"], 2);
    }

    #[test]
    fn empty_journal_and_dropped_segments_normalize_the_cursor() {
        let root = temp_journal_root("empty");
        let result = journal_get(&json!({ "stateDir": root.to_string_lossy() }))
            .expect("empty journal reads");
        assert_eq!(record_ids(&result), Vec::<String>::new());
        assert_eq!(result["cursor"], json!({ "segment": 1, "offset": 0 }));
        assert_eq!(result["hasMore"], false);

        // Segments 1-2 dropped: a stale cursor resumes from the first remaining one.
        let lines = golden_lines();
        write_segment(&root, 3, &[&lines[0]], None);
        let resumed = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "cursor": { "segment": 1, "offset": 10 },
        }))
        .expect("dropped-segment cursor reads");
        assert_eq!(record_ids(&resumed), vec!["j_0001"]);
        assert_eq!(resumed["cursor"]["segment"], 3);
    }

    #[test]
    fn rejects_parent_traversal_in_state_dir() {
        let err = journal_get(&json!({ "stateDir": "../journal" }))
            .expect_err("must reject traversal");
        assert_eq!(err.code, "STATE_DIR_ESCAPE");
    }

    struct FakeRecoveryRunner {
        output: crate::tend_transport::RunOutput,
        seen: Vec<RunPlan>,
    }

    impl RecoveryRunner for FakeRecoveryRunner {
        fn run(&mut self, plan: &RunPlan) -> Result<crate::tend_transport::RunOutput, String> {
            self.seen.push(plan.clone());
            Ok(self.output.clone())
        }
    }

    #[test]
    fn remote_leg_builds_the_exact_tend_journal_argv_and_passes_stdout_through() {
        // Driven through LocalTransport so the fake runner observes the logical
        // argv unwrapped (the ssh folding itself is tend_transport's tested concern).
        let payload = json!({
            "records": [{ "id": "j_remote" }],
            "cursor": { "segment": 1, "offset": 99 },
            "hasMore": false,
        });
        let mut runner = FakeRecoveryRunner {
            output: crate::tend_transport::RunOutput {
                success: true,
                stdout: payload.to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };
        let request = json!({ "cursor": { "segment": 1, "offset": 42 } });
        let profile = Profile::Local { state_dir: None };
        let result = journal_get_remote(&request, &profile, &LocalTransport, &mut runner)
            .expect("remote journal reads");

        assert_eq!(result, payload, "runner stdout passes through verbatim");
        assert_eq!(runner.seen.len(), 1);
        assert_eq!(runner.seen[0].command, "tend");
        assert_eq!(
            runner.seen[0].args,
            vec![
                "journal",
                "--json",
                "--since",
                "{\"segment\":1,\"offset\":42}",
                "--limit",
                "200",
            ]
        );

        // No cursor -> no --since at all (read from the start of what remains).
        let mut fresh = FakeRecoveryRunner {
            output: crate::tend_transport::RunOutput {
                success: true,
                stdout: "{}".to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };
        journal_get_remote(&json!({}), &profile, &LocalTransport, &mut fresh)
            .expect("cursorless remote journal reads");
        assert_eq!(
            fresh.seen[0].args,
            vec!["journal", "--json", "--limit", "200"]
        );
    }

    #[test]
    fn latest_anchors_a_tail_point_without_reading_records() {
        let root = temp_journal_root("latest");
        let lines = golden_lines();
        write_segment(&root, 1, &[&lines[0], &lines[1]], None);

        let anchor = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "latest": true,
        }))
        .expect("latest anchors");
        assert_eq!(record_ids(&anchor), Vec::<String>::new());
        assert_eq!(anchor["hasMore"], false);
        // The anchor sits at the journal's end; nothing is behind it, but the next
        // append is visible when read from it.
        let seg1_len = fs::metadata(segment_path(&root.join("journal"), 1))
            .unwrap()
            .len();
        assert_eq!(anchor["cursor"], json!({ "segment": 1, "offset": seg1_len }));

        write_segment(&root, 1, &[&lines[0], &lines[1], &lines[2]], None);
        let next = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "cursor": anchor["cursor"],
        }))
        .expect("resume from anchor");
        assert_eq!(record_ids(&next), vec!["j_0003"]);
    }

    #[test]
    fn bootstrap_reads_only_the_bounded_recent_tail_and_anchors_at_head() {
        let root = temp_journal_root("bootstrap");
        let lines = golden_lines();
        write_segment(&root, 1, &[&lines[0], &lines[1], &lines[2]], None);

        let page = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "bootstrap": true,
            "limit": 2,
        }))
        .expect("bootstrap reads");

        assert_eq!(record_ids(&page), vec!["j_0002", "j_0003"]);
        assert_eq!(page["hasMore"], false);
        assert_eq!(page["bootstrapVersion"], 1);
        assert_eq!(page["truncated"], true);
        let len = fs::metadata(segment_path(&root.join("journal"), 1)).unwrap().len();
        assert_eq!(page["cursor"], json!({ "segment": 1, "offset": len }));
    }

    #[test]
    fn bootstrap_cursor_stays_before_an_in_flight_record_until_it_completes() {
        let root = temp_journal_root("bootstrap-torn");
        let lines = golden_lines();
        write_segment(&root, 1, &[&lines[0]], Some("{\"v\":1,\"id\":\"j_0002\""));

        let bootstrap = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "bootstrap": true,
        }))
        .expect("bootstrap reads");
        assert_eq!(record_ids(&bootstrap), vec!["j_0001"]);

        write_segment(&root, 1, &[&lines[0], &lines[1]], None);
        let caught_up = journal_get(&json!({
            "stateDir": root.to_string_lossy(),
            "cursor": bootstrap["cursor"],
        }))
        .expect("forward catch-up reads completed record");
        assert_eq!(record_ids(&caught_up), vec!["j_0002"]);
    }

    #[test]
    fn remote_leg_maps_latest_flag_to_since_latest() {
        let mut runner = FakeRecoveryRunner {
            output: crate::tend_transport::RunOutput {
                success: true,
                stdout: "{}".to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };
        let profile = Profile::Local { state_dir: None };
        journal_get_remote(&json!({ "latest": true }), &profile, &LocalTransport, &mut runner)
            .expect("remote latest reads");
        assert_eq!(
            runner.seen[0].args,
            vec!["journal", "--json", "--since", "latest", "--limit", "200"]
        );
    }

    #[test]
    fn remote_leg_maps_bootstrap_to_the_shared_cli_contract() {
        let mut runner = FakeRecoveryRunner {
            output: crate::tend_transport::RunOutput {
                success: true,
                stdout: "{}".to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };
        let profile = Profile::Local { state_dir: None };
        journal_get_remote(
            &json!({ "bootstrap": true, "limit": 17 }),
            &profile,
            &LocalTransport,
            &mut runner,
        )
        .expect("remote bootstrap reads");
        assert_eq!(
            runner.seen[0].args,
            vec!["journal", "--json", "--bootstrap", "--limit", "17"]
        );
    }

    #[test]
    fn tick_reports_lineage_and_advances_only_past_complete_records() {
        let root = temp_journal_root("tail");
        let dir = root.join("journal");
        let lines = golden_lines();
        // Start tailing from the empty journal's head.
        let mut tail = JournalTail::new(&dir, json!({ "segment": 1, "offset": 0 }));
        assert!(tail.tick(TAIL_BATCH).is_none(), "empty head yields nothing");

        write_segment(&root, 1, &[&lines[0]], None);
        let first = tail.tick(TAIL_BATCH).expect("first append is seen");
        assert_eq!(first["fromCursor"], json!({ "segment": 1, "offset": 0 }));
        assert_eq!(record_ids(&first), vec!["j_0001"]);
        let after_first = first["cursor"].clone();
        assert!(tail.tick(TAIL_BATCH).is_none(), "no new records after draining");

        // A second append: the next emission's fromCursor is the prior emission's
        // cursor — the lineage the push feed's gap rule verifies.
        write_segment(&root, 1, &[&lines[0], &lines[1]], None);
        let second = tail.tick(TAIL_BATCH).expect("second append is seen");
        assert_eq!(second["fromCursor"], after_first);
        assert_eq!(record_ids(&second), vec!["j_0002"]);
    }

    #[test]
    fn subscribe_on_a_remote_profile_is_local_only() {
        struct NoopSink;
        impl crate::tend_terminal::EventSink for NoopSink {
            fn emit(&self, _name: &str, _payload: Value) {}
        }
        let manager = JournalTailManager::new(Arc::new(NoopSink));
        let err = journal_subscribe(
            &manager,
            &json!({ "sshTarget": "devbox", "remoteStateDir": "/srv/pi/tend" }),
        )
        .expect_err("remote subscribe is rejected");
        assert_eq!(err.code, "JOURNAL_SUBSCRIBE_LOCAL_ONLY");
    }

    #[test]
    fn unsubscribe_invalidates_the_active_tail_generation_and_is_idempotent() {
        struct NoopSink;
        impl crate::tend_terminal::EventSink for NoopSink {
            fn emit(&self, _name: &str, _payload: Value) {}
        }
        let manager = JournalTailManager::new(Arc::new(NoopSink));
        let root = temp_journal_root("unsubscribe");
        let subscription = journal_subscribe(
            &manager,
            &json!({ "stateDir": root.to_string_lossy(), "cursor": { "segment": 1, "offset": 0 } }),
        )
        .expect("local subscription starts");
        let subscription_id = subscription["subscriptionId"].as_u64().unwrap();

        assert_eq!(
            journal_unsubscribe(&manager, &json!({ "subscriptionId": subscription_id })).unwrap(),
            json!({ "eventName": TEND_JOURNAL_RECORDS, "unsubscribed": true })
        );
        assert_eq!(
            journal_unsubscribe(&manager, &json!({ "subscriptionId": subscription_id })).unwrap(),
            json!({ "eventName": TEND_JOURNAL_RECORDS, "unsubscribed": false }),
            "repeated cancellation is a safe no-op"
        );

        let replacement = journal_subscribe(
            &manager,
            &json!({ "stateDir": root.to_string_lossy(), "cursor": { "segment": 1, "offset": 0 } }),
        )
        .expect("replacement subscription starts");
        let replacement_id = replacement["subscriptionId"].as_u64().unwrap();
        assert_eq!(
            journal_unsubscribe(&manager, &json!({ "subscriptionId": subscription_id })).unwrap(),
            json!({ "eventName": TEND_JOURNAL_RECORDS, "unsubscribed": false }),
            "a delayed old cleanup cannot cancel its replacement"
        );
        assert_eq!(manager.generation.load(Ordering::SeqCst), replacement_id);
        journal_unsubscribe(&manager, &json!({ "subscriptionId": replacement_id })).unwrap();
    }

    #[test]
    fn remote_leg_folds_the_journal_argv_into_the_shared_ssh_transport() {
        let request = json!({
            "sshTarget": "devbox",
            "remoteStateDir": "/srv/pi/tend",
            "cursor": { "segment": 2, "offset": 7 },
            "limit": 50,
        });
        let profile = resolve_profile(&request).expect("profile resolves");
        let transport = transport_for(&profile).expect("transport builds");
        assert!(transport.is_remote());
        let spec = ExecSpec::new("tend", journal_command_args(&request))
            .env("PATH", REMOTE_USER_BIN_PATH)
            .env("PI_TEND_HOME", profile_home(&profile).unwrap());
        let plan = transport.plan(&spec).expect("plan builds");
        assert_eq!(plan.command, "ssh");
        assert_eq!(
            plan.args.last().unwrap(),
            "PATH=$HOME/.local/bin:$PATH PI_TEND_HOME='/srv/pi/tend' 'tend' 'journal' '--json' '--since' '{\"segment\":2,\"offset\":7}' '--limit' '50'"
        );
    }
}
