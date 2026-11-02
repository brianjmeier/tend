//! Whether each tool's declared input schema and the type its call decodes say the same thing: an
//! agent writes its call from the schema alone, so a field the schema leaves out or types wrong is
//! one it sends wrong, and the call is refused.

use serde::de::{self, DeserializeOwned, Deserializer, Visitor};
use serde_json::{Map, Value, json};

use crate::Toolset;

/// The type a tool's call decodes its input as, checked against the tool's schema by
/// `input_mismatches`.
pub struct Input {
    decode: fn(&Value) -> Result<(), String>,
    fields: Option<&'static [&'static str]>,
}

fn decode<T: DeserializeOwned>(input: &Value) -> Result<(), String> {
    T::deserialize(input).map(drop).map_err(|error| error.to_string())
}

/// The fields `T` decodes from an object, or none when `T` is no plain struct (an enum, a map).
fn fields_of<T: DeserializeOwned>() -> Option<&'static [&'static str]> {
    let mut fields = Fields(None);
    let _ = T::deserialize(&mut fields);
    fields.0
}

/// A deserializer that only reads the field names a struct asks it for.
struct Fields(Option<&'static [&'static str]>);

impl<'de> Deserializer<'de> for &mut Fields {
    type Error = de::value::Error;

    fn deserialize_any<V: Visitor<'de>>(self, _visitor: V) -> Result<V::Value, Self::Error> {
        Err(de::Error::custom("no plain struct"))
    }

    fn deserialize_struct<V: Visitor<'de>>(self, _name: &'static str, fields: &'static [&'static str], _visitor: V) -> Result<V::Value, Self::Error> {
        self.0 = Some(fields);
        Err(de::Error::custom("its fields are read"))
    }

    serde::forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string bytes byte_buf option unit unit_struct
        newtype_struct seq tuple tuple_struct map enum identifier ignored_any
    }
}

/// A tool whose call decodes its input as `T`.
pub fn input<T: DeserializeOwned>() -> Input {
    Input { decode: decode::<T>, fields: fields_of::<T>() }
}

/// A tool whose call reads no input: its schema names no property.
pub fn no_input() -> Input {
    Input { decode: |_| Ok(()), fields: Some(&[]) }
}

/// Every way a tool of `toolset` declares an input other than the one `inputs` says it decodes,
/// each naming the tool and the field.
///
/// The top level's property names are checked against the struct's fields both ways. Below it, a
/// field the schema leaves out shows only when the struct requires it, and a property the struct
/// has no field for only when it denies unknown fields. Every property is then sampled as its
/// schema types it (each enum value, each listed type and each `oneOf` branch in turn; an untyped
/// property as any value; a string as its first `examples` entry, a timestamp for `date-time`, else
/// `"x"`), and each property is left out in turn: a sample must decode exactly when it leaves out
/// no required property.
pub fn input_mismatches(toolset: &Toolset, inputs: &[(&str, Input)]) -> Vec<String> {
    let mut found = Vec::new();
    for tool in &toolset.tools {
        let id = tool.id();
        match inputs.iter().find(|(named, _)| *named == id.as_str()) {
            Some((_, input)) => found.extend(mismatches(&tool.input().0, input).into_iter().map(|why| format!("{id}: {why}"))),
            None => found.push(format!("{id}: no input is checked against its schema")),
        }
    }
    for (named, _) in inputs {
        if !toolset.tools.iter().any(|tool| tool.id().as_str() == *named) {
            found.push(format!("{named}: no tool of the toolset has this id"));
        }
    }
    found
}

