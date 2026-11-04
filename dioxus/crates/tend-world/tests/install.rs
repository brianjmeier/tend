#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use tend_world::{Build, Install, Placement};

const HOME: &str = "/Users/someone";

/// Fails when `install` shares a folder, socket, label or port with the TS app (`dev.michiadas.tend`).
fn shares_nothing_with_the_ts_app(install: &Install) {
    let home = Path::new(HOME);
    let ts_data = home.join("Library/Application Support/dev.michiadas.tend");
    for path in [&install.data_dir, &install.socket, &install.state_dir(), &install.app_credential()] {
        assert!(path.starts_with(home), "{} is outside the home folder", path.display());
        assert!(!path.starts_with(&ts_data) && !path.starts_with(home.join(".config/tend")), "{} is the TS app's", path.display());
        assert!(!path.to_string_lossy().contains("michiadas"));
    }
    assert_ne!(install.socket, ts_data.join("tend.sock"));
    assert!(!install.launchd_label.contains("michiadas"), "{} is the TS app's label", install.launchd_label);
    assert_ne!(install.ports.gateway, 7420, "the TS app's phone gateway port");
}

/// Fails when `a` and `b` share a folder (one inside the other), a socket, a port or a label.
fn apart(a: &Install, b: &Install) {
    for (x, y) in [(&a.data_dir, &b.data_dir), (&a.state_dir(), &b.state_dir()), (&a.app_credential(), &b.app_credential())] {
        assert!(!x.starts_with(y) && !y.starts_with(x), "{} and {}", x.display(), y.display());
    }
    assert_ne!(a.socket, b.socket);
    assert_ne!(a.ports, b.ports);
    assert_ne!(a.launchd_label, b.launchd_label);
}

// traces: C3 not "any path, label or port shared with the TS app"
#[test]
fn the_rust_install_shares_no_path_label_or_port_with_the_ts_app() {
    let install = Install::for_home(Path::new(HOME));

    assert_eq!(install.bundle_id.as_str(), "dev.tend");
    shares_nothing_with_the_ts_app(&install);
}

// traces: C3 keep "The install names a worktree root with no dot-folder below the home folder, so D15 takes it on every platform"
#[test]
fn every_install_names_its_own_worktree_root_with_no_dot_folder_below_the_home_folder() {
    let home = Path::new(HOME);
    let (installed, checkout) = (Install::for_home(home), Install::for_checkout(home, Path::new("/Users/someone/dev/tend")));

    for install in [&installed, &checkout] {
        let below = install.worktrees.strip_prefix(home).unwrap();
        assert!(!below.components().any(|part| part.as_os_str().to_string_lossy().starts_with('.')), "{} has a dot-folder", install.worktrees.display());
    }
    assert_ne!(installed.worktrees, checkout.worktrees, "two installs share a worktree root");
    assert!(Install::under(Path::new("/tmp/one-test")).worktrees.starts_with("/tmp/one-test"));
}

#[test]
fn a_test_install_keeps_every_path_inside_its_folder_and_asks_for_free_ports() {
    let dir = Path::new("/tmp/one-test");
    let install = Install::under(dir);
    for path in [&install.data_dir, &install.socket, &install.state_dir(), &install.app_credential()] {
        assert!(path.starts_with(dir), "{} is outside the test's folder", path.display());
    }
    assert_eq!(install.ports.gateway, 0);
    assert_ne!(install.launchd_label, Install::for_home(Path::new(HOME)).launchd_label);
}

// traces: C3 keep "A development build derives its Install from its checkout"
#[test]
fn a_checkout_derives_the_same_install_on_every_build_and_it_shares_nothing_with_either_installed_app() {
    let (home, checkout) = (Path::new(HOME), Path::new("/Users/someone/dev/tend"));

    let built = Install::for_checkout(home, checkout);

    assert_eq!(built, Install::for_checkout(home, checkout), "a rebuild of the same checkout finds its own data again");
    apart(&built, &Install::for_home(home));
    shares_nothing_with_the_ts_app(&built);
}

// traces: C3 test "Two Installs derived from two checkout paths share no directory, socket, port or launchd label"
#[test]
fn two_checkouts_derive_installs_that_share_nothing_with_each_other_or_with_the_installed_app() {
    let home = Path::new(HOME);
    let main = Install::for_checkout(home, Path::new("/Users/someone/dev/tend"));
    let worktree = Install::for_checkout(home, Path::new("/Users/someone/dev/tend/.claude/worktrees/quiet-heron"));
    let installed = Install::for_home(home);

    apart(&main, &worktree);
    apart(&main, &installed);
    apart(&worktree, &installed);
}

// traces: C3 keep "A development build derives its Install from its checkout"
#[test]
fn each_placement_names_its_install_and_the_arguments_that_place_a_daemon_there() {
    let (home, checkout, under) = (Path::new(HOME), Path::new("/Users/someone/dev/tend"), Path::new("/tmp/a"));

    assert_eq!(Placement::Checkout(checkout.to_path_buf()).install(home), Install::for_checkout(home, checkout));
    assert_eq!(Placement::Checkout(checkout.to_path_buf()).args(), ["--checkout", "/Users/someone/dev/tend"]);
    assert_eq!(Placement::Under(under.to_path_buf()).install(home), Install::under(under));
    assert_eq!(Placement::Under(under.to_path_buf()).args(), ["--under", "/tmp/a"]);
    assert_eq!(Placement::Home.install(home), Install::for_home(home));
    assert!(Placement::Home.args().is_empty());
}

#[test]
fn a_build_with_no_update_feed_compiled_in_is_a_development_build_of_the_checkout_it_was_built_in() {
    let Build::Checkout(checkout) = Build::this() else { panic!("a test build compiles in no update feed") };

    assert_eq!(checkout.join("dioxus/crates/tend-world"), PathBuf::from(env!("CARGO_MANIFEST_DIR")));
}
