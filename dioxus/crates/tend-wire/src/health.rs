use serde::Deserialize;

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub protocol_version: u64,
    pub daemon_instance_id: String,
    pub build_id: String,
    pub status: String,
}
