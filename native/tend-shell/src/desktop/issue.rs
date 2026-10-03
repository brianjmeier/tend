use serde::Serialize;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub code: &'static str,
    pub message: &'static str,
}

impl Issue {
    pub const fn new(code: &'static str, message: &'static str) -> Self {
        Self { code, message }
    }
}
