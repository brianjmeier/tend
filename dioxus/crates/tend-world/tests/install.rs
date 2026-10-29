#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;

use tend_world::Install;

// traces: C3 not "any path, label or port shared with the TS app"
#[test]
fn the_rust_install_shares_no_path_label_or_port_with_the_ts_app() {
    let home = Path::new("/Users/someone");
    let install = Install::for_home(home);
    let ts_data = home.join("Library/Application Support/dev.michiadas.tend");
    assert_eq!(install.bundle_id.as_str(), "dev.tend");
    for path in [&install.data_dir, &install.socket] {
        assert!(path.starts_with(home), "{} is outside the home folder", path.display());
        assert!(!path.starts_with(&ts_data) && !path.starts_with(home.join(".config/tend")), "{} is the TS app's", path.display());
        assert!(!path.to_string_lossy().contains("michiadas"));
    }
    assert_ne!(install.socket, ts_data.join("tend.sock"));
    assert!(!install.launchd_label.contains("michiadas"), "{} is the TS app's label", install.launchd_label);
    assert_ne!(install.ports.gateway, 7420, "the TS app's phone gateway port");
}

#[test]
fn a_test_install_keeps_every_path_inside_its_folder_and_asks_for_free_ports() {
    let dir = Path::new("/tmp/one-test");
    let install = Install::under(dir);
    assert!(install.data_dir.starts_with(dir) && install.socket.starts_with(dir));
    assert_eq!(install.ports.gateway, 0);
    assert_ne!(install.launchd_label, Install::for_home(Path::new("/Users/someone")).launchd_label);
}