fn mismatches(schema: &Value, input: &Input) -> Vec<String> {
    let mut found = Vec::new();
    if let Some(fields) = input.fields {
        let properties: Vec<&str> = schema["properties"].as_object().map(|each| each.keys().map(String::as_str).collect()).unwrap_or_default();
        found.extend(fields.iter().filter(|field| !properties.contains(field)).map(|field| format!("the schema lacks the field `{field}`")));
        found.extend(
            properties.iter().filter(|named| !fields.contains(named)).map(|named| format!("the schema names `{named}`, which the input has no field for")),
        );
    }
    let (every, cases) = sample(schema, "input");
    if let Err(why) = (input.decode)(&every) {
        found.push(format!("every property as the schema types it does not decode: {why} (sent {every})"));
        return found;
    }
    for case in cases {
        match ((input.decode)(&case.value), case.decodes) {
            (Err(why), true) => found.push(format!("{} does not decode: {why}", case.what)),
            (Ok(()), false) => found.push(format!("{} still decodes, but the schema requires it", case.what)),
            _ => {}
        }
    }
    found
}

/// One sample of an input and whether its schema says it decodes.
struct Case {
    value: Value,
    decodes: bool,
    what: String,
}

/// The shapes a schema allows, one per sub-schema: each `oneOf` or `anyOf` branch, enum value or
/// listed type, and any value at all for a schema that declares none.
fn shapes(schema: &Value) -> Vec<Value> {
    if let Some(branches) = schema.get("oneOf").or_else(|| schema.get("anyOf")).and_then(Value::as_array) {
        return branches.iter().flat_map(shapes).collect();
    }
    if let Some(values) = schema.get("enum").and_then(Value::as_array) {
        return values.iter().map(|value| json!({ "const": value })).collect();
    }
    match schema.get("type") {
        Some(Value::Array(types)) => types
            .iter()
            .map(|each| {
                let mut one = schema.clone();
                one["type"] = each.clone();
                one
            })
            .collect(),
        Some(_) => vec![schema.clone()],
        None if schema.get("properties").is_some() => vec![schema.clone()],
        None => [json!("x"), json!(1), json!(true), Value::Null, json!({}), json!([])].into_iter().map(|value| json!({ "const": value })).collect(),
    }
}

fn named(shape: &Value) -> String {
    match (shape.get("const"), shape.get("type")) {
        (Some(value), _) => value.to_string(),
        (None, Some(Value::String(kind))) => kind.clone(),
        _ => "its next branch".to_owned(),
    }
}

/// A sample of every property `schema` declares, and the cases that vary it one place at a time.
fn sample(schema: &Value, at: &str) -> (Value, Vec<Case>) {
    let mut shapes = shapes(schema).into_iter();
    let (first, mut cases) = shapes.next().map_or((Value::Null, Vec::new()), |shape| sample_shape(&shape, at));
    for shape in shapes {
        let (value, more) = sample_shape(&shape, at);
        cases.push(Case { value, decodes: true, what: format!("{at} as {}", named(&shape)) });
        cases.extend(more);
    }
    (first, cases)
}

