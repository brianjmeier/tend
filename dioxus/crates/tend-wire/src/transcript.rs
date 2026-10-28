use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TranscriptRequest {
    pub id: String,
    #[serde(flatten)]
    pub read: TranscriptRead,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "read", rename_all = "lowercase")]
pub enum TranscriptRead {
    Recent,
    Older {
        cursor: String,
    },
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    pub epoch: u64,
    pub revision: u64,
    pub status: String,
    pub busy: Option<String>,
    pub items: Vec<Row>,
    pub status_line: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Row {
    pub item: Item,
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Item {
    pub role: String,
    pub parts: Vec<Part>,
    pub at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Part {
    Text {
        text: String,
    },
    Thinking {
        text: String,
    },
    Tool {
        #[serde(rename = "callId")]
        call_id: String,
        name: String,
        state: String,
        input: Option<serde_json::Value>,
        output: Option<String>,
    },
    Note {
        text: String,
        note: Option<String>,
    },
    Image {
        #[serde(rename = "mimeType")]
        mime_type: Option<String>,
    },
    #[serde(other)]
    Unknown,
}
