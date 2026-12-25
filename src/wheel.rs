//! Đọc con lăn chuột ở mọi nơi bằng Raw Input, trên một luồng riêng
//! nên không làm chuột bị trễ (không dùng hook).

use std::sync::{
    atomic::{AtomicI32, Ordering},
    Once,
};

use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::{Input::*, WindowsAndMessaging::*},
};

static DELTA: AtomicI32 = AtomicI32::new(0);

/// Lượng cuộn từ lần đọc trước (một nấc = 120, dương là lăn lên).
pub fn take() -> i32 {
    DELTA.swap(0, Ordering::Relaxed)
}

unsafe extern "system" fn procedure(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if message == WM_INPUT {
        let mut input: RAWINPUT = std::mem::zeroed();
        let mut size = std::mem::size_of::<RAWINPUT>() as u32;
        let header = std::mem::size_of::<RAWINPUTHEADER>() as u32;
        let read = GetRawInputData(lparam as HRAWINPUT, RID_INPUT, (&mut input as *mut RAWINPUT).cast(), &mut size, header);
        if read != u32::MAX && input.header.dwType == RIM_TYPEMOUSE {
            let buttons = input.data.mouse.Anonymous.Anonymous;
            if buttons.usButtonFlags & 0x0800 != 0 {
                // RI_MOUSE_WHEEL
                DELTA.fetch_add(buttons.usButtonData as i16 as i32, Ordering::Relaxed);
            }
        }
    }
    DefWindowProcW(hwnd, message, wparam, lparam)
}

pub fn start() {
    static STARTED: Once = Once::new();
    STARTED.call_once(|| {
        std::thread::spawn(|| unsafe {
            let class: Vec<u16> = "QHMeoMeowWheel\0".encode_utf16().collect();
            let instance = GetModuleHandleW(std::ptr::null());
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(procedure);
            wc.hInstance = instance;
            wc.lpszClassName = class.as_ptr();
            RegisterClassW(&wc);
            let hwnd = CreateWindowExW(
                0, class.as_ptr(), class.as_ptr(), 0, 0, 0, 0, 0,
                HWND_MESSAGE, std::ptr::null_mut(), instance, std::ptr::null(),
            );
            let device = RAWINPUTDEVICE { usUsagePage: 1, usUsage: 2, dwFlags: RIDEV_INPUTSINK, hwndTarget: hwnd };
            if hwnd.is_null() || RegisterRawInputDevices(&device, 1, std::mem::size_of::<RAWINPUTDEVICE>() as u32) == 0 {
                return;
            }
            let mut message: MSG = std::mem::zeroed();
            while GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) > 0 {
                DispatchMessageW(&message);
            }
        });
    });
}
