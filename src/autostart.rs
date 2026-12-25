//! Khởi động cùng Windows: một dòng trong khoá Run của người dùng hiện tại (không cần quyền admin).

use windows_sys::Win32::System::Registry::*;

const KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const NAME: &str = "QHMeoMeow";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

pub fn enabled() -> bool {
    unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER, wide(KEY).as_ptr(), wide(NAME).as_ptr(), RRF_RT_REG_SZ,
            std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(),
        ) == 0
    }
}

pub fn set(on: bool) {
    unsafe {
        if on {
            let Ok(exe) = std::env::current_exe() else { return };
            // --startup: chỉ hiện con mèo và icon ở khay, không bật cửa sổ
            let command = wide(&format!("\"{}\" --startup", exe.display()));
            RegSetKeyValueW(
                HKEY_CURRENT_USER, wide(KEY).as_ptr(), wide(NAME).as_ptr(), REG_SZ,
                command.as_ptr().cast(), (command.len() * 2) as u32,
            );
        } else {
            RegDeleteKeyValueW(HKEY_CURRENT_USER, wide(KEY).as_ptr(), wide(NAME).as_ptr());
        }
    }
}
