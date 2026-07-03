// tend_models.rs
//
// `tend_models` — list the models the local `pi` knows about, so the New-context
// modal can offer a model picker sourced from pi instead of a hardcoded list. We
// shell out to `pi --list-models` (which loads pi's providers AND its provider
// extensions, e.g. the ollama provider that registers `ollama/gemma4:latest`) and
// parse its fixed-width table into `{ provider, model, id }` rows.
//
// This is intentionally LOCAL, not transport-routed (like tend_ssh_hosts): the
// picker offers your own pi's known models, and the chosen id is just a string the
// session passes to `--model`. A remote context whose pi lacks the id fails at
// session-start, which is an acceptable edge for a local-first model picker.

use std::process::Command;

use serde_json::{json, Value};

use crate::tend_util::first_non_empty;

#[derive(Debug)]
pub struct ModelsError {
    pub code: String,
    pub message: String,
}

impl ModelsError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// Backend command entrypoint. Runs `pi --list-models` and returns
/// `{ "models": [{ "id": "provider/model", "provider", "model" }, ...] }`.
pub fn list_models(_request: &Value) -> Result<Value, ModelsError> {
    let pi = std::env::var("PI_TEND_PI").unwrap_or_else(|_| "pi".to_string());
    let pi = pi.trim();
    validate_executable(pi)?;

    let output = Command::new(pi)
        .arg("--list-models")
        .output()
        .map_err(|error| {
            ModelsError::new(
                "MODELS_LIST_FAILED",
                format!("could not run `{pi} --list-models`: {error}"),
            )
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail =
            first_non_empty(&[stderr.trim(), stdout.trim()]).unwrap_or("`pi --list-models` failed");
        return Err(ModelsError::new("MODELS_LIST_FAILED", detail));
    }

    // pi prints the model table to STDERR (stdout stays empty), so parse both
    // streams to stay robust across pi versions.
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{stdout}{stderr}");
    Ok(json!({ "models": parse_models_table(&combined) }))
}

/// Parse pi's whitespace-aligned model table. The first two columns are
/// `provider` and `model`; later columns (context/thinking/images) are ignored.
/// The header row (`provider model ...`) and blank lines are skipped.
fn parse_models_table(text: &str) -> Vec<Value> {
    let mut models = Vec::new();
    for line in text.lines() {
        let mut columns = line.split_whitespace();
        let (Some(provider), Some(model)) = (columns.next(), columns.next()) else {
            continue;
        };
        if provider == "provider" && model == "model" {
            continue;
        }
        models.push(json!({
            "id": format!("{provider}/{model}"),
            "provider": provider,
            "model": model,
        }));
    }
    models
}

/// Minimal guard: the pi command comes from an env override or the "pi" default,
/// so reject anything with path separators or shell metacharacters.
fn validate_executable(value: &str) -> Result<(), ModelsError> {
    if value.is_empty()
        || value.contains('/')
        || value.contains('\\')
        || value
            .chars()
            .any(|c| c.is_whitespace() || "\"'$`;|&<>".contains(c))
    {
        return Err(ModelsError::new(
            "INVALID_PI_COMMAND",
            format!("refusing to run an unsafe pi command: {value:?}"),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_provider_model_rows_and_skips_header() {
        let table = "\
provider      model                       context  max-out  thinking  images
anthropic     claude-sonnet-4-6           1M       64K      yes       yes
ollama        gemma4:latest               8.2K     4.1K     no        no
openai        gpt-5.4                     272K     128K     yes       yes
";
        let models = parse_models_table(table);
        let ids: Vec<&str> = models.iter().map(|m| m["id"].as_str().unwrap()).collect();
        assert_eq!(
            ids,
            vec![
                "anthropic/claude-sonnet-4-6",
                "ollama/gemma4:latest",
                "openai/gpt-5.4",
            ]
        );
        assert_eq!(models[1]["provider"], "ollama");
        assert_eq!(models[1]["model"], "gemma4:latest");
    }

    #[test]
    fn rejects_unsafe_pi_command() {
        assert!(validate_executable("pi").is_ok());
        assert!(validate_executable("/usr/local/bin/pi").is_err());
        assert!(validate_executable("pi; rm").is_err());
        assert!(validate_executable("").is_err());
    }
}
