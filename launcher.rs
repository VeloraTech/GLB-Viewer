use std::env;
use std::collections::{HashMap, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

const SESSION_IDLE_TIMEOUT: Duration = Duration::from_secs(180);
const TEST_IDLE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_AGENT_COMMAND_BODY: usize = 64 * 1024;
const MAX_AGENT_RESULT_BODY: usize = 3 * 1024 * 1024;
const MAX_NATIVE_RELAY_PROFILE_BYTES: usize = 1024 * 1024;

struct AgentCommand { request_id: String, payload: String }
struct AgentBridge {
    token: String,
    commands: VecDeque<AgentCommand>,
    results: HashMap<String, String>,
}

fn main() {
    if let Err(error) = run() {
        let root = env::current_exe().ok()
            .and_then(|path| path.parent().map(Path::to_path_buf))
            .unwrap_or_else(|| PathBuf::from("."));
        log_launcher(&root, &format!("FATAL launcher startup error: {error}"));
        #[cfg(windows)]
        show_launcher_error(&format!("GLB Viewer could not start.\n\n{error}\n\nDetails: %LOCALAPPDATA%\\GLBViewer\\launcher.log"));
        std::process::exit(1);
    }
}

fn run() -> io::Result<()> {
    let executable = env::current_exe()?;
    let root = executable.parent().unwrap_or(Path::new(".")).to_path_buf();
    log_launcher(&root, &format!("Executable: {}", executable.display()));
    log_launcher(&root, &format!("Arguments: {:?}", env::args_os().skip(1).collect::<Vec<_>>()));
    log_launcher(&root, "Launcher started.");
    validate_installation(&root)?;
    let model = match env::args_os().nth(1).map(PathBuf::from) {
        Some(path) => Some(path),
        None if env::var_os("GLB_VIEWER_TEST").is_some() || !cfg!(windows) => None,
        None => {
            log_launcher(&root, "No model argument supplied; opening the native model picker.");
            match choose_model_file()? {
                Some(path) => Some(path),
                None => {
                    log_launcher(&root, "Model selection canceled; exiting without starting the viewer server.");
                    return Ok(());
                }
            }
        }
    };
    if let Some(path) = model.as_ref() {
        if !path.is_file() {
            log_launcher(&root, &format!("Selected model does not exist: {}", path.display()));
            return Err(io::Error::new(io::ErrorKind::NotFound, "The selected model file does not exist."));
        }
        log_launcher(&root, &format!("Selected model: {}", path.display()));
    } else {
        log_launcher(&root, "Starting in standalone mode.");
    }

    // Do not make the user wait for network downloads before the viewer opens.
    // The updater stages a complete immutable bundle in the background; this
    // session keeps serving the installed/previously activated bundle.
    if env::var_os("GLB_VIEWER_TEST").is_none() {
        start_viewer_bundle_refresh(&root);
    }
    let update_root = active_viewer_update_root(&root);
    log_launcher(&root, &format!("Active update bundle: {}", update_root.as_deref().map(Path::display).map(|p| p.to_string()).unwrap_or_else(|| "installed files".to_string())));
    let model = model.map(fs::canonicalize).transpose()?;
    log_launcher(&root, "Binding local HTTP server to 127.0.0.1 on an ephemeral port.");
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| {
        log_launcher(&root, &format!("Failed to bind local HTTP server: {error}"));
        error
    })?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let base_url = format!("http://127.0.0.1:{port}");
    let last_activity = Arc::new(Mutex::new(Instant::now()));
    let agent_token = generate_agent_token()?;
    let session_file = write_agent_session(&root, port, &agent_token)?;
    let agent_bridge = Arc::new(Mutex::new(AgentBridge {
        token: agent_token.clone(),
        commands: VecDeque::new(),
        results: HashMap::new(),
    }));

    println!("Server listening on {base_url}");
    log_launcher(&root, &format!("Local HTTP server listening on {base_url}."));
    let route = if model.is_some() { "/viewer.html?open=1" } else { "/viewer.html" };
    log_launcher(&root, &format!("Opening viewer route {route}."));

    if env::var_os("GLB_VIEWER_TEST").is_none() {
        let url = format!("{base_url}{route}");
        if let Err(error) = open_viewer_url(&url, &root) {
            log_launcher(&root, &format!("Could not open viewer URL {url}: {error}"));
            return Err(io::Error::new(io::ErrorKind::Other, format!("Could not open the default browser: {error}")));
        }
        log_launcher(&root, "Browser handoff completed; entering HTTP server loop.");
    }

    // The viewer renews this lease every 30 seconds. If its tab is closed or
    // stops communicating, the local server exits after three minutes.
    let idle_timeout = if env::var_os("GLB_VIEWER_TEST").is_some() {
        TEST_IDLE_TIMEOUT
    } else {
        SESSION_IDLE_TIMEOUT
    };

    loop {
        let idle_for = last_activity.lock()
            .map(|last| last.elapsed())
            .unwrap_or(idle_timeout);

        if idle_for >= idle_timeout {
            println!("Viewer session inactive; shutting down local server.");
            break;
        }

        match listener.accept() {
            Ok((stream, _)) => {
                let root = root.clone();
                let update_root = update_root.clone();
                let model = model.clone();
                let activity = Arc::clone(&last_activity);
                let bridge = Arc::clone(&agent_bridge);
                thread::spawn(move || {
                    let _ = handle_request(stream, &root, update_root.as_deref(), model.as_deref(), &activity, port, &bridge);
                });
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(error),
        }
    }

    let _ = fs::remove_file(&session_file);
    Ok(())
}

#[cfg(windows)]
fn choose_model_file() -> io::Result<Option<PathBuf>> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    // Tests can exercise the cancel path without opening an interactive dialog.
    if env::var_os("GLB_VIEWER_TEST_CANCEL_FILE_PICKER").is_some() {
        return Ok(None);
    }

    #[repr(C)]
    struct OpenFileNameW {
        l_struct_size: u32,
        hwnd_owner: *mut std::ffi::c_void,
        h_instance: *mut std::ffi::c_void,
        lpstr_filter: *const u16,
        lpstr_custom_filter: *mut u16,
        n_max_cust_filter: u32,
        n_filter_index: u32,
        lpstr_file: *mut u16,
        n_max_file: u32,
        lpstr_file_title: *mut u16,
        n_max_file_title: u32,
        lpstr_initial_dir: *const u16,
        lpstr_title: *const u16,
        flags: u32,
        n_file_offset: u16,
        n_file_extension: u16,
        lpstr_def_ext: *const u16,
        l_cust_data: isize,
        lpfn_hook: *mut std::ffi::c_void,
        lp_template_name: *const u16,
        pv_reserved: *mut std::ffi::c_void,
        dw_reserved: u32,
        flags_ex: u32,
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetOpenFileNameW(file_name: *mut OpenFileNameW) -> i32;
        fn CommDlgExtendedError() -> u32;
    }

    let filter: Vec<u16> = "GLB and glTF models\0*.glb;*.gltf\0GLB models\0*.glb\0glTF models\0*.gltf\0\0"
        .encode_utf16().collect();
    let title: Vec<u16> = "Choose a GLB or glTF model to open"
        .encode_utf16().chain(Some(0)).collect();
    let mut buffer = vec![0u16; 32768];
    let mut dialog = OpenFileNameW {
        l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
        hwnd_owner: std::ptr::null_mut(),
        h_instance: std::ptr::null_mut(),
        lpstr_filter: filter.as_ptr(),
        lpstr_custom_filter: std::ptr::null_mut(),
        n_max_cust_filter: 0,
        n_filter_index: 1,
        lpstr_file: buffer.as_mut_ptr(),
        n_max_file: buffer.len() as u32,
        lpstr_file_title: std::ptr::null_mut(),
        n_max_file_title: 0,
        lpstr_initial_dir: std::ptr::null(),
        lpstr_title: title.as_ptr(),
        flags: 0x00001000 | 0x00000800 | 0x00080000 | 0x00000008 | 0x00000004,
        n_file_offset: 0,
        n_file_extension: 0,
        lpstr_def_ext: std::ptr::null(),
        l_cust_data: 0,
        lpfn_hook: std::ptr::null_mut(),
        lp_template_name: std::ptr::null(),
        pv_reserved: std::ptr::null_mut(),
        dw_reserved: 0,
        flags_ex: 0,
    };

    let accepted = unsafe { GetOpenFileNameW(&mut dialog) };
    if accepted == 0 {
        let error_code = unsafe { CommDlgExtendedError() };
        if error_code == 0 { return Ok(None); }
        return Err(io::Error::new(
            io::ErrorKind::Other,
            format!("The Windows model picker failed (common-dialog error {error_code:#x}).")
        ));
    }

    let end = buffer.iter().position(|character| *character == 0).unwrap_or(buffer.len());
    if end == 0 { return Ok(None); }
    Ok(Some(PathBuf::from(OsString::from_wide(&buffer[..end]))))
}

