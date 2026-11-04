//! Reports agents file, and the one rule that folds a report into an earlier one: both quote the
//! same failed call's answer.

use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tend_wire::next::SessionId;
use tend_world::{At, Bytes, Files};

/// How many filings one report keeps; later ones are only counted.
const FILINGS_KEPT: usize = 25;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Filer {
    Session(SessionId),
    Person,
    Tend,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CallAnswer {
    Done,
    Failed(String),
}

/// One of the filer's last calls, as its journal holds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Call {
    pub procedure: String,
    pub answer: CallAnswer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Report {
    pub by: Filer,
    pub title: String,
    pub tried: String,
    pub happened: String,
    pub expected: String,
    pub evidence: Vec<String>,
    pub calls: Vec<Call>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Filing {
    pub at: At,
    pub report: Report,
}

/// A report as kept: the first filing's title, the build it was first filed on, and its filings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Kept {
    pub number: u32,
    pub title: String,
    pub build: String,
    pub fold: Option<String>,
    pub count: u32,
    pub filings: Vec<Filing>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Filed {
    Opened { number: u32 },
    Joined { number: u32, count: u32 },
}

/// The failure a report names: the last failed call whose answer's first line it quotes.
fn fold_of(r: &Report) -> Option<String> {
    let quotes = |line: &str| [&r.title, &r.tried, &r.happened].into_iter().chain(&r.evidence).any(|text| text.contains(line));
    r.calls.iter().rev().find_map(|call| match &call.answer {
        CallAnswer::Failed(answer) => {
            let line = answer.lines().next().unwrap_or_default().trim();
            (!line.is_empty() && quotes(line)).then(|| format!("{}\n{answer}", call.procedure))
        }
        CallAnswer::Done => None,
    })
}

pub(crate) fn path_of(dir: &Path, number: u32) -> PathBuf {
    dir.join(format!("{number:08}.json"))
}

/// Files `r` among `kept`, answering what changed and the report to write.
pub(crate) fn file(kept: &mut Vec<Kept>, r: Report, at: At, build: &str) -> (Filed, Kept) {
    let fold = fold_of(&r);
    let filing = Filing { at, report: r };
    if let Some(held) = kept.iter_mut().find(|k| fold.is_some() && k.fold == fold) {
        held.count += 1;
        if held.filings.len() < FILINGS_KEPT {
            held.filings.push(filing);
        }
        return (Filed::Joined { number: held.number, count: held.count }, held.clone());
    }
    let number = kept.iter().map(|k| k.number).max().unwrap_or(0) + 1;
    let opened = Kept { number, title: filing.report.title.clone(), build: build.to_owned(), fold, count: 1, filings: vec![filing] };
    kept.push(opened.clone());
    (Filed::Opened { number }, opened)
}

pub(crate) async fn write(files: &dyn Files, dir: &Path, k: &Kept) -> io::Result<()> {
    files.write_private(&path_of(dir, k.number), Bytes::from(serde_json::to_vec(k)?)).await
}

/// Every report in `dir`, and each `NNNNNNNN.json` that did not read back, with why.
pub(crate) async fn load(files: &dyn Files, dir: &Path) -> io::Result<(Vec<Kept>, Vec<(PathBuf, String)>)> {
    let listed = match files.list(dir).await {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Default::default()),
        listed => listed?,
    };
    let numbered = |p: &PathBuf| -> Option<u32> {
        let stem = p.file_name()?.to_str()?.strip_suffix(".json")?;
        stem.parse::<u32>().ok().filter(|_| stem.len() == 8)
    };
    let (mut kept, mut dropped) = (Vec::new(), Vec::new());
    for (path, number) in listed.iter().filter_map(|p| numbered(p).map(|n| (p, n))) {
        let read = files.read(path).await.map_err(|e| e.to_string()).and_then(|b| serde_json::from_slice::<Kept>(&b).map_err(|e| e.to_string()));
        match read {
            Ok(k) if k.number == number => kept.push(k),
            Ok(k) => dropped.push((path.clone(), format!("it holds report {}", k.number))),
            Err(why) => dropped.push((path.clone(), why)),
        }
    }
    Ok((kept, dropped))
}
