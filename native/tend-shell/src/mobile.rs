//! The Tend mobile shell: one webview that opens the launcher page bundled
//! here, which then navigates itself to the Mac daemon's phone app. The shell
//! owns three native abilities: the camera reads the desktop's pairing QR;
//! iOS launch URLs select an already-enrolled machine route (a one-shot
//! handoff — durable route state remains in the webview); and the sealed
//! line (`line`, `proxy`): a local door on 127.0.0.1 that answers the
//! webview from an end-to-end sealed pipe to the Mac, so nothing between
//! the phone and the Mac reads a byte.

use tauri::{Manager, State};

#[cfg(target_os = "ios")]
use tauri::Emitter;

#[cfg(target_os = "ios")]
const OPENED_URL_EVENT: &str = "tend-opened-url";

#[derive(Default)]
struct OpenedUrl(std::sync::Mutex<Option<String>>);

impl OpenedUrl {
    #[cfg(any(target_os = "ios", test))]
    fn replace(&self, url: String) {
        if let Ok(mut opened) = self.0.lock() {
            *opened = Some(url);
        }
    }

    fn take(&self) -> Option<String> {
        self.0.lock().ok()?.take()
    }
}

#[tauri::command]
fn take_opened_url(opened: State<'_, OpenedUrl>) -> Option<String> {
    opened.take()
}

#[derive(Default)]
struct PairingReturn(std::sync::Mutex<Option<tauri::Url>>);

impl PairingReturn {
    fn remember(&self, current: tauri::Url) -> Result<(), String> {
        *self.0.lock().map_err(|error| error.to_string())? = Some(current);
        Ok(())
    }

    fn target(&self) -> Result<tauri::Url, String> {
        self.0
            .lock()
            .map_err(|error| error.to_string())?
            .clone()
            .ok_or_else(|| "There is no connection to return to.".to_owned())
    }
}

#[derive(Default)]
struct PairingOrigins(std::sync::Mutex<std::collections::HashSet<String>>);

fn connection_origin(address: &str) -> Result<String, String> {
    let url: tauri::Url = address
        .parse()
        .map_err(|_| "The connection address is invalid.".to_owned())?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url
            .host_str()
            .is_none_or(|host| host.contains(['*', '(', ')', '{', '}', '\\']))
    {
        return Err("The connection must have an exact HTTP or HTTPS origin.".to_owned());
    }
    Ok(url.origin().ascii_serialization())
}

fn connection_capability(origin: &str) -> tauri::ipc::CapabilityBuilder {
    tauri::ipc::CapabilityBuilder::new("pairing-selected-connection")
        .remote(format!("{origin}/*"))
        .local(false)
        .window("main")
        .permission("pairing:allow-open-scanner")
}

/// Only the bundled launcher can grant its selected page a way back to the scanner.
#[tauri::command]
fn allow_connection(
    app: tauri::AppHandle,
    origins: State<'_, PairingOrigins>,
    address: String,
) -> Result<(), String> {
    let origin = connection_origin(&address)?;
    let mut allowed = origins.0.lock().map_err(|error| error.to_string())?;
    if !allowed.contains(&origin) {
        app.add_capability(connection_capability(&origin))
            .map_err(|error| error.to_string())?;
        allowed.insert(origin);
    }
    Ok(())
}

fn scanner_url(android: bool) -> tauri::Url {
    // The mobile overlays use Tauri's bundled origin (useHttpsScheme is false).
    let address = if android {
        "http://tauri.localhost/index.html?scan=1"
    } else {
        "tauri://localhost/index.html?scan=1"
    };
    address.parse().expect("the bundled scanner URL is valid")
}

