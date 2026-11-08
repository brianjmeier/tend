#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use futures::executor::block_on;
use tend_world::{Build, Bytes, Configured, FakeWorld, Install, MachineId, Placement};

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

    let fake = FakeWorld::new();
    let configured = Configured { repo: None, folder: PathBuf::from("/Users/someone/Tend data"), machine: MachineId::parse("devbox").unwrap() };
    let resolve = |placement: Placement| block_on(placement.resolve(home, fake.world.files.as_ref())).unwrap();

    assert_eq!(resolve(Placement::Checkout(checkout.to_path_buf())), (Install::for_checkout(home, checkout), MachineId::local()));
    assert_eq!(resolve(Placement::Under(under.to_path_buf())), (Install::under(under), MachineId::local()));
    assert!(block_on(fake.world.files.read(&Configured::file(home))).is_err(), "a development install wrote the person's install file");
    block_on(configured.write(fake.world.files.as_ref(), home)).unwrap();
    assert_eq!(resolve(Placement::Home), (Install::configured(home, &configured), MachineId::parse("devbox").unwrap()));
    assert_eq!(Placement::Checkout(checkout.to_path_buf()).args(), ["--checkout", "/Users/someone/dev/tend"]);
    assert_eq!(Placement::Under(under.to_path_buf()).args(), ["--under", "/tmp/a"]);
    assert!(Placement::Home.args().is_empty());
}

// traces: C3 keep "The person's install is the one the install file names, wherever the app is opened from"
#[test]
fn with_no_install_file_the_defaults_are_written_down_and_are_the_persons_install() {
    let fake = FakeWorld::new();
    let home = Path::new(HOME);

    let configured = block_on(Configured::read(fake.world.files.as_ref(), home)).unwrap();

    assert_eq!(configured, Configured::defaults(home));
    assert_eq!(configured.repo, None);
    assert_eq!(configured.machine.as_str(), "local");
    assert_eq!(Install::configured(home, &configured), Install::for_home(home));
    let file = Configured::file(home);
    assert_eq!(file, Install::for_home(home).data_dir.join("install.json"));
    assert!(!file.starts_with(home.join(".config/tend")));
    let written = block_on(fake.world.files.read(&file)).unwrap();
    let value: serde_json::Value = serde_json::from_slice(&written).unwrap();
    assert_eq!(value, serde_json::json!({ "repo": null, "folder": Install::for_home(home).data_dir, "machine": "local" }));
}

// traces: C3 keep "The person's install is the one the install file names, wherever the app is opened from"
#[test]
fn the_install_file_names_the_data_folder_repository_and_machine_and_a_change_is_read_back() {
    let fake = FakeWorld::new();
    let home = Path::new(HOME);
    let chosen = Configured {
        repo: Some(PathBuf::from("/Users/someone/dev/tend")),
        folder: PathBuf::from("/Volumes/Work/Tend data"),
        machine: MachineId::parse("devbox").unwrap(),
    };

    block_on(chosen.write(fake.world.files.as_ref(), home)).unwrap();
    let read = block_on(Configured::read(fake.world.files.as_ref(), home)).unwrap();
    let install = Install::configured(home, &read);

    assert_eq!(read, chosen);
    assert_eq!(install.data_dir, PathBuf::from("/Volumes/Work/Tend data"));
    assert!(install.socket.starts_with(&install.data_dir) && install.state_dir().starts_with(&install.data_dir));
    assert!(install.worktrees.starts_with(&install.data_dir), "{}", install.worktrees.display());
    let person = Install::for_home(home);
    assert_eq!((install.bundle_id, install.launchd_label, install.ports), (person.bundle_id, person.launchd_label, person.ports));
}

// traces: C3 keep "The person's install is the one the install file names, wherever the app is opened from"
#[test]
fn an_install_file_that_does_not_read_is_refused_naming_it_and_never_read_as_the_defaults() {
    let fake = FakeWorld::new();
    let home = Path::new(HOME);
    let file = Configured::file(home);
    let kept = Bytes::from_static(br#"{ "folder": 7 }"#);
    block_on(fake.world.files.create_dir_all(file.parent().unwrap())).unwrap();
    block_on(fake.world.files.write_atomic(&file, kept.clone())).unwrap();

    let refused = block_on(Configured::read(fake.world.files.as_ref(), home)).unwrap_err();

    assert!(refused.contains(&file.display().to_string()), "{refused}");
    assert_eq!(block_on(fake.world.files.read(&file)).unwrap(), kept, "the person's file was overwritten");
}

#[test]
fn a_build_with_no_update_feed_compiled_in_is_a_development_build_of_the_checkout_it_was_built_in() {
    let Build::Checkout(checkout) = Build::this() else { panic!("a test build compiles in no update feed") };

    assert_eq!(checkout.join("dioxus/crates/tend-world"), PathBuf::from(env!("CARGO_MANIFEST_DIR")));
}

#[test]
fn a_name_an_install_keeps_outside_its_folder_is_its_own_and_the_same_on_every_launch() {
    let home = Path::new(HOME);
    let person = Install::for_home(home);
    let checkout = Install::for_checkout(home, Path::new("/Users/someone/dev/tend"));
    let (one, two) = (Install::under(Path::new("/tmp/one")), Install::under(Path::new("/tmp/two")));
    let names: Vec<String> = [&person, &checkout, &one, &two].iter().map(|install| install.own_name("proxied-mcp")).collect();
    for (at, name) in names.iter().enumerate() {
        assert!(!names[at + 1..].contains(name), "two installs share {name}");
        assert!(!name.contains("michiadas") && name.contains("proxied-mcp") && !name.contains(char::is_whitespace), "{name}");
    }
    assert_eq!(Install::for_home(home).own_name("proxied-mcp"), names[0], "the same install names it the same way again");
}
