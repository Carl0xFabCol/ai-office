//! App de escritorio de AI Office.
//!
//! La ventana muestra el panel que sirve el servicio local (`http://127.0.0.1:<puerto>`).
//! Al abrir, si ya hay un AI Office escuchando en el puerto (por ejemplo `pnpm dev`), se
//! reutiliza; si no, se arranca el servicio empaquetado como proceso acompañante y se cierra
//! con la app. Cerrar la ventana la oculta en la bandeja: el servicio sigue recibiendo eventos.

mod service;

use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, Url, WindowEvent};

use service::{Service, ServiceConfig};

/// Proceso del servicio si lo arrancó la app (None si se reutiliza uno que ya existía).
struct Companion(Mutex<Option<Service>>);

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn show_error(app: &AppHandle, message: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let text = serde_json::to_string(message).unwrap_or_else(|_| "\"Error\"".into());
        let _ = window.eval(format!(
            "window.aiOfficeError && window.aiOfficeError({text})"
        ));
    }
}

/// Arranca o reutiliza el servicio y lleva la ventana al panel.
fn start_service(app: AppHandle) {
    std::thread::spawn(move || {
        let config = ServiceConfig::from_env(&app);
        let result = service::ensure_running(&config);
        match result {
            Ok((child, url)) => {
                if let Some(child) = child {
                    app.state::<Companion>().0.lock().unwrap().replace(child);
                }
                match Url::parse(&url) {
                    Ok(url) => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.navigate(url);
                        }
                    }
                    Err(error) => show_error(&app, &format!("Dirección no válida: {error}")),
                }
            }
            Err(message) => show_error(&app, &message),
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // Una sola instancia: abrir la app de nuevo trae la ventana existente.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(Companion(Mutex::new(None)))
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Abrir AI Office", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("AI Office")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            start_service(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Cerrar la ventana la oculta: el servicio sigue recibiendo eventos.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar AI Office");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            if let Some(mut child) = app.state::<Companion>().0.lock().unwrap().take() {
                child.stop();
            }
        }
    });
}