#[cfg(not(windows))]
fn choose_model_file() -> io::Result<Option<PathBuf>> {
    Ok(None)
}

fn generate_agent_token() -> io::Result<String> {
    let mut bytes = [0u8; 32];
    #[cfg(windows)]
    {
        #[link(name = "bcrypt")]
        extern "system" {
            fn BCryptGenRandom(algorithm: *mut std::ffi::c_void, buffer: *mut u8, length: u32, flags: u32) -> i32;
        }
        let status = unsafe { BCryptGenRandom(std::ptr::null_mut(), bytes.as_mut_ptr(), bytes.len() as u32, 0x00000002) };
        if status < 0 { return Err(io::Error::new(io::ErrorKind::Other, "Could not generate a secure local agent token.")); }
    }
    #[cfg(not(windows))]
    {
        use std::io::Read;
        fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    }
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn write_agent_session(root: &Path, port: u16, token: &str) -> io::Result<PathBuf> {
    let base = env::var_os("LOCALAPPDATA").map(PathBuf::from)
        .unwrap_or_else(|| root.to_path_buf())
        .join("GLBViewer").join("mcp-sessions");
    fs::create_dir_all(&base)?;
    let path = base.join(format!("{port}.json"));
    let descriptor = format!(
        "{{\"port\":{port},\"token\":\"{token}\",\"pid\":{}}}",
        std::process::id()
    );
    fs::write(&path, descriptor)?;
    log_launcher(root, &format!("Created local MCP session descriptor: {}", path.display()));
    Ok(path)
}

fn validate_installation(root: &Path) -> io::Result<()> {
    let required = [
        "viewer.html",
        "mcp-server.mjs",
        "mcp-http-server.mjs",
        "sample/ring.glb",
        "three/build/three.module.js",
        "three/examples/jsm/loaders/GLTFLoader.js",
        "three/examples/jsm/controls/OrbitControls.js",
        "three/examples/jsm/controls/TransformControls.js",
        "three/examples/jsm/environments/RoomEnvironment.js",
        "three/examples/jsm/exporters/GLTFExporter.js",
        "src/editor/ViewerShell.js",
        "src/editor/EditorStateStore.js",
        "src/editor/ToolRegistry.js",
        "src/editor/WorkspaceManager.js",
        "src/editor/ViewportInteraction.js",
        "src/editor/SceneRuntime.js",
        "src/editor/CommandPalette.js",
        "src/editor/OrbitPreview.js",
        "src/editor/ViewportWorkspace.js",
        "src/editor/MultiObjectTransform.js",
        "src/editor/MaterialSlots.js",
        "src/editor/ZoomLevel.js",
        "src/core/ResourceDisposer.js",
        "src/core/PerformanceMonitor.js",
        "src/core/RenderLoopLifecycle.js",
        "src/core/WebGLContextLifecycle.js",
        "src/core/HardwareProviders.js",
        "src/core/AdaptiveQualityPolicy.js",
        "src/core/AdaptiveRendererController.js",
        "src/core/ModelInspector.js",
        "src/core/SceneStore.js",
        "src/core/CommandHistory.js",
        "src/core/SceneCommands.js",
    ];
    let mut missing = Vec::new();
    for relative in required {
        if !root.join(relative).is_file() {
            missing.push(relative);
        }
    }
    if missing.is_empty() {
        log_launcher(root, "Installed viewer bundle preflight passed.");
        Ok(())
    } else {
        let message = format!("The installation is incomplete. Missing required files: {}", missing.join(", "));
        log_launcher(root, &message);
        Err(io::Error::new(io::ErrorKind::NotFound, message))
    }
}

fn log_launcher(root: &Path, message: &str) {
    let base = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.to_path_buf())
        .join("GLBViewer");
    if fs::create_dir_all(&base).is_err() { return; }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(base.join("launcher.log")) {
        let _ = writeln!(file, "{:?} {}", SystemTime::now(), message);
    }
}

