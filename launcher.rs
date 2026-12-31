// A GUI-subsystem program: no console window from Explorer, shortcuts or "Open With".
// `--console` (or GLB_VIEWER_CONSOLE=1) opens one that mirrors launcher.log.
#![cfg_attr(windows, windows_subsystem = "windows")]

use std::env;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const SESSION_IDLE_TIMEOUT: Duration = Duration::from_secs(180);
const TEST_IDLE_TIMEOUT: Duration = Duration::from_secs(15);
// After the last tab says goodbye: long enough for a reload to ask for the page again.
const CLOSED_TAB_GRACE: Duration = Duration::from_secs(5);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
static CONSOLE: AtomicBool = AtomicBool::new(false);
const MAX_AGENT_COMMAND_BODY: usize = 64 * 1024;
const MAX_AGENT_RESULT_BODY: usize = 3 * 1024 * 1024;
const MAX_SETTING_BODY: usize = 64 * 1024;
const MAX_NATIVE_RELAY_PROFILE_BYTES: usize = 1024 * 1024;
const MAX_LONG_POLL_SECONDS: u64 = 10;
const MAX_RECENT_FILES: usize = 10;
const MODEL_EXTENSIONS: [&str; 4] = ["glb", "gltf", "obj", "stl"];
const COMPANION_EXTENSIONS: [&str; 9] = ["bin", "mtl", "png", "jpg", "jpeg", "webp", "ktx2", "tga", "bmp"];

struct AgentCommand { request_id: String, payload: String }

#[derive(Default)]
struct AgentQueue {
    commands: VecDeque<AgentCommand>,
    results: HashMap<String, String>,
    waiting_pages: u32,
    last_page_poll: Option<Instant>,
}

/// Which viewer tabs exist, so the server can stop when the last one closes.
#[derive(Default)]
struct Presence {
    tabs: HashSet<String>,
    closed: HashSet<String>,
    page_loading: bool,
    all_closed_at: Option<Instant>,
}

impl Presence {
    /// A page was just served; its script has not reported in yet.
    fn page_served(&mut self) {
        self.page_loading = true;
        self.all_closed_at = None;
    }
    fn seen(&mut self, tab: &str) {
        // Writes still in flight from a closing tab must not revive it.
        if tab.is_empty() || tab.len() > 64 || self.closed.contains(tab) { return; }
        self.tabs.insert(tab.to_string());
        self.page_loading = false;
        self.all_closed_at = None;
    }
    fn goodbye(&mut self, tab: &str) {
        if tab.is_empty() || tab.len() > 64 { return; }
        self.tabs.remove(tab);
        self.closed.insert(tab.to_string());
        if self.tabs.is_empty() && !self.page_loading { self.all_closed_at = Some(Instant::now()); }
    }
    fn everyone_left(&self) -> bool {
        self.all_closed_at.map(|at| at.elapsed() >= CLOSED_TAB_GRACE).unwrap_or(false)
    }
}

