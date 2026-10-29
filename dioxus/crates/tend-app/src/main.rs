#[cfg(feature = "desktop")]
fn main() {
    use tend_app::options::{Options, SOCKET_ENV};
    let options = Options::parse(std::env::args().skip(1).collect(), std::env::var(SOCKET_ENV).ok()).unwrap_or_else(|error| {
        eprintln!("tend-app: {error}");
        std::process::exit(2);
    });
    let drafts = tend_app::desktop::drafts_folder(&options);
    if let Err(error) = std::fs::create_dir_all(&drafts) {
        eprintln!("tend-app: {}: {error}", drafts.display());
        std::process::exit(2);
    }
    let window = dioxus::desktop::WindowBuilder::new().with_title("Tend (Dioxus POC)");
    dioxus::LaunchBuilder::desktop()
        .with_cfg(dioxus::desktop::Config::new().with_window(window).with_menu(None))
        .with_context(options)
        .with_context(tend_world::World::real())
        .launch(tend_app::desktop::App);
}

#[cfg(all(feature = "web", not(feature = "desktop")))]
fn main() {
    dioxus::launch(tend_app::fixture::App);
}

#[cfg(not(any(feature = "desktop", feature = "web")))]
fn main() {
    eprintln!("tend-app: build with --features desktop (or web for component tests)");
    std::process::exit(2);
}