#[cfg(windows)]
fn show_launcher_error(message: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: *mut std::ffi::c_void, text: *const u16, caption: *const u16, flags: u32) -> i32;
    }
    let text: Vec<u16> = OsStr::new(message).encode_wide().chain(Some(0)).collect();
    let caption: Vec<u16> = OsStr::new("GLB Viewer startup error").encode_wide().chain(Some(0)).collect();
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), 0x10 | 0x1000); }
}

fn start_viewer_bundle_refresh(root: &Path) {
    let updater = root.join("scripts").join("update-viewer.ps1");
    if !updater.is_file() {
        log_launcher(root, "Updater script is missing; continuing with installed viewer files.");
        return;
    }

    let mut command = Command::new("powershell");
    command
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File"])
        .arg(&updater)
        .arg("-InstallRoot")
        .arg(root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    match command.spawn() {
        Ok(child) => log_launcher(root, &format!("Started background viewer update check (PID {}).", child.id())),
        Err(error) => log_launcher(root, &format!("Could not start background update check; using installed files: {error}")),
    }
}

#[cfg(windows)]
fn open_viewer_url(url: &str, root: &Path) -> io::Result<()> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut std::ffi::c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show_command: i32,
        ) -> isize;
    }

    let operation: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
    let result = unsafe {
        ShellExecuteW(std::ptr::null_mut(), operation.as_ptr(), target.as_ptr(),
            std::ptr::null(), std::ptr::null(), 1)
    };

    if result > 32 {
        log_launcher(root, &format!("Opened viewer URL with the Windows default browser: {url} (ShellExecuteW={result})."));
        Ok(())
    } else {
        log_launcher(root, &format!("Windows could not open viewer URL {url} (ShellExecuteW={result})."));
        Err(io::Error::new(io::ErrorKind::Other,
            format!("Windows could not open the viewer URL (ShellExecuteW={result}).")))
    }
}

