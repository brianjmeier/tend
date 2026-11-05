//! The rungs: each takes a document from the schema before it to its own, by the bytes the shape
//! was stored as, so a part that does not read as that shape stays for its owner to refuse.

use std::collections::{BTreeMap, BTreeSet};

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

/// Who wears what: a record's garden and scarf.
fn worn_in(record: &Value) -> Option<(&str, &str)> {
    Some((record.get("garden")?.as_str()?, record.get("scarf")?.as_str()?))
}

/// Adds to `picks` each of `more` it lacks, in order.
fn pick_too<'a>(picks: Option<&mut Value>, more: impl IntoIterator<Item = &'a str>) {
    let Some(picks) = picks.and_then(Value::as_array_mut) else { return };
    for scarf in more.into_iter().collect::<BTreeSet<_>>() {
        if !picks.iter().any(|picked| picked.as_str() == Some(scarf)) {
            picks.push(json!(scarf));
        }
    }
}

/// Schema 4: a garden picks its own scarves, where it used to share every one Home picked. It goes
/// on picking what it relied on that for, what its roles are held in and what its sessions and code
/// Tendies wear now, and nothing else of Home's. A suggestion picks what its roles are held in.
pub(crate) fn gardens_pick_their_own(doc: &mut Doc) {
    let mut records: Vec<Value> = doc.keys("sessions/live").filter_map(|key| doc.get::<Value>(key).ok()?).map(|held| (*held).clone()).collect();
    let tendies = Key::parse("tendies").ok().and_then(|key| doc.get::<Value>(&key).ok()?);
    records.extend(tendies.iter().filter_map(|held| held.as_object()).flat_map(|tendies| tendies.values().cloned()));
    let mut worn: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (garden, scarf) in records.iter().filter_map(worn_in) {
        worn.entry(garden.to_owned()).or_default().push(scarf.to_owned());
    }
    edit(doc, "gardens", |kept| {
        let roles: Vec<String> =
            kept.get("roles").and_then(Value::as_object).into_iter().flatten().filter_map(|(_, role)| Some(role.get("scarf")?.as_str()?.to_owned())).collect();
        let Some(garden) = kept.get_mut("garden") else { return };
        let wearing = garden.get("id").and_then(Value::as_str).and_then(|id| worn.get(id)).cloned().unwrap_or_default();
        pick_too(garden.get_mut("scarves"), roles.iter().chain(&wearing).map(String::as_str));
    });
    edit(doc, "garden-suggestions", |waiting| {
        let Some(new) = waiting.get_mut("new") else { return };
        let roles: Vec<String> =
            new.get("roles").and_then(Value::as_object).into_iter().flatten().filter_map(|(_, scarf)| Some(scarf.as_str()?.to_owned())).collect();
        pick_too(new.get_mut("scarves"), roles.iter().map(String::as_str));
    });
}

/// A session's holdings lose the terminal pane: there is no Shell (Brian, 2026-11-03), so nothing
/// opens one or closes one, and a record that still named one would not read.
pub(crate) fn sessions_hold_no_pane(doc: &mut Doc) {
    for records in ["sessions/live", "sessions/archive"] {
        edit(doc, records, |record| {
            let Some(holdings) = record.get_mut("holdings").and_then(Value::as_array_mut) else { return };
            holdings.retain(|held| held.get("pane").is_none());
        });
    }
}

/// Schema 6: a garden keeps a colour, where it used to take one from its id, so two could share
/// it. Each but Home, which has no tile, takes the lowest no other holds, in id order.
pub(crate) fn gardens_keep_a_colour(doc: &mut Doc) {
    let kept: Vec<Key> = doc.keys("gardens").cloned().collect();
    let slot_of = |doc: &Doc, key: &Key| doc.get::<Value>(key).ok().flatten().and_then(|held| held.get("garden")?.get("slot")?.as_u64());
    let mut taken: BTreeSet<u64> = kept.iter().filter_map(|key| slot_of(doc, key)).collect();
    let bare: Vec<&Key> = kept.iter().filter(|key| key.as_str() != "gardens/home" && slot_of(doc, key).is_none()).collect();
    for key in bare {
        let Ok(Some(held)) = doc.get::<Value>(key) else { continue };
        let mut value = (*held).clone();
        let Some(garden) = value.get_mut("garden").and_then(Value::as_object_mut) else { continue };
        let free = (1..).find(|slot| !taken.contains(slot)).unwrap_or(u64::MAX);
        taken.insert(free);
        garden.insert("slot".to_owned(), json!(free));
        if let Err(error) = doc.put(key.clone(), value) {
            tracing::warn!(%key, %error, "a rung could not write a part back");
        }
    }
}