/// State shared by every request thread.
struct App {
    root: PathBuf,
    update_root: Option<PathBuf>,
    data_dir: PathBuf,
    port: u16,
    token: String,
    test_auto_approve: bool,
    model: Mutex<Option<PathBuf>>,
    queue: Mutex<AgentQueue>,
    queue_changed: Condvar,
    last_activity: Mutex<Instant>,
    presence: Mutex<Presence>,
    dialog_open: AtomicBool,
    recent_lock: Mutex<()>,
    temp_counter: AtomicU64,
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

fn user_data_dir(root: &Path) -> PathBuf {
    env::var_os("LOCALAPPDATA").map(PathBuf::from)
        .unwrap_or_else(|| root.to_path_buf())
        .join("GLBViewer")
}

fn run() -> io::Result<()> {
    let arguments: Vec<_> = env::args_os().skip(1).collect();
    if arguments.iter().any(|argument| argument == "--console") || env::var_os("GLB_VIEWER_CONSOLE").is_some() {
        open_console();
    }
    let model_argument = arguments.iter().find(|argument| *argument != "--console").map(PathBuf::from);
    let executable = env::current_exe()?;
    let root = executable.parent().unwrap_or(Path::new(".")).to_path_buf();
    log_launcher(&root, &format!("Executable: {}", executable.display()));
    log_launcher(&root, &format!("Arguments: {:?}", env::args_os().skip(1).collect::<Vec<_>>()));
    log_launcher(&root, "Launcher started.");
    validate_installation(&root)?;
    let test_mode = env::var_os("GLB_VIEWER_TEST").is_some();
    let model = match model_argument {
        Some(path) => Some(path),
        None if test_mode || !cfg!(windows) => None,
        None => {
            log_launcher(&root, "No model argument supplied; opening the native model picker.");
            match choose_model_file(std::ptr::null_mut())? {
                Some(path) => Some(path),
                None => {
                    log_launcher(&root, "Model selection canceled; exiting without starting the viewer server.");
                    return Ok(());
                }
            }
        }
    };
    let model = match model {
        Some(path) => {
            if !path.is_file() {
                log_launcher(&root, &format!("Selected model does not exist: {}", path.display()));
                return Err(io::Error::new(io::ErrorKind::NotFound, "The selected model file does not exist."));
            }
            log_launcher(&root, &format!("Selected model: {}", path.display()));
            Some(fs::canonicalize(path)?)
        }
        None => {
            log_launcher(&root, "Starting in standalone mode.");
            None
        }
    };

    // Do not make the user wait for network downloads before the viewer opens.
    // Local builds have no build-info.txt, ignore cached bundles and therefore
    // have nothing to gain from downloading them.
    if !test_mode && env::var_os("GLB_VIEWER_NO_UPDATE").is_none() && root.join("build-info.txt").is_file() {
        start_viewer_bundle_refresh(&root);
    }
    let update_root = active_viewer_update_root(&root);
    log_launcher(&root, &format!("Active update bundle: {}", update_root.as_deref().map(Path::display).map(|p| p.to_string()).unwrap_or_else(|| "installed files".to_string())));
    log_launcher(&root, "Binding local HTTP server to 127.0.0.1 on an ephemeral port.");
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| {
        log_launcher(&root, &format!("Failed to bind local HTTP server: {error}"));
        error
    })?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let base_url = format!("http://127.0.0.1:{port}");
    let token = generate_agent_token()?;
    let data_dir = user_data_dir(&root);
    let app = Arc::new(App {
        root: root.clone(),
        update_root,
        data_dir: data_dir.clone(),
        port,
        token: token.clone(),
        // Test hook: lets the integration tests exercise approval-gated tools.
        test_auto_approve: test_mode && env::var_os("GLB_VIEWER_TEST_AUTO_APPROVE").is_some(),
        model: Mutex::new(None),
        queue: Mutex::new(AgentQueue::default()),
        queue_changed: Condvar::new(),
        last_activity: Mutex::new(Instant::now()),
        presence: Mutex::new(Presence::default()),
        dialog_open: AtomicBool::new(false),
        recent_lock: Mutex::new(()),
        temp_counter: AtomicU64::new(0),
    });
    if let Some(path) = model.as_ref() {
        if let Ok(mut current) = app.model.lock() { *current = Some(path.clone()); }
        remember_recent(&app, path);
    }
    let session_file = write_agent_session(&app)?;
    prune_dead_sessions(data_dir.join("mcp-sessions"), port);

    // Read by the tests and by scripts that pipe our output.
    let _ = writeln!(io::stdout(), "Server listening on {base_url}");
    log_launcher(&root, &format!("Local HTTP server listening on {base_url}."));
    let route = if model.is_some() { "/viewer.html?open=1" } else { "/viewer.html" };
    log_launcher(&root, &format!("Opening viewer route {route}."));

    if !test_mode {
        let url = format!("{base_url}{route}");
        if let Err(error) = open_viewer_url(&url, &root) {
            log_launcher(&root, &format!("Could not open viewer URL {url}: {error}"));
            return Err(io::Error::new(io::ErrorKind::Other, format!("Could not open the default browser: {error}")));
        }
        log_launcher(&root, "Browser handoff completed; entering HTTP server loop.");
    }