#[cfg(not(windows))]
fn open_viewer_url(url: &str, root: &Path) -> io::Result<()> {
    match Command::new("cmd").args(["/C", "start", "", url]).spawn() {
        Ok(_) => {
            log_launcher(root, &format!("Opened viewer URL: {url}"));
            Ok(())
        }
        Err(error) => {
            log_launcher(root, &format!("Could not open viewer URL {url}: {error}"));
            Err(error)
        }
    }
}

fn active_viewer_update_root(install_root: &Path) -> Option<PathBuf> {
    let local_app_data = env::var_os("LOCALAPPDATA")?;
    let update_root = PathBuf::from(local_app_data).join("GLBViewer").join("updates");
    let commit = fs::read_to_string(update_root.join("active-update.txt")).ok()?;
    let commit = commit.trim();
    if commit.len() != 40 || !commit.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        log_launcher(install_root, "Ignoring invalid active viewer update pointer; serving installed files.");
        return None;
    }

    let build_info = match fs::read_to_string(install_root.join("build-info.txt")) {
        Ok(info) => info,
        Err(_) => {
            log_launcher(install_root, "Ignoring cached viewer update because installed build metadata is missing; serving installed files.");
            return None;
        }
    };
    let mut build_lines = build_info.lines();
    let installed_commit = build_lines.next().unwrap_or("").trim();
    let installed_timestamp = build_lines.next().and_then(|value| value.trim().parse::<u64>().ok());
    if installed_commit.len() != 40
        || !installed_commit.bytes().all(|byte| byte.is_ascii_hexdigit())
        || installed_timestamp.is_none()
    {
        log_launcher(install_root, "Ignoring cached viewer update because installed build metadata is invalid; serving installed files.");
        return None;
    }
    let installed_timestamp = installed_timestamp.unwrap();

    let bundle = update_root.join(commit);
    if !bundle.is_dir() { return None; }
    let bundle_version = match fs::read_to_string(bundle.join("bundle-version.txt")) {
        Ok(version) => version,
        Err(_) => {
            log_launcher(install_root, &format!("Ignoring legacy or incomplete update bundle {commit}: version marker is missing; serving installed files."));
            return None;
        }
    };
    let mut bundle_lines = bundle_version.lines();
    let bundle_commit = bundle_lines.next().unwrap_or("").trim();
    let bundle_timestamp = bundle_lines.next().and_then(|value| value.trim().parse::<u64>().ok());
    if bundle_commit != commit || bundle_timestamp.is_none() {
        log_launcher(install_root, &format!("Ignoring mismatched update bundle {commit}: version marker is invalid; serving installed files."));
        return None;
    }
    let bundle_timestamp = bundle_timestamp.unwrap();
    if bundle_timestamp < installed_timestamp {
        log_launcher(install_root, &format!("Ignoring stale update bundle {commit} (built at {bundle_timestamp}, installed build is {installed_timestamp}); serving installed files."));
        return None;
    }
    Some(bundle)
}