fn sample_shape(shape: &Value, at: &str) -> (Value, Vec<Case>) {
    if let Some(value) = shape.get("const") {
        return (value.clone(), Vec::new());
    }
    if let Some(properties) = shape.get("properties").and_then(Value::as_object) {
        let required: Vec<&str> = shape["required"].as_array().map(|each| each.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        let sampled: Vec<(&String, (Value, Vec<Case>))> = properties.iter().map(|(name, property)| (name, sample(property, &format!("{at}.{name}")))).collect();
        let every: Map<String, Value> = sampled.iter().map(|(name, (value, _))| ((*name).clone(), value.clone())).collect();
        let mut cases = Vec::new();
        for (name, (_, varied)) in sampled {
            for case in varied {
                let mut value = every.clone();
                value.insert(name.clone(), case.value);
                cases.push(Case { value: Value::Object(value), ..case });
            }
            let mut left = every.clone();
            left.remove(name);
            cases.push(Case { value: Value::Object(left), decodes: !required.contains(&name.as_str()), what: format!("{at}.{name} left out") });
        }
        return (Value::Object(every), cases);
    }
    if let Some(items) = shape.get("items") {
        let (one, cases) = sample(items, &format!("{at}[]"));
        return (json!([one]), cases.into_iter().map(|case| Case { value: json!([case.value]), ..case }).collect());
    }
    let value = match shape["type"].as_str() {
        Some("object") => json!({}),
        Some("array") => json!([]),
        Some("string") => match (shape["examples"].get(0), shape["format"].as_str()) {
            (Some(example), _) => example.clone(),
            (None, Some("date-time")) => json!("2026-01-02T03:04:05Z"),
            (None, _) => json!("x"),
        },
        Some("integer") => json!(1),
        Some("number") => json!(1.5),
        Some("boolean") => json!(true),
        _ => Value::Null,
    };
    (value, Vec::new())
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use serde::Deserialize;
    use serde_json::{Value, json};

    use super::{input, input_mismatches, no_input};
    use crate::{Answer, BoxFuture, Cx, Schema, Tool, ToolId, Toolset, ToolsetId};

    struct Declared(Value);

    impl Tool for Declared {
        fn id(&self) -> ToolId {
            ToolId::from_static("probe.tool")
        }

        fn input(&self) -> Schema {
            Schema(self.0.clone())
        }

        fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
            unreachable!("the check never calls a tool")
        }
    }

    fn declaring(schema: Value) -> Toolset {
        Toolset { id: ToolsetId::from_static("probe"), tools: vec![Arc::new(Declared(schema))], settings: Vec::new(), secrets: Vec::new() }
    }

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    #[allow(dead_code)]
    struct Cites {
        session: String,
        quote: String,
    }

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    #[allow(dead_code)]
    struct Verdict {
        check: String,
        allow: bool,
        #[serde(default)]
        cites: Option<Cites>,
    }

    fn verdict(properties: Value, required: Value) -> Toolset {
        declaring(json!({ "type": "object", "properties": properties, "required": required, "additionalProperties": false }))
    }

    fn cites() -> Value {
        json!({ "type": "object", "properties": { "session": { "type": "string" }, "quote": { "type": "string" } }, "required": ["session", "quote"] })
    }

    // traces: C5 test "every tool's input schema names each field its call decodes"
    #[test]
    fn a_schema_that_declares_every_field_as_its_input_decodes_it_matches() {
        let toolset = verdict(json!({ "check": { "type": "string" }, "allow": { "type": "boolean" }, "cites": cites() }), json!(["check", "allow"]));

        assert_eq!(input_mismatches(&toolset, &[("probe.tool", input::<Verdict>())]), Vec::<String>::new());
    }

    #[test]
    fn a_field_the_schema_leaves_out_is_named_even_when_it_is_optional() {
        let toolset = verdict(json!({ "check": { "type": "string" }, "allow": { "type": "boolean" } }), json!(["check", "allow"]));

        assert_eq!(input_mismatches(&toolset, &[("probe.tool", input::<Verdict>())]), vec!["probe.tool: the schema lacks the field `cites`".to_owned()]);
    }

    #[test]
    fn a_property_the_input_has_no_field_for_is_named() {
        let toolset = verdict(
            json!({ "check": { "type": "string" }, "allow": { "type": "boolean" }, "cites": cites(), "extra": { "type": "string" } }),
            json!(["check", "allow"]),
        );

        let found = input_mismatches(&toolset, &[("probe.tool", input::<Verdict>())]);

        assert_eq!(found.first().map(String::as_str), Some("probe.tool: the schema names `extra`, which the input has no field for"));
    }

    #[test]
    fn a_field_typed_otherwise_than_it_decodes_is_named() {
        let toolset =
            verdict(json!({ "check": { "type": "string" }, "allow": { "type": "boolean" }, "cites": { "type": "string" } }), json!(["check", "allow"]));

        let found = input_mismatches(&toolset, &[("probe.tool", input::<Verdict>())]);

        assert_eq!(found.len(), 1, "{found:?}");
        assert!(found[0].starts_with("probe.tool: every property as the schema types it does not decode: invalid type: string"), "{found:?}");
    }

    #[test]
    fn a_nested_property_typed_otherwise_than_it_decodes_is_named() {
        let nested =
            json!({ "type": "object", "properties": { "session": { "type": "string" }, "quote": { "type": "integer" } }, "required": ["session", "quote"] });
        let toolset = verdict(json!({ "check": { "type": "string" }, "allow": { "type": "boolean" }, "cites": nested }), json!(["check", "allow"]));

        let found = input_mismatches(&toolset, &[("probe.tool", input::<Verdict>())]);

        assert_eq!(found.len(), 1, "{found:?}");
        assert!(found[0].contains("invalid type: integer"), "{found:?}");
    }

    #[test]
    fn required_ness_is_named_both_ways() {
        let toolset = verdict(json!({ "check": { "type": "string" }, "allow": { "type": "boolean" }, "cites": cites() }), json!(["check", "cites"]));

        assert_eq!(
            input_mismatches(&toolset, &[("probe.tool", input::<Verdict>())]),
            vec![
                "probe.tool: input.allow left out does not decode: missing field `allow`".to_owned(),
                "probe.tool: input.cites left out still decodes, but the schema requires it".to_owned(),
            ]
        );
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    #[allow(dead_code)]
    enum How {
        Squash,
        Merge,
    }

    #[derive(Deserialize)]
    #[allow(dead_code)]
    struct Merging {
        how: How,
        lease: Option<String>,
    }

    #[test]
    fn every_enum_value_and_every_listed_type_must_decode() {
        let toolset = declaring(json!({
            "type": "object",
            "properties": { "how": { "enum": ["squash", "merge", "rebase"] }, "lease": { "type": ["string", "null", "integer"] } },
            "required": ["how"],
        }));

        let found = input_mismatches(&toolset, &[("probe.tool", input::<Merging>())]);

        assert_eq!(found.len(), 2, "{found:?}");
        assert!(found[0].starts_with("probe.tool: input.how as \"rebase\" does not decode: unknown variant `rebase`"), "{found:?}");
        assert!(found[1].starts_with("probe.tool: input.lease as integer does not decode: invalid type: integer"), "{found:?}");
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    #[allow(dead_code)]
    enum Wait {
        Blocks,
        Assumption(String),
    }

    #[derive(Deserialize)]
    #[allow(dead_code)]
    struct Waiting {
        wait: Wait,
    }

    #[test]
    fn each_branch_of_a_one_of_is_sampled_as_its_own_schema_types_it() {
        let assumption = json!({ "type": "object", "properties": { "assumption": { "type": "string" } }, "required": ["assumption"] });
        let toolset = declaring(json!({ "type": "object", "properties": { "wait": { "oneOf": [{ "enum": ["blocks"] }, assumption] } }, "required": ["wait"] }));

        assert_eq!(input_mismatches(&toolset, &[("probe.tool", input::<Waiting>())]), Vec::<String>::new());
    }

    #[test]
    fn a_property_that_declares_no_type_must_take_any_value() {
        let toolset = declaring(json!({ "type": "object", "properties": { "how": {}, "lease": { "type": "string" } }, "required": ["how"] }));

        let found = input_mismatches(&toolset, &[("probe.tool", input::<Merging>())]);

        assert!(found.first().is_some_and(|first| first.starts_with("probe.tool: every property as the schema types it does not decode")), "{found:?}");
    }

    #[test]
    fn a_tool_with_no_input_declares_no_property() {
        let toolset = declaring(json!({ "type": "object", "properties": { "lease": { "type": "string" } } }));

        assert_eq!(
            input_mismatches(&toolset, &[("probe.tool", no_input())]),
            vec!["probe.tool: the schema names `lease`, which the input has no field for".to_owned()]
        );
    }

    #[test]
    fn a_tool_left_unchecked_and_an_input_for_no_tool_are_named() {
        let toolset = declaring(json!({ "type": "object" }));

        assert_eq!(
            input_mismatches(&toolset, &[("probe.other", no_input())]),
            vec!["probe.tool: no input is checked against its schema".to_owned(), "probe.other: no tool of the toolset has this id".to_owned()]
        );
    }
}
