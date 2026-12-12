// Sin consola en Windows en la versión instalada.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    ai_office_desktop_lib::run()
}