fn handle_request(
    mut stream: TcpStream,
    root: &Path,
    update_root: Option<&Path>,
    model: Option<&Path>,
    last_activity: &Mutex<Instant>,
    server_port: u16,
    agent_bridge: &Arc<Mutex<AgentBridge>>,
) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    if let Ok(mut last) = last_activity.lock() { *last = Instant::now(); }

    let request = read_http_request(&mut stream)?;
    if request.is_empty() { return Ok(()); }
    let request_line = request.lines().next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let request_target = parts.next().unwrap_or("/");
    let (path, query) = request_target.split_once('?').unwrap_or((request_target, ""));
    if path.starts_with("/__agent/") {
        return handle_agent_request(&mut stream, method, path, query, &request, server_port, agent_bridge);
    }
    if method != "GET" && method != "HEAD" {
        return write_response(&mut stream, "405 Method Not Allowed", "text/plain", b"Method not allowed", method == "HEAD");
    }

    let (status, content_type, body) = if path == "/__hardware/profile" {
        let expected_origin = format!("http://127.0.0.1:{server_port}");
        let expected_host = format!("127.0.0.1:{server_port}");
        let origin = request.lines().find_map(|line| {
            let (name, value) = line.split_once(':')?;
            if name.eq_ignore_ascii_case("origin") { Some(value.trim()) } else { None }
        });
        let host = request.lines().find_map(|line| {
            let (name, value) = line.split_once(':')?;
            if name.eq_ignore_ascii_case("host") { Some(value.trim()) } else { None }
        });
        if origin != Some(expected_origin.as_str()) || host != Some(expected_host.as_str()) {
            ("403 Forbidden", "application/json", b"{\"error\":\"origin_not_allowed\"}".to_vec())
        } else {
            match collect_native_hardware_profile() {
                Ok(json) => ("200 OK", "application/json; charset=utf-8", json),
                Err(_) => ("503 Service Unavailable", "application/json", b"{\"error\":\"native_relay_unavailable\"}".to_vec())
            }
        }
    } else if path == "/favicon.ico" {
        // Browsers request a favicon automatically. The viewer has no standalone
        // .ico asset, so answer cleanly instead of logging a misleading 404.
        return write_response(&mut stream, "204 No Content", "image/x-icon", b"", method == "HEAD");
    } else if path == "/__heartbeat" {
        return write_response(&mut stream, "204 No Content", "text/plain", b"", method == "HEAD");
    } else if path == "/__model" {
        match model {
            Some(model_path) => match fs::read(model_path) {
                Ok(bytes) => ("200 OK", "model/gltf-binary", bytes),
                Err(_) => ("404 Not Found", "text/plain", b"Model file unavailable".to_vec()),
            },
            None => ("404 Not Found", "text/plain", b"No model was supplied".to_vec()),
        }
    } else {
        let relative = path.trim_start_matches('/');
        let safe = Path::new(relative).components().all(|component| matches!(component, Component::Normal(_)));
        let target = if path == "/" { root.join("viewer.html") } else { root.join(relative) };

        if !safe && path != "/" {
            ("403 Forbidden", "text/plain", b"Forbidden".to_vec())
        } else {
            let overlay_target = update_root.map(|overlay| {
                if path == "/" { overlay.join("viewer.html") } else { overlay.join(relative) }
            });
            let bytes = overlay_target.as_ref()
                .and_then(|overlay| fs::read(overlay).ok())
                .or_else(|| fs::read(&target).ok());
            match bytes {
                Some(mut bytes) => {
                    let mime_path = overlay_target.as_ref().filter(|overlay| overlay.is_file()).unwrap_or(&target);
                    if path == "/viewer.html" {
                        let html = String::from_utf8_lossy(&bytes).replace("__GLB_VIEWER_AGENT_TOKEN_VALUE__", &agent_bridge.lock().map(|bridge| bridge.token.clone()).unwrap_or_default());
                        bytes = html.into_bytes();
                    }
                    ("200 OK", mime_type(mime_path), bytes)
                }
                None => {
                    log_launcher(root, &format!("HTTP 404 for requested asset: {path} (root: {}).", target.display()));
                    ("404 Not Found", "text/plain", b"Not Found".to_vec())
                }
            }
        }
    };

    write_response(&mut stream, status, content_type, &body, method == "HEAD")
}

