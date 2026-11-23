use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

use crate::{
    page::{MAIN, PAGE, own_page},
    phone::{Opened, phone},
};

#[tauri::mobile_entry_point]
fn run() {
    let built = phone(tauri::Builder::default())
        .setup(|app| {
            WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App(PAGE.into())).on_navigation(own_page).build()?;
            Ok(())
        })
        .build(tauri::generate_context!());
    match built {
        Ok(app) => app.run(|app, event| {
            if let RunEvent::Opened { urls } = event {
                app.state::<Opened>().keep(urls);
            }
        }),
        Err(error) => eprintln!("Tend Gardens did not start: {error}"),
    }
}