    // The viewer renews this lease while its tab is open. If the tab is closed
    // or stops communicating, the local server exits after three minutes.
    let idle_timeout = if test_mode { TEST_IDLE_TIMEOUT } else { SESSION_IDLE_TIMEOUT };

    loop {
        let idle_for = app.last_activity.lock()
            .map(|last| last.elapsed())
            .unwrap_or(idle_timeout);

        let closed = app.presence.lock().map(|presence| presence.everyone_left()).unwrap_or(false);
        if (closed || idle_for >= idle_timeout) && !app.dialog_open.load(Ordering::SeqCst) {
            log_launcher(&root, if closed {
                "Last viewer tab closed; shutting down local server."
            } else {
                "Viewer session inactive; shutting down local server."
            });
            break;
        }

        match listener.accept() {
            Ok((stream, _)) => {
                let app = Arc::clone(&app);
                thread::spawn(move || {
                    if let Err(error) = handle_request(stream, &app) {
                        if !matches!(error.kind(), io::ErrorKind::ConnectionReset | io::ErrorKind::ConnectionAborted | io::ErrorKind::BrokenPipe | io::ErrorKind::TimedOut) {
                            log_launcher(&app.root, &format!("Request failed: {error}"));
                        }
                    }
                });
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(20));
            }
            Err(error) => return Err(error),
        }
    }

    let _ = fs::remove_file(&session_file);
    Ok(())
}