fn read_http_request(stream: &mut TcpStream) -> io::Result<String> {
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 8192];
    let mut expected_total = None;
    loop {
        let count = stream.read(&mut chunk)?;
        if count == 0 { break; }
        bytes.extend_from_slice(&chunk[..count]);
        if bytes.len() > MAX_AGENT_RESULT_BODY + 16 * 1024 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "HTTP request exceeds the allowed size."));
        }
        if expected_total.is_none() {
            if let Some(end) = bytes.windows(4).position(|window| window == b"\r\n\r\n") {
                let headers = String::from_utf8_lossy(&bytes[..end]);
                let length = headers.lines().find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    if name.eq_ignore_ascii_case("content-length") { value.trim().parse::<usize>().ok() } else { None }
                }).unwrap_or(0);
                if length > MAX_AGENT_RESULT_BODY {
                    return Err(io::Error::new(io::ErrorKind::InvalidData, "HTTP request body exceeds the allowed size."));
                }
                expected_total = Some(end + 4 + length);
            }
        }
        if expected_total.map(|total| bytes.len() >= total).unwrap_or(false) { break; }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn header_value<'a>(request: &'a str, wanted: &str) -> Option<&'a str> {
    request.lines().skip(1).find_map(|line| {
        let (name, value) = line.split_once(':')?;
        if name.eq_ignore_ascii_case(wanted) { Some(value.trim()) } else { None }
    })
}

fn query_value<'a>(query: &'a str, wanted: &str) -> Option<&'a str> {
    query.split('&').find_map(|pair| {
        let (key, value) = pair.split_once('=')?;
        if key == wanted { Some(value) } else { None }
    })
}

fn json_escape(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\n").replace('\r', "\\r")
}

fn agent_authorized(request: &str, server_port: u16, token: &str) -> bool {
    let expected_host = format!("127.0.0.1:{server_port}");
    let expected_origin = format!("http://127.0.0.1:{server_port}");
    header_value(request, "host") == Some(expected_host.as_str())
        && header_value(request, "x-glb-agent-token") == Some(token)
        && header_value(request, "origin").map(|origin| origin == expected_origin).unwrap_or(true)
}

