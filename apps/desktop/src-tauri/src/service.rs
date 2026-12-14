//! Servicio local de AI Office como proceso acompañante.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

const DEFAULT_PORT: u16 = 4100;
const START_TIMEOUT: Duration = Duration::from_secs(30);
/// Puerto de Vite (`pnpm dev`), solo para desarrollo.
const VITE_PORT: u16 = 5173;

pub struct ServiceConfig {
    pub port: u16,
    pub resource_dir: Option<PathBuf>,
    pub home: PathBuf,
}

impl ServiceConfig {
    pub fn from_env(app: &AppHandle) -> Self {
        let port = std::env::var("AI_OFFICE_PORT")
            .ok()
            .and_then(|p| p.parse().ok())
            .unwrap_or(DEFAULT_PORT);
        let home = std::env::var_os("AI_OFFICE_HOME")
            .map(PathBuf::from)
            .or_else(|| app.path().home_dir().ok().map(|h| h.join(".ai-office")))
            .unwrap_or_else(|| PathBuf::from(".ai-office"));
        Self {
            port,
            resource_dir: app.path().resource_dir().ok().map(plain_path),
            home,
        }
    }
}

/// Quita el prefijo `\\?\` de las rutas de Windows: Node no arranca un script con él.
fn plain_path(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|p| p.strip_prefix(r"\\?\")) {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => path,
    }
}

pub struct Service {
    child: Child,
}

impl Service {
    pub fn stop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Petición GET mínima a 127.0.0.1 (sin dependencias): estado y cuerpo.
fn http_get(port: u16, path: &str) -> Option<(u16, String)> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    )
    .ok()?;
    let mut response = Vec::new();
    stream.take(64 * 1024).read_to_end(&mut response).ok()?;
    let text = String::from_utf8_lossy(&response).into_owned();
    let status = text.split_whitespace().nth(1)?.parse().ok()?;
    let body = text
        .split_once("\r\n\r\n")
        .map(|(_, b)| b.to_string())
        .unwrap_or_default();
    Some((status, body))
}

fn compatible_service(port: u16) -> bool {
    let Some((200, body)) = http_get(port, "/health") else {
        return false;
    };
    let Ok(health) = serde_json::from_str::<serde_json::Value>(&body) else {
        return false;
    };
    health["status"] == "ok" && health["version"] == env!("CARGO_PKG_VERSION")
}

fn port_in_use(port: u16) -> bool {
    TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_millis(300),
    )
    .is_ok()
}

fn serves_ui(port: u16) -> bool {
    matches!(http_get(port, "/"), Some((200, body)) if body.to_lowercase().contains("<!doctype html"))
}

/// Cómo arrancar el servicio: el empaquetado en los recursos o, en desarrollo, el del repo.
fn command(config: &ServiceConfig) -> Result<Command, String> {
    let packaged = config
        .resource_dir
        .as_ref()
        .map(|dir| (dir.clone(), dir.join("server").join("dist").join("main.js")))
        .filter(|(_, main)| main.exists());

    let mut cmd = if let Some((dir, main)) = packaged {
        let bundled = dir
            .join("node")
            .join(if cfg!(windows) { "node.exe" } else { "node" });
        let node = if bundled.exists() {
            bundled
        } else {
            PathBuf::from("node")
        };
        let mut cmd = Command::new(node);
        cmd.arg(main).current_dir(dir.join("server"));
        cmd.env("AI_OFFICE_WEB_DIR", dir.join("web"));
        cmd
    } else if cfg!(debug_assertions) {
        let server = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("server");
        let mut cmd = Command::new("node");
        cmd.args(["--import", "tsx", "src/main.ts"])
            .current_dir(server);
        cmd
    } else {
        return Err("Falta el servicio empaquetado en la instalación. Reinstala AI Office.".into());
    };

    cmd.env("AI_OFFICE_PORT", config.port.to_string());
    // El servicio se cierra solo si la app desaparece sin poder pararlo (p. ej. si se mata).
    cmd.env("AI_OFFICE_PARENT_PID", std::process::id().to_string());
    if std::env::var_os("AI_OFFICE_CLAUDE_PATH").is_none() {
        // Lanzar sesiones con el Claude Code instalado (la app no incluye el del SDK).
        cmd.env("AI_OFFICE_CLAUDE_PATH", "auto");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(cmd)
}

fn log_tail(path: &Path) -> String {
    let text = fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(8)..].join("\n")
}

/// Deja el servicio escuchando y devuelve el proceso (si lo arrancó la app) y la URL del panel.
pub fn ensure_running(config: &ServiceConfig) -> Result<(Option<Service>, String), String> {
    let port = config.port;
    let mut service = None;

    if !compatible_service(port) {
        if port_in_use(port) {
            return Err(format!(
                "El puerto {port} lo usa otra versión de AI Office u otro programa. Ciérralo o arranca AI Office con \
                 otro puerto (variable AI_OFFICE_PORT)."
            ));
        }
        fs::create_dir_all(&config.home).map_err(|e| e.to_string())?;
        let log_path = config.home.join("desktop-service.log");
        let log = File::create(&log_path).map_err(|e| e.to_string())?;
        let mut cmd = command(config)?;
        cmd.stdin(Stdio::null())
            .stdout(log.try_clone().map_err(|e| e.to_string())?)
            .stderr(log);
        let child = cmd.spawn().map_err(|e| {
            format!("No se pudo arrancar el servicio ({e}). ¿Está instalado Node.js?")
        })?;
        let mut started = Service { child };

        let deadline = Instant::now() + START_TIMEOUT;
        loop {
            if compatible_service(port) {
                break;
            }
            if let Ok(Some(status)) = started.child.try_wait() {
                return Err(format!(
                    "El servicio se cerró al arrancar ({status}).\n{}\n\nRegistro: {}",
                    log_tail(&log_path),
                    log_path.display()
                ));
            }
            if Instant::now() > deadline {
                started.stop();
                return Err(format!(
                    "El servicio no respondió en {} s. Registro: {}",
                    START_TIMEOUT.as_secs(),
                    log_path.display()
                ));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        service = Some(started);
    }

    if serves_ui(port) {
        return Ok((service, format!("http://127.0.0.1:{port}/")));
    }
    // Un servicio de desarrollo sin la interfaz compilada: se usa Vite si está abierto.
    if cfg!(debug_assertions) && serves_ui(VITE_PORT) {
        return Ok((service, format!("http://localhost:{VITE_PORT}/")));
    }
    if let Some(mut s) = service {
        s.stop();
    }
    Err(format!(
        "El servicio del puerto {port} no sirve la interfaz. Compílala con `pnpm build` o abre \
         `pnpm dev`."
    ))
}
