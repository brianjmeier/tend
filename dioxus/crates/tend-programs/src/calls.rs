//! How a program's own call reads for the gate, which its hook sends as the program names it: a
//! shell command, or a call of one of its tools, of a kind the rules judge, on a subject they match.

use serde_json::Value;
pub use tend_wire::next::CallKind;

/// A program's own call as the gate judges it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OwnCall {
    /// A shell command line.
    Command(String),
    /// A call of one of its tools: the kind of call, and what the rules match (a path, a URL, a
    /// query, or the whole call); `None` when the call does not name it readably, which the rules
    /// never allow.
    Tool { kind: CallKind, subject: Option<String> },
}

/// How a port reads one of its program's tools: a shell, whose command is in `field`, or a call of
/// `kind` whose subject is in `field`, else `absent` when the input names none.
#[derive(Debug, Clone, Copy)]
pub enum Reading {
    Shell { field: &'static str },
    Call { kind: CallKind, field: &'static str, absent: Option<&'static str> },
}

/// `tool` called with `input`, read by `table`: an MCP tool (`mcp__…`) is an `Mcp` call on the whole
/// call, and a tool the table does not name is `Other` on the whole call. A subject that is not a
/// string, or is missing where the table gives none, is unread, as is a shell call's.
pub fn read(table: &[(&str, Reading)], tool: &str, input: &Value) -> OwnCall {
    let whole = || Some(format!("{tool} {input}"));
    let named = |field: &str| input.get(field).map(|value| value.as_str().map(str::to_owned));
    if tool.starts_with("mcp__") {
        return OwnCall::Tool { kind: CallKind::Mcp, subject: whole() };
    }
    match table.iter().find(|(name, _)| *name == tool).map(|(_, reading)| *reading) {
        Some(Reading::Shell { field }) => match named(field).flatten() {
            Some(line) => OwnCall::Command(line),
            None => OwnCall::Tool { kind: CallKind::Other, subject: None },
        },
        Some(Reading::Call { kind, field, absent }) => OwnCall::Tool { kind, subject: named(field).unwrap_or_else(|| absent.map(str::to_owned)) },
        None => OwnCall::Tool { kind: CallKind::Other, subject: whole() },
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const TABLE: &[(&str, Reading)] = &[
        ("Bash", Reading::Shell { field: "command" }),
        ("Write", Reading::Call { kind: CallKind::Edit, field: "file_path", absent: None }),
        ("Grep", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ];

    fn call(kind: CallKind, subject: Option<&str>) -> OwnCall {
        OwnCall::Tool { kind, subject: subject.map(str::to_owned) }
    }

    #[test]
    fn a_call_reads_by_its_tool_and_one_naming_its_subject_unreadably_is_unread() {
        assert_eq!(read(TABLE, "Bash", &json!({ "command": "ls" })), OwnCall::Command("ls".to_owned()));
        assert_eq!(read(TABLE, "Write", &json!({ "file_path": "/w/a" })), call(CallKind::Edit, Some("/w/a")));
        assert_eq!(read(TABLE, "Grep", &json!({ "pattern": "x" })), call(CallKind::Read, Some(".")));
        assert_eq!(read(TABLE, "Write", &json!({ "file_path": 3 })), call(CallKind::Edit, None));
        assert_eq!(read(TABLE, "Write", &json!({ "content": "hi" })), call(CallKind::Edit, None));
        assert_eq!(read(TABLE, "Grep", &json!({ "path": ["."] })), call(CallKind::Read, None));
        assert_eq!(read(TABLE, "Bash", &json!({ "cmd": "ls" })), call(CallKind::Other, None));
        assert_eq!(read(TABLE, "mcp__slack__send", &json!({})), call(CallKind::Mcp, Some("mcp__slack__send {}")));
        assert_eq!(read(TABLE, "Task", &json!({})), call(CallKind::Other, Some("Task {}")));
    }
}
