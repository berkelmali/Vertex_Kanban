fn main() {
    // Declaring the app's own commands makes them permission-controlled:
    // each window may call only those its capability file grants.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "widget_publish",
            "widget_feed",
            "widget_action",
            "widget_toggle",
            "widget_settings",
            "widget_configure",
            "widget_menu",
        ]),
    ))
    .expect("failed to run tauri-build");
}