#[cfg(windows)]
fn choose_model_file(owner: *mut std::ffi::c_void) -> io::Result<Option<PathBuf>> {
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

    let filter: Vec<u16> = "3D models (GLB, glTF, OBJ, STL)\0*.glb;*.gltf;*.obj;*.stl\0GLB models\0*.glb\0glTF models\0*.gltf\0\0"
        .encode_utf16().collect();
    let title: Vec<u16> = "Choose a 3D model to open"
        .encode_utf16().chain(Some(0)).collect();
    let mut buffer = vec![0u16; 32768];
    let mut dialog = OpenFileNameW {
        l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
        hwnd_owner: owner,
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
fn choose_model_file(_owner: *mut std::ffi::c_void) -> io::Result<Option<PathBuf>> {
    Ok(None)
}

#[cfg(windows)]
fn foreground_window() -> *mut std::ffi::c_void {
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut std::ffi::c_void;
    }
    unsafe { GetForegroundWindow() }
}

#[cfg(not(windows))]
fn foreground_window() -> *mut std::ffi::c_void {
    std::ptr::null_mut()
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

fn write_agent_session(app: &App) -> io::Result<PathBuf> {
    let base = app.data_dir.join("mcp-sessions");
    let path = base.join(format!("{}.json", app.port));
    let descriptor = format!(
        "{{\"port\":{},\"token\":\"{}\",\"pid\":{}}}",
        app.port, app.token, std::process::id()
    );
    write_atomic(app, &path, descriptor.as_bytes())?;
    log_launcher(&app.root, &format!("Created local MCP session descriptor: {}", path.display()));
    Ok(path)
}

/// Remove descriptors left behind by launchers that were killed or crashed.
fn prune_dead_sessions(directory: PathBuf, own_port: u16) {
    thread::spawn(move || {
        let Ok(entries) = fs::read_dir(directory) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            let port = path.file_stem().and_then(|stem| stem.to_str()).and_then(|stem| stem.parse::<u16>().ok());
            let Some(port) = port.filter(|port| *port != own_port) else { continue };
            let address = SocketAddr::from(([127, 0, 0, 1], port));
            if TcpStream::connect_timeout(&address, Duration::from_millis(500)).is_err() {
                let _ = fs::remove_file(path);
            }
        }
    });
}

fn validate_installation(root: &Path) -> io::Result<()> {
    let required = [
        "app/viewer.html",
        "app/viewer.js",
        "app/viewer.css",
        "mcp-server.mjs",
        "mcp-http-server.mjs",
        "sample/ring.glb",
        "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm",
        "three/examples/jsm/libs/basis/basis_transcoder.wasm",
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
    if CONSOLE.load(Ordering::Relaxed) {
        let _ = writeln!(io::stdout(), "{message}");
    }
}

#[cfg(windows)]
fn open_console() {
    #[link(name = "kernel32")]
    extern "system" {
        fn AllocConsole() -> i32;
    }
    unsafe { AllocConsole(); }
    CONSOLE.store(true, Ordering::Relaxed);
}

#[cfg(not(windows))]
fn open_console() {
    CONSOLE.store(true, Ordering::Relaxed);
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
        command.creation_flags(CREATE_NO_WINDOW);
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
    // Bundles from before the built UI (no app/) must never be mixed into it.
    if !bundle.join("app").join("viewer.html").is_file() { return None; }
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

fn handle_request(mut stream: TcpStream, app: &App) -> io::Result<()> {
    // Windows hands accepted sockets the listener's non-blocking mode, which made
    // any request that was not already buffered fail ("fetch failed") and could
    // truncate large responses.
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(30)))?;

    let request = read_http_request(&mut stream)?;
    if request.is_empty() { return Ok(()); }
    let request_line = request.lines().next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let request_target = parts.next().unwrap_or("/");
    let (path, query) = request_target.split_once('?').unwrap_or((request_target, ""));

    // Reject foreign Host names so a DNS-rebinding page cannot read the token,
    // the opened model or the settings.
    let host = header_value(&request, "host").unwrap_or("");
    if host != format!("127.0.0.1:{}", app.port) && host != format!("localhost:{}", app.port) {
        return respond_error(&mut stream, "403 Forbidden", "host_not_allowed");
    }
    if path != "/__agent/status" {
        if let Ok(mut last) = app.last_activity.lock() { *last = Instant::now(); }
    }
    // Only the page holds the token and sends a tab id.
    if let Some(tab) = header_value(&request, "x-glb-tab").filter(|_| agent_authorized(&request, app.port, &app.token)) {
        if let Ok(mut presence) = app.presence.lock() {
            if path == "/__bye" { presence.goodbye(tab); } else { presence.seen(tab); }
        }
        if path == "/__bye" {
            return write_response(&mut stream, "204 No Content", "text/plain", b"", false);
        }
    }

    if path.starts_with("/__agent/") {
        return handle_agent_request(&mut stream, method, path, query, &request, app);
    }
    if path.starts_with("/__settings") || path == "/__session" || path == "/__open" || path == "/__dialog" || path == "/__recent" {
        return handle_app_request(&mut stream, method, path, &request, app);
    }
    if method != "GET" && method != "HEAD" {
        return write_response(&mut stream, "405 Method Not Allowed", "text/plain", b"Method not allowed", false);
    }
    let head_only = method == "HEAD";

    if path == "/__hardware/profile" {
        if header_value(&request, "origin") != Some(format!("http://127.0.0.1:{}", app.port).as_str()) {
            return respond_error(&mut stream, "403 Forbidden", "origin_not_allowed");
        }
        return match collect_native_hardware_profile() {
            Ok(json) => write_response(&mut stream, "200 OK", "application/json; charset=utf-8", &json, head_only),
            Err(_) => respond_error(&mut stream, "503 Service Unavailable", "native_relay_unavailable"),
        };
    }
    if path == "/favicon.ico" {
        return write_response(&mut stream, "204 No Content", "image/x-icon", b"", head_only);
    }
    if path == "/__heartbeat" {
        return write_response(&mut stream, "204 No Content", "text/plain", b"", head_only);
    }
    if path == "/__model" || path.starts_with("/__model/") {
        return serve_model(&mut stream, app, path.strip_prefix("/__model/"), head_only);
    }

    let is_page = path == "/" || path == "/viewer.html";
    let decoded = percent_decode(path.trim_start_matches('/'));
    let relative = if is_page { "app/viewer.html" } else { decoded.as_str() };
    if !is_plain_relative(relative) {
        return write_response(&mut stream, "403 Forbidden", "text/plain", b"Forbidden", head_only);
    }
    let found = app.update_root.iter().map(|overlay| overlay.join(relative))
        .chain(Some(app.root.join(relative)))
        .find_map(|candidate| fs::read(&candidate).ok().map(|bytes| (candidate, bytes)));
    let Some((file, mut bytes)) = found else {
        log_launcher(&app.root, &format!("HTTP 404 for requested asset: {path}."));
        return write_response(&mut stream, "404 Not Found", "text/plain", b"Not Found", head_only);
    };
    if is_page {
        if let Ok(mut presence) = app.presence.lock() { presence.page_served(); }
        bytes = String::from_utf8_lossy(&bytes)
            .replace("__GLB_VIEWER_AGENT_TOKEN_VALUE__", &app.token)
            .replace("__GLB_VIEWER_TEST_AUTO_APPROVE_VALUE__", if app.test_auto_approve { "1" } else { "0" })
            .into_bytes();
    }
    write_response(&mut stream, "200 OK", mime_type(&file), &bytes, head_only)
}

fn is_plain_relative(relative: &str) -> bool {
    !relative.is_empty() && !relative.contains(':')
        && Path::new(relative).components().all(|component| matches!(component, Component::Normal(_)))
}

fn extension_of(path: &Path) -> String {
    path.extension().and_then(|extension| extension.to_str()).unwrap_or("").to_ascii_lowercase()
}

/// The opened model, or a companion file next to it (buffers, materials, textures).
fn serve_model(stream: &mut TcpStream, app: &App, relative: Option<&str>, head_only: bool) -> io::Result<()> {
    let model = app.model.lock().ok().and_then(|model| model.clone());
    let Some(model) = model else {
        return write_response(stream, "404 Not Found", "text/plain", b"No model was supplied", head_only);
    };
    let target = match relative {
        None => Some(model),
        Some(encoded) => {
            let relative = percent_decode(encoded);
            let directory = model.parent().and_then(|parent| fs::canonicalize(parent).ok());
            directory.filter(|_| is_plain_relative(&relative)).and_then(|directory| {
                let target = fs::canonicalize(directory.join(&relative)).ok()?;
                let extension = extension_of(&target);
                let allowed = MODEL_EXTENSIONS.contains(&extension.as_str()) || COMPANION_EXTENSIONS.contains(&extension.as_str());
                (allowed && target.starts_with(&directory)).then_some(target)
            })
        }
    };
    match target.and_then(|target| fs::read(&target).ok().map(|bytes| (target, bytes))) {
        Some((target, bytes)) => write_response(stream, "200 OK", mime_type(&target), &bytes, head_only),
        None => write_response(stream, "404 Not Found", "text/plain", b"Model file unavailable", head_only),
    }
}

/// Page-only routes: session, opening files and persisted settings.
fn handle_app_request(stream: &mut TcpStream, method: &str, path: &str, request: &str, app: &App) -> io::Result<()> {
    if !agent_authorized(request, app.port, &app.token) {
        return respond_error(stream, "403 Forbidden", "not_authorized");
    }
    let body = request.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or("");
    let settings_dir = app.data_dir.join("settings");
    match (method, path) {
        ("GET", "/__session") => respond_json(stream, &session_json(app)),
        ("POST", "/__open") => match open_model_path(app, Path::new(body)) {
            Ok(()) => respond_json(stream, &session_json(app)),
            Err(message) => respond_error(stream, "400 Bad Request", message),
        },
        ("POST", "/__dialog") => {
            if app.dialog_open.swap(true, Ordering::SeqCst) {
                return respond_error(stream, "409 Conflict", "A file dialog is already open.");
            }
            let chosen = choose_model_file(foreground_window());
            app.dialog_open.store(false, Ordering::SeqCst);
            if let Ok(mut last) = app.last_activity.lock() { *last = Instant::now(); }
            match chosen {
                Ok(Some(file)) => match open_model_path(app, &file) {
                    Ok(()) => respond_json(stream, &session_json(app)),
                    Err(message) => respond_error(stream, "400 Bad Request", message),
                },
                Ok(None) => write_response(stream, "204 No Content", "application/json", b"", false),
                Err(error) => respond_error(stream, "500 Internal Server Error", &error.to_string()),
            }
        }
        ("DELETE", "/__recent") => {
            let _ = fs::remove_file(app.data_dir.join("recent.txt"));
            write_response(stream, "204 No Content", "application/json", b"", false)
        }
        ("GET", "/__settings") => respond_json(stream, &read_settings(&settings_dir)),
        ("DELETE", _) => {
            let key = path.strip_prefix("/__settings/").map(percent_decode).unwrap_or_default();
            if !is_setting_key(&key) { return respond_error(stream, "400 Bad Request", "invalid_setting"); }
            match fs::remove_file(settings_dir.join(format!("{key}.json"))) {
                Ok(()) => write_response(stream, "204 No Content", "application/json", b"", false),
                Err(error) if error.kind() == io::ErrorKind::NotFound => write_response(stream, "204 No Content", "application/json", b"", false),
                Err(error) => respond_error(stream, "500 Internal Server Error", &error.to_string()),
            }
        }
        ("PUT", _) => {
            let key = path.strip_prefix("/__settings/").map(percent_decode).unwrap_or_default();
            if !is_setting_key(&key) || body.is_empty() || body.len() > MAX_SETTING_BODY {
                return respond_error(stream, "400 Bad Request", "invalid_setting");
            }
            match write_atomic(app, &settings_dir.join(format!("{key}.json")), body.as_bytes()) {
                Ok(()) => write_response(stream, "204 No Content", "application/json", b"", false),
                Err(error) => {
                    log_launcher(&app.root, &format!("Could not save setting {key}: {error}"));
                    respond_error(stream, "500 Internal Server Error", "setting_not_saved")
                }
            }
        }
        _ => respond_error(stream, "404 Not Found", "route_not_found"),
    }
}

fn is_setting_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= 64 && !key.starts_with('.')
        && key.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

/// One file per key, so a window only ever writes the values it changed.
fn read_settings(directory: &Path) -> String {
    let mut entries = Vec::new();
    if let Ok(files) = fs::read_dir(directory) {
        for file in files.flatten() {
            let path = file.path();
            let key = path.file_stem().and_then(|stem| stem.to_str()).unwrap_or("");
            if extension_of(&path) != "json" || !is_setting_key(key) { continue; }
            if let Ok(value) = fs::read_to_string(&path) {
                if !value.trim().is_empty() { entries.push(format!("{}:{}", json_string(key), value.trim())); }
            }
        }
    }
    format!("{{{}}}", entries.join(","))
}

fn write_atomic(app: &App, path: &Path, bytes: &[u8]) -> io::Result<()> {
    let directory = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(directory)?;
    let temporary = directory.join(format!("{}-{}.tmp", std::process::id(), app.temp_counter.fetch_add(1, Ordering::SeqCst)));
    fs::write(&temporary, bytes)?;
    // Another process may hold the target open for a moment; retry briefly.
    let mut attempts = 0;
    loop {
        match fs::rename(&temporary, path) {
            Ok(()) => return Ok(()),
            Err(_) if attempts < 20 => {
                attempts += 1;
                thread::sleep(Duration::from_millis(10));
            }
            Err(error) => {
                let _ = fs::remove_file(&temporary);
                return Err(error);
            }
        }
    }
}

/// Canonical Windows paths carry a `\\?\` prefix that users should not see.
fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    if let Some(share) = text.strip_prefix(r"\\?\UNC\") { return format!(r"\\{share}"); }
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}

fn recent_files(app: &App) -> Vec<String> {
    fs::read_to_string(app.data_dir.join("recent.txt")).unwrap_or_default()
        .lines().filter(|line| !line.is_empty()).map(str::to_string).collect()
}

fn remember_recent(app: &App, path: &Path) {
    let shown = display_path(path);
    let _guard = app.recent_lock.lock();
    let mut files = recent_files(app);
    files.retain(|file| file.to_lowercase() != shown.to_lowercase());
    files.insert(0, shown);
    files.truncate(MAX_RECENT_FILES);
    if let Err(error) = write_atomic(app, &app.data_dir.join("recent.txt"), files.join("\n").as_bytes()) {
        log_launcher(&app.root, &format!("Could not update recent files: {error}"));
    }
}

fn open_model_path(app: &App, path: &Path) -> Result<(), &'static str> {
    if !path.is_absolute() { return Err("The path must be absolute."); }
    let canonical = fs::canonicalize(path).map_err(|_| "The file does not exist.")?;
    if !canonical.is_file() { return Err("The path is not a file."); }
    if !MODEL_EXTENSIONS.contains(&extension_of(&canonical).as_str()) {
        return Err("Only .glb, .gltf, .obj and .stl files can be opened.");
    }
    remember_recent(app, &canonical);
    *app.model.lock().map_err(|_| "Viewer state is unavailable.")? = Some(canonical);
    log_launcher(&app.root, &format!("Opened model: {}", display_path(path)));
    Ok(())
}

