//! The rungs: each takes a document from the schema before it to its own, by the bytes the shape
//! was stored as, so a part that does not read as that shape stays for its owner to refuse.

use serde_json::{Value, json};

use crate::doc::{Doc, Key};

/// What the old shape wrote for a garden with no end.
const NEVER_ENDS: &str = "It never ends";

/// Changes every part at or under `prefix` that reads as JSON.
fn edit(doc: &mut Doc, prefix: &str, change: impl Fn(&mut Value)) {
    let keys: Vec<Key> = doc.keys(prefix).cloned().collect();
    for key in keys {
        let Ok(Some(held)) = doc.get::<Value>(&key) else { continue };
        let mut value = (*held).clone();
        change(&mut value);
        if let Err(error) = doc.put(key.clone(), value) {
            tracing::warn!(%key, %error, "a rung could not write a part back");
        }
    }
}

/// Schema 2: a garden's end condition may be absent and its end is said to be met, with why, by
/// whom and when. The old flag said none of that and nothing ever set it, so it reads as no end
/// said to be met; empty words or "It never ends" read as no end condition.
pub(crate) fn gardens_say_their_end(doc: &mut Doc) {
    edit(doc, "gardens", |kept| {
        let Some(garden) = kept.get_mut("garden").and_then(Value::as_object_mut) else { return };
        if garden.get("endMet").is_some_and(Value::is_boolean) {
            garden.insert("endMet".to_owned(), Value::Null);
        }
        let no_end = garden.get("endCondition").and_then(Value::as_str).is_some_and(|end| end.trim().is_empty() || end == NEVER_ENDS);
        if no_end {
            garden.insert("endCondition".to_owned(), Value::Null);
        }
    });
}

/// Schema 3: a code Tendy names its garden. One kept before that was in Home, the only garden
/// there was.
pub(crate) fn tendies_name_their_garden(doc: &mut Doc) {
    edit(doc, "tendies", |record| {
        let Some(tendies) = record.as_object_mut() else { return };
        for tendy in tendies.values_mut().filter_map(Value::as_object_mut) {
            tendy.entry("garden").or_insert_with(|| json!("home"));
        }
    });
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use serde_json::{Value, json};
    use tend_world::World;

    use crate::{Change, Doc, Key, SCHEMA, Writer};

    async fn climbed(parts: &[(&str, Value)]) -> (Doc, u32, tempfile::TempDir) {
        let temp = tempfile::tempdir().unwrap();
        let w = World { files: World::real().files, ..World::fake().world };
        let dir = temp.path().join("state");
        let (first, _) = Writer::open_on(&dir, &w, &[]).await.unwrap();
        first
            .commit(|doc| {
                for (key, value) in parts {
                    doc.put(Key::parse(key).unwrap(), value).unwrap();
                }
                Change::Write
            })
            .await
            .unwrap();
        drop(first);
        let (writer, doc) = Writer::open(&dir, &w).await.unwrap();
        (doc, writer.opened().read_schema, temp)
    }

    fn read(doc: &Doc, key: &str) -> Value {
        (*doc.get::<Value>(&Key::parse(key).unwrap()).unwrap().unwrap()).clone()
    }

    fn saved(end: &str, met: bool) -> Value {
        json!({ "garden": { "id": "docs", "name": "Docs", "goal": "Keeps working", "endCondition": end, "endMet": met, "scarves": [] }, "roles": {} })
    }

    #[tokio::test]
    async fn a_garden_saved_with_a_flag_for_end_met_and_words_for_no_end_climbs_to_todays_shape() {
        let said = json!({ "why": "it shipped", "by": "person", "at": "2026-11-02T10:00:00Z" });
        let today = json!({ "garden": { "id": "live", "name": "Live", "goal": "g", "endCondition": "it ships", "endMet": said, "scarves": [] }, "roles": {} });

        let (doc, read_schema, _temp) = climbed(&[
            ("gardens/home", saved("It never ends", false)),
            ("gardens/blank", saved("  ", false)),
            ("gardens/odd", saved("search shipped", true)),
            ("gardens/live", today.clone()),
            ("gardens/broken", json!("not a garden")),
        ])
        .await;

        assert_eq!(read_schema, 1);
        let shape = |key: &str| {
            let kept = read(&doc, key);
            (kept["garden"]["endCondition"].clone(), kept["garden"]["endMet"].clone())
        };
        assert_eq!(shape("gardens/home"), (Value::Null, Value::Null));
        assert_eq!(shape("gardens/blank"), (Value::Null, Value::Null));
        assert_eq!(shape("gardens/odd"), (json!("search shipped"), Value::Null), "the flag said nothing of why, by whom or when");
        assert_eq!(read(&doc, "gardens/live"), today, "a garden already in today's shape changed");
        assert_eq!(read(&doc, "gardens/broken"), json!("not a garden"), "a part that is no garden is its owner's to refuse");
    }

    #[tokio::test]
    async fn a_tendy_kept_before_tendies_named_a_garden_climbs_into_home_and_one_that_names_its_garden_stays_there() {
        let (doc, _, _temp) = climbed(&[(
            "tendies",
            json!({ "old": { "scarf": "pantry", "stopped": null }, "new": { "scarf": "lander", "garden": "billing", "stopped": null } }),
        )])
        .await;

        let record = read(&doc, "tendies");
        assert_eq!(record["old"]["garden"], json!("home"));
        assert_eq!(record["new"]["garden"], json!("billing"));
    }

    #[tokio::test]
    async fn a_document_at_this_schema_climbs_no_rung_again() {
        let (first, _, temp) = climbed(&[("gardens/odd", saved("search shipped", true))]).await;
        drop(first);
        let w = World { files: World::real().files, ..World::fake().world };

        let (writer, again) = Writer::open(&temp.path().join("state"), &w).await.unwrap();

        assert_eq!(writer.opened().read_schema, SCHEMA);
        assert_eq!(again.revision().0, 2, "a commit and the climb, no more");
    }
}
