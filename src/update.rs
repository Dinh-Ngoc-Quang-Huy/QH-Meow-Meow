//! Tự cập nhật từ GitHub Releases.
//! Bản cài đặt: tải file cài mới, đối chiếu SHA-256 rồi cài im lặng.
//! Bản chạy rời (không qua cài đặt): chỉ báo có bản mới.

use std::{
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc::{self, RecvTimeoutError, Sender},
    time::Duration,
};

use sha2::{Digest, Sha256};

const REPO: &str = "Dinh-Ngoc-Quang-Huy/QH-Meow-Meow";
const SETUP: &str = "QHMeoMeow-Setup.exe";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const NO_WINDOW: u32 = 0x0800_0000;

pub enum Status {
    Latest,
    /// Có bản mới nhưng phải tự tải ở trang phát hành
    Manual(String),
    /// Đã tải xong và kiểm tra đúng, chờ cài
    Ready(PathBuf),
    Failed,
}

pub fn releases_page() -> String {
    format!("https://github.com/{REPO}/releases/latest")
}

/// Kiểm tra sau khi mở app 15 giây, rồi mỗi 6 giờ. Gửi () để kiểm tra ngay.
pub fn start(data_dir: PathBuf, report: impl Fn(Status, bool) + Send + 'static) -> Sender<()> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let mut wait = Duration::from_secs(15);
        loop {
            let manual = match receiver.recv_timeout(wait) {
                Ok(()) => true,
                Err(RecvTimeoutError::Timeout) => false,
                Err(RecvTimeoutError::Disconnected) => return,
            };
            wait = Duration::from_secs(6 * 60 * 60);
            let status = check(&data_dir, manual).unwrap_or(Status::Failed);
            let line = match &status {
                Status::Latest => "da la ban moi nhat".to_string(),
                Status::Manual(v) => format!("co ban {v}, can tai tay"),
                Status::Ready(file) => format!("da tai {}", file.display()),
                Status::Failed => "khong kiem tra duoc".to_string(),
            };
            let _ = std::fs::write(data_dir.join("update.log"), format!("v{VERSION}: {line}\n"));
            report(status, manual);
        }
    });
    sender
}

fn curl(args: &[&str]) -> Option<Vec<u8>> {
    let system = std::env::var_os("SystemRoot")?;
    let output = Command::new(Path::new(&system).join("System32\\curl.exe"))
        .args(["-sSfL", "--proto", "=https", "--connect-timeout", "20", "-A", "QHMeoMeow"])
        .args(args)
        .creation_flags(NO_WINDOW)
        .output()
        .ok()?;
    output.status.success().then_some(output.stdout)
}

/// "v1.2.3" -> [1, 2, 3]
fn numbers(version: &str) -> Vec<u32> {
    version.trim_start_matches('v').split('.').map(|part| part.parse().unwrap_or(0)).collect()
}

fn check(data_dir: &Path, manual: bool) -> Option<Status> {
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let release: serde_json::Value = serde_json::from_slice(&curl(&["--max-time", "30", &url])?).ok()?;
    let tag = release["tag_name"].as_str()?;
    if numbers(tag) <= numbers(VERSION) {
        return Some(Status::Latest);
    }

    let installed = std::env::current_exe().ok()?.with_file_name("unins000.exe").exists();
    // Bản nào đã cài thử mà không lên được thì không tự cài lại mãi
    let tried = data_dir.join("update-tried");
    let tried_before = std::fs::read_to_string(&tried).is_ok_and(|old| old == tag);
    let asset = release["assets"].as_array()?.iter().find(|a| a["name"] == SETUP);
    let (Some(asset), true) = (asset, installed && (manual || !tried_before)) else {
        return Some(Status::Manual(tag.to_string()));
    };

    let link = asset["browser_download_url"].as_str()?;
    if !link.starts_with(&format!("https://github.com/{REPO}/releases/download/")) {
        return None;
    }
    // Không có mã kiểm tra thì không chạy file tải về
    let expected = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    let file = data_dir.join(SETUP);
    curl(&["--max-time", "600", "-o", file.to_str()?, link])?;
    let actual: String = Sha256::digest(std::fs::read(&file).ok()?).iter().map(|b| format!("{b:02x}")).collect();
    if !actual.eq_ignore_ascii_case(expected) {
        let _ = std::fs::remove_file(&file);
        return None;
    }
    std::fs::write(tried, tag).ok()?;
    Some(Status::Ready(file))
}

/// Chạy file cài ở chế độ im lặng; file cài sẽ tự mở lại app.
pub fn install(setup: &Path) -> bool {
    Command::new(setup)
        .args(["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"])
        .spawn()
        .is_ok()
}

pub fn open_releases_page() {
    let _ = Command::new("explorer.exe").arg(releases_page()).spawn();
}