fn handle_agent_request(
    stream: &mut TcpStream,
    method: &str,
    path: &str,
    query: &str,
    request: &str,
    server_port: u16,
    bridge: &Arc<Mutex<AgentBridge>>,
) -> io::Result<()> {
    let token = bridge.lock().map(|state| state.token.clone()).unwrap_or_default();
    if !agent_authorized(request, server_port, &token) {
        return write_response(stream, "403 Forbidden", "application/json", b"{\"error\":\"agent_not_authorized\"}", method == "HEAD");
    }
    match (method, path) {
        ("POST", "/__agent/command") => {
            let request_id = header_value(request, "x-glb-agent-request-id").unwrap_or("");
            let body = request.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or("");
            if request_id.is_empty() || request_id.len() > 80 || body.is_empty() || body.len() > MAX_AGENT_COMMAND_BODY {
                return write_response(stream, "400 Bad Request", "application/json", b"{\"error\":\"invalid_agent_request\"}", false);
            }
            let mut state = bridge.lock().map_err(|_| io::Error::new(io::ErrorKind::Other, "Agent bridge lock failed."))?;
            if state.commands.len() >= 32 {
                return write_response(stream, "429 Too Many Requests", "application/json", b"{\"error\":\"agent_queue_full\"}", false);
            }
            state.commands.push_back(AgentCommand { request_id: request_id.to_string(), payload: body.to_string() });
            write_response(stream, "202 Accepted", "application/json", b"{\"accepted\":true}", false)
        }
        ("GET", "/__agent/next") => {
            let mut state = bridge.lock().map_err(|_| io::Error::new(io::ErrorKind::Other, "Agent bridge lock failed."))?;
            if let Some(command) = state.commands.pop_front() {
                let payload = format!("{{\"requestId\":\"{}\",\"payload\":{}}}", json_escape(&command.request_id), command.payload);
                write_response(stream, "200 OK", "application/json; charset=utf-8", payload.as_bytes(), false)
            } else {
                write_response(stream, "204 No Content", "application/json", b"", false)
            }
        }
        ("POST", "/__agent/result") => {
            let request_id = query_value(query, "id").unwrap_or("");
            let body = request.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or("");
            if request_id.is_empty() || body.is_empty() || body.len() > MAX_AGENT_RESULT_BODY {
                return write_response(stream, "400 Bad Request", "application/json", b"{\"error\":\"invalid_agent_result\"}", false);
            }
            let mut state = bridge.lock().map_err(|_| io::Error::new(io::ErrorKind::Other, "Agent bridge lock failed."))?;
            state.results.insert(request_id.to_string(), body.to_string());
            write_response(stream, "202 Accepted", "application/json", b"{\"accepted\":true}", false)
        }
        ("GET", "/__agent/result") => {
            let request_id = query_value(query, "id").unwrap_or("");
            let mut state = bridge.lock().map_err(|_| io::Error::new(io::ErrorKind::Other, "Agent bridge lock failed."))?;
            if let Some(result) = state.results.remove(request_id) {
                write_response(stream, "200 OK", "application/json; charset=utf-8", result.as_bytes(), false)
            } else {
                write_response(stream, "204 No Content", "application/json", b"", false)
            }
        }
        _ => write_response(stream, "404 Not Found", "application/json", b"{\"error\":\"agent_route_not_found\"}", method == "HEAD"),
    }
}

fn collect_native_hardware_profile() -> Result<Vec<u8>, String> {
    let executable = env::var_os("NATIVERELAY_EXE").unwrap_or_else(|| "nativerelay".into());
    let mut child = Command::new(executable)
        .args(["hardware", "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn().map_err(|_| "could_not_start".to_string())?;
    let stdout = child.stdout.take().ok_or_else(|| "read_failed".to_string())?;
    // Drain stdout concurrently but retain at most the configured limit plus
    // one byte. This enforces the memory bound while the child is running,
    // rather than checking the size only after wait_with_output has allocated it.
    let output_reader = thread::spawn(move || {
        let mut output = Vec::new();
        let _ = stdout.take((MAX_NATIVE_RELAY_PROFILE_BYTES + 1) as u64).read_to_end(&mut output);
        output
    });
    let deadline = Instant::now() + Duration::from_secs(4);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                let output = output_reader.join().map_err(|_| "read_failed".to_string())?;
                if output.len() > MAX_NATIVE_RELAY_PROFILE_BYTES { return Err("profile_too_large".to_string()); }
                let text = String::from_utf8_lossy(&output);
                let text = text.trim();
                if !text.starts_with('{') || !text.ends_with('}') { return Err("invalid_profile_json".to_string()); }
                return Ok(text.as_bytes().to_vec());
            }
            Ok(Some(_)) => {
                let _ = output_reader.join();
                return Err("hardware_command_failed".to_string());
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(40)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = output_reader.join();
                return Err("hardware_command_timeout".to_string());
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = output_reader.join();
                return Err("process_wait_failed".to_string());
            }
        }
    }
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> io::Result<()> {
    let headers = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(headers.as_bytes())?;
    if !head_only {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn mime_type(path: &Path) -> &'static str {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css",
        Some("glb") => "model/gltf-binary",
        Some("gltf") => "model/gltf+json",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}