fn session_json(app: &App) -> String {
    let model = app.model.lock().ok().and_then(|model| model.clone())
        .and_then(|path| {
            let metadata = fs::metadata(&path).ok()?;
            let modified = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
            Some(format!(
                "{{\"name\":{},\"path\":{},\"size\":{},\"version\":\"{modified}-{}\"}}",
                json_string(&path.file_name().unwrap_or_default().to_string_lossy()),
                json_string(&display_path(&path)), metadata.len(), metadata.len()
            ))
        });
    let recent = recent_files(app).iter()
        .filter(|file| Path::new(file).is_file())
        .map(|file| format!(
            "{{\"name\":{},\"path\":{}}}",
            json_string(&Path::new(file).file_name().unwrap_or_default().to_string_lossy()),
            json_string(file)
        ))
        .collect::<Vec<_>>();
    format!("{{\"model\":{},\"recent\":[{}]}}", model.unwrap_or_else(|| "null".to_string()), recent.join(","))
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
    request.lines().skip(1).take_while(|line| !line.is_empty()).find_map(|line| {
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

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        let escape = (bytes[index] == b'%').then(|| value.get(index + 1..index + 3)).flatten()
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        match escape {
            Some(byte) => { decoded.push(byte); index += 3; }
            None => { decoded.push(bytes[index]); index += 1; }
        }
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

fn json_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for character in value.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn agent_authorized(request: &str, server_port: u16, token: &str) -> bool {
    let expected_host = format!("127.0.0.1:{server_port}");
    let expected_origin = format!("http://127.0.0.1:{server_port}");
    header_value(request, "host") == Some(expected_host.as_str())
        && header_value(request, "x-glb-agent-token") == Some(token)
        && header_value(request, "origin").map(|origin| origin == expected_origin).unwrap_or(true)
}

/// False once the client has gone away, so a queued command is not handed to a closed tab.
fn client_connected(stream: &TcpStream) -> bool {
    if stream.set_nonblocking(true).is_err() { return false; }
    let alive = match stream.peek(&mut [0u8; 1]) {
        Ok(count) => count > 0,
        Err(error) => error.kind() == io::ErrorKind::WouldBlock,
    };
    stream.set_nonblocking(false).is_ok() && alive
}

fn wait_deadline(query: &str) -> Instant {
    let seconds = query_value(query, "wait").and_then(|value| value.parse::<u64>().ok()).unwrap_or(0);
    Instant::now() + Duration::from_secs(seconds.min(MAX_LONG_POLL_SECONDS))
}

fn handle_agent_request(
    stream: &mut TcpStream,
    method: &str,
    path: &str,
    query: &str,
    request: &str,
    app: &App,
) -> io::Result<()> {
    if !agent_authorized(request, app.port, &app.token) {
        return respond_error(stream, "403 Forbidden", "agent_not_authorized");
    }
    let lock_failed = || io::Error::new(io::ErrorKind::Other, "Agent bridge lock failed.");
    let body = request.split_once("\r\n\r\n").map(|(_, body)| body).unwrap_or("");
    let tick = Duration::from_millis(200);
    match (method, path) {
        ("GET", "/__agent/status") => {
            let queue = app.queue.lock().map_err(|_| lock_failed())?;
            let connected = queue.waiting_pages > 0
                || queue.last_page_poll.map(|at| at.elapsed() < Duration::from_secs(3)).unwrap_or(false);
            respond_json(stream, &format!("{{\"pageConnected\":{connected}}}"))
        }
        ("POST", "/__agent/command") => {
            let request_id = header_value(request, "x-glb-agent-request-id").unwrap_or("");
            if request_id.is_empty() || request_id.len() > 80 || body.is_empty() || body.len() > MAX_AGENT_COMMAND_BODY {
                return respond_error(stream, "400 Bad Request", "invalid_agent_request");
            }
            {
                let mut queue = app.queue.lock().map_err(|_| lock_failed())?;
                if queue.commands.len() >= 32 {
                    return respond_error(stream, "429 Too Many Requests", "agent_queue_full");
                }
                queue.commands.push_back(AgentCommand { request_id: request_id.to_string(), payload: body.to_string() });
            }
            app.queue_changed.notify_all();
            write_response(stream, "202 Accepted", "application/json", b"{\"accepted\":true}", false)
        }
        ("GET", "/__agent/next") => {
            let deadline = wait_deadline(query);
            let mut queue = app.queue.lock().map_err(|_| lock_failed())?;
            queue.waiting_pages += 1;
            let (command, connected) = loop {
                if !client_connected(stream) { break (None, false); }
                if let Some(command) = queue.commands.pop_front() { break (Some(command), true); }
                if Instant::now() >= deadline { break (None, true); }
                queue = app.queue_changed.wait_timeout(queue, tick).map_err(|_| lock_failed())?.0;
            };
            queue.waiting_pages -= 1;
            if connected { queue.last_page_poll = Some(Instant::now()); }
            drop(queue);
            let Some(command) = command else {
                return write_response(stream, "204 No Content", "application/json", b"", false);
            };
            let payload = format!("{{\"requestId\":{},\"payload\":{}}}", json_string(&command.request_id), command.payload);
            let sent = respond_json(stream, &payload);
            if sent.is_err() {
                if let Ok(mut queue) = app.queue.lock() { queue.commands.push_front(command); }
            }
            sent
        }
        ("POST", "/__agent/result") => {
            let request_id = query_value(query, "id").unwrap_or("");
            if request_id.is_empty() || body.is_empty() || body.len() > MAX_AGENT_RESULT_BODY {
                return respond_error(stream, "400 Bad Request", "invalid_agent_result");
            }
            {
                let mut queue = app.queue.lock().map_err(|_| lock_failed())?;
                // Results nobody collected (client gave up) must not pile up.
                if queue.results.len() >= 32 { queue.results.clear(); }
                queue.results.insert(request_id.to_string(), body.to_string());
            }
            app.queue_changed.notify_all();
            write_response(stream, "202 Accepted", "application/json", b"{\"accepted\":true}", false)
        }
        ("GET", "/__agent/result") => {
            let request_id = query_value(query, "id").unwrap_or("");
            let deadline = wait_deadline(query);
            let mut queue = app.queue.lock().map_err(|_| lock_failed())?;
            let result = loop {
                if let Some(result) = queue.results.remove(request_id) { break Some(result); }
                if Instant::now() >= deadline { break None; }
                queue = app.queue_changed.wait_timeout(queue, tick).map_err(|_| lock_failed())?.0;
            };
            drop(queue);
            match result {
                Some(result) => respond_json(stream, &result),
                None => write_response(stream, "204 No Content", "application/json", b"", false),
            }
        }
        _ => respond_error(stream, "404 Not Found", "agent_route_not_found"),
    }
}

fn collect_native_hardware_profile() -> Result<Vec<u8>, String> {
    let executable = env::var_os("NATIVERELAY_EXE").unwrap_or_else(|| "nativerelay".into());
    let mut command = Command::new(executable);
    command
        .args(["hardware", "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // A console helper started by a GUI program would otherwise flash a window.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn().map_err(|_| "could_not_start".to_string())?;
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

fn respond_json(stream: &mut TcpStream, json: &str) -> io::Result<()> {
    write_response(stream, "200 OK", "application/json; charset=utf-8", json.as_bytes(), false)
}

fn respond_error(stream: &mut TcpStream, status: &str, message: &str) -> io::Result<()> {
    write_response(stream, status, "application/json", format!("{{\"error\":{}}}", json_string(message)).as_bytes(), false)
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> io::Result<()> {
    let headers = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(headers.as_bytes())?;
    if !head_only {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn mime_type(path: &Path) -> &'static str {
    match extension_of(path).as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css",
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "json" => "application/json",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}