/// Neither handoff accepts an arbitrary URL from the served page. Returning keeps
/// the exact loopback port because the device credential belongs to that origin.
#[tauri::command]
fn open_scanner(
    window: tauri::WebviewWindow,
    returning: State<'_, PairingReturn>,
) -> Result<(), String> {
    returning.remember(window.url().map_err(|error| error.to_string())?)?;
    window
        .navigate(scanner_url(cfg!(target_os = "android")))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn return_to_connection(
    window: tauri::WebviewWindow,
    returning: State<'_, PairingReturn>,
) -> Result<(), String> {
    window
        .navigate(returning.target()?)
        .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    /* One handler carries every command: a second `invoke_handler` would
    replace the first, not add to it. */
    let builder = tauri::Builder::default()
        .manage(crate::connection::Held::default())
        .manage(OpenedUrl::default())
        .manage(PairingReturn::default())
        .manage(PairingOrigins::default())
        .invoke_handler(tauri::generate_handler![
            crate::connection::open_line,
            crate::connection::line_alive,
            crate::connection::close_line,
            take_opened_url
        ])
        .plugin(
            tauri::plugin::Builder::<_, ()>::new("pairing")
                .invoke_handler(tauri::generate_handler![
                    open_scanner,
                    return_to_connection,
                    allow_connection
                ])
                .build(),
        );
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    let app = builder
        .build(tauri::generate_context!())
        .expect("the Tend mobile shell could not start");
    #[cfg(target_os = "ios")]
    app.run(|app, event| {
        if let tauri::RunEvent::Opened { urls } = event {
            if let Some(url) = urls.into_iter().next() {
                let url = url.to_string();
                app.state::<OpenedUrl>().replace(url.clone());
                let _ = app.emit(OPENED_URL_EVENT, url);
            }
        }
    });
    #[cfg(not(target_os = "ios"))]
    app.run(|_, _| {});
}

#[cfg(test)]
mod tests {
    use super::{connection_capability, connection_origin, scanner_url, OpenedUrl, PairingReturn};

    fn pairing_authority() -> tauri::ipc::RuntimeAuthority {
        use std::collections::BTreeMap;
        use tauri::utils::{
            acl::{capability::Capability, resolved::Resolved},
            platform::Target,
        };
        let manifests = serde_json::from_str(include_str!(concat!(
            env!("OUT_DIR"),
            "/acl-manifests.json"
        )))
        .unwrap();
        let mut capabilities: BTreeMap<String, Capability> =
            serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/capabilities.json")))
                .unwrap();
        // The scanner plugin is mobile-only; this desktop-hosted test exercises the handoff ACL.
        capabilities.remove("scanner");
        let resolved = Resolved::resolve(&manifests, capabilities, Target::Ios).unwrap();
        assert!(
            !resolved.has_app_acl,
            "pairing must not change the desktop application command policy"
        );
        tauri::ipc::RuntimeAuthority::new(manifests, resolved)
    }

    #[test]
    fn only_selected_connection_origins_can_reach_the_camera_handoff() {
        use tauri::ipc::Origin;
        let mut authority = pairing_authority();
        for address in [
            "https://tend-relay.tend-relay.workers.dev/h/selected/#pair=ABCD-EFGH",
            "http://127.0.0.1:41873/",
            "http://192.168.0.2:7420/",
            "https://custom.example:9443/h/selected/",
        ] {
            let remote = Origin::Remote {
                url: address.parse().unwrap(),
            };
            assert!(
                authority
                    .resolve_access("plugin:pairing|open_scanner", "main", "main", &remote)
                    .is_none(),
                "unselected {address}"
            );
            authority
                .add_capability(connection_capability(&connection_origin(address).unwrap()))
                .unwrap();
            assert!(
                authority
                    .resolve_access("plugin:pairing|open_scanner", "main", "main", &remote)
                    .is_some(),
                "selected {address}"
            );
            for command in [
                "plugin:barcode-scanner|scan",
                "plugin:pairing|return_to_connection",
                "plugin:pairing|allow_connection",
                "native_read_file",
                "open_line",
            ] {
                assert!(
                    authority
                        .resolve_access(command, "main", "main", &remote)
                        .is_none(),
                    "{command} on {address}"
                );
            }
        }
        for address in [
            "https://example.com/",
            "http://127.0.0.1:41874/",
            "https://tend-relay.tend-relay.workers.dev.example.com/",
            "http://192.168.0.3:7420/",
        ] {
            assert!(
                authority
                    .resolve_access(
                        "plugin:pairing|open_scanner",
                        "main",
                        "main",
                        &Origin::Remote {
                            url: address.parse().unwrap()
                        }
                    )
                    .is_none(),
                "{address}"
            );
        }
        for command in [
            "plugin:pairing|allow_connection",
            "plugin:pairing|return_to_connection",
        ] {
            assert!(
                authority
                    .resolve_access(command, "main", "main", &Origin::Local)
                    .is_some(),
                "{command}"
            );
        }
    }

    #[test]
    fn selected_origins_cannot_contain_credentials_or_pattern_wildcards() {
        assert_eq!(
            connection_origin("https://example.com:9443/path#pair=CODE").unwrap(),
            "https://example.com:9443"
        );
        for address in [
            "file:///tmp/anything",
            "tauri://localhost/",
            "https://user:password@example.com/",
            "https://*.example.com/",
            "https://{any}.example.com/",
            "invalid",
        ] {
            assert!(connection_origin(address).is_err(), "{address}");
        }
    }

    #[test]
    fn camera_handoff_uses_the_bundled_mobile_origin() {
        assert_eq!(
            scanner_url(false).as_str(),
            "tauri://localhost/index.html?scan=1"
        );
        assert_eq!(
            scanner_url(true).as_str(),
            "http://tauri.localhost/index.html?scan=1"
        );
    }

    #[test]
    fn cancelling_returns_to_the_exact_credential_origin() {
        let returning = PairingReturn::default();
        assert!(returning.target().is_err());
        let original = "http://127.0.0.1:41873/?reading=work#session=one";
        returning.remember(original.parse().unwrap()).unwrap();
        assert_eq!(returning.target().unwrap().as_str(), original);
        assert_eq!(returning.target().unwrap().port(), Some(41873));
    }

    #[test]
    fn an_opened_url_is_consumed_once() {
        let opened = OpenedUrl::default();
        opened.replace("tend://open?url=machine".to_owned());
        assert_eq!(opened.take().as_deref(), Some("tend://open?url=machine"));
        assert_eq!(opened.take(), None);
    }
}