/// Schema 7: what a scarf keeps is found by looking in its garden and upwards, so the judging
/// scarf, which no garden picks, keeps Home's store, where it used to keep one of its own.
pub(crate) fn the_judging_store_is_homes(doc: &mut Doc) {
    let kept: Vec<Key> = doc.keys("stores/judging").cloned().collect();
    for key in kept {
        let Some(rest) = key.as_str().strip_prefix("stores/judging/") else { continue };
        let Ok(Some(held)) = doc.get::<Value>(&key) else { continue };
        let moved = Key::parse(&format!("stores/scarf/home/{rest}")).map_err(|error| error.to_string());
        match moved.and_then(|to| doc.put(to, (*held).clone()).map_err(|error| error.to_string())) {
            Ok(()) => doc.remove(&key),
            Err(error) => tracing::warn!(%key, %error, "a rung could not move a part"),
        }
    }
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
        let today = json!({ "garden": { "id": "live", "name": "Live", "goal": "g", "endCondition": "it ships", "endMet": said, "scarves": [], "slot": 7 }, "roles": {} });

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
            json!({ "old": { "scarf": "larder", "stopped": null }, "new": { "scarf": "lander", "garden": "billing", "stopped": null } }),
        )])
        .await;

        let record = read(&doc, "tendies");
        assert_eq!(record["old"]["garden"], json!("home"));
        assert_eq!(record["new"]["garden"], json!("billing"));
    }

    #[tokio::test]
    async fn a_garden_kept_when_it_shared_homes_scarves_climbs_to_pick_what_its_roles_and_tendies_wear_and_nothing_else() {
        let kept = |id: &str, scarves: Value, roles: Value| json!({ "garden": { "id": id, "name": id, "goal": "g", "endCondition": null, "endMet": null, "scarves": scarves }, "roles": roles });
        let (doc, _, _temp) = climbed(&[
            (
                "gardens/billing",
                kept("billing", json!(["coder"]), json!({ "mender": { "scarf": "mender", "holder": null }, "reader": { "scarf": "coder", "holder": null } })),
            ),
            ("gardens/quiet", kept("quiet", json!(["coder"]), json!({}))),
            ("gardens/broken", json!("not a garden")),
            ("sessions/live/s-1", json!({ "id": "s-1", "scarf": "steward", "garden": "billing" })),
            ("sessions/live/s-2", json!({ "id": "s-2", "scarf": "painter", "garden": "elsewhere" })),
            ("tendies", json!({ "lander": { "scarf": "lander", "garden": "billing", "stopped": null }, "old": { "scarf": "larder", "stopped": null } })),
            (
                "garden-suggestions/ops",
                json!({ "garden": "ops", "new": { "name": "Ops", "goal": "g", "scarves": ["coder"], "roles": { "tender": "tender", "reader": "coder" } } }),
            ),
        ])
        .await;

        assert_eq!(read(&doc, "gardens/billing")["garden"]["scarves"], json!(["coder", "lander", "mender", "steward"]));
        assert_eq!(read(&doc, "gardens/quiet")["garden"]["scarves"], json!(["coder"]), "it relied on nothing of Home's, so it keeps none");
        assert_eq!(read(&doc, "gardens/broken"), json!("not a garden"), "a part that is no garden is its owner's to refuse");
        assert_eq!(read(&doc, "garden-suggestions/ops")["new"]["scarves"], json!(["coder", "tender"]));
    }

    #[tokio::test]
    async fn a_session_kept_holding_a_pane_climbs_to_hold_everything_else_it_held() {
        let held = || json!({ "holdings": [{ "pane": "p-1" }, { "group": "4242@1793044763" }] });
        let (doc, _, _temp) =
            climbed(&[("sessions/live/s-1", held()), ("sessions/archive/s-2", held()), ("sessions/live/broken", json!("not a record"))]).await;

        assert_eq!(read(&doc, "sessions/live/s-1")["holdings"], json!([{ "group": "4242@1793044763" }]));
        assert_eq!(read(&doc, "sessions/archive/s-2")["holdings"], json!([{ "group": "4242@1793044763" }]));
        assert_eq!(read(&doc, "sessions/live/broken"), json!("not a record"), "a part that is no record is its owner's to refuse");
    }

    #[tokio::test]
    async fn gardens_kept_when_their_colour_came_from_their_id_climb_to_keep_distinct_ones_and_home_keeps_none() {
        let garden =
            |id: &str| json!({ "garden": { "id": id, "name": id, "goal": "works", "endCondition": null, "endMet": null, "scarves": [] }, "roles": {} });
        let mut docs = garden("docs");
        docs["garden"]["slot"] = json!(1);
        let (doc, _, _temp) = climbed(&[
            ("gardens/home", garden("home")),
            ("gardens/billing", garden("billing")),
            ("gardens/docs", docs),
            ("gardens/errands", garden("errands")),
        ])
        .await;

        let slot = |id: &str| read(&doc, &format!("gardens/{id}"))["garden"].get("slot").cloned();
        assert_eq!(slot("home"), None, "Home has no tile");
        assert_eq!(slot("docs"), Some(json!(1)), "a colour already kept stays");
        assert_eq!((slot("billing"), slot("errands")), (Some(json!(2)), Some(json!(3))));
    }

    #[tokio::test]
    async fn the_judging_scarfs_store_climbs_to_be_homes_and_other_stores_stay() {
        let (doc, _, _temp) = climbed(&[
            ("stores/judging/safety-gate/a1", json!({ "key": "reviewer:s-1", "value": "s-2" })),
            ("stores/scarf/billing/builder/b2", json!({ "key": "k", "value": 1 })),
        ])
        .await;

        assert_eq!(read(&doc, "stores/scarf/home/safety-gate/a1")["value"], json!("s-2"));
        assert_eq!(doc.keys("stores/judging").count(), 0);
        assert_eq!(read(&doc, "stores/scarf/billing/builder/b2")["value"], json!(1));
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
