//! Chạy JavaScript bằng Chakra, engine có sẵn trong Windows (có JIT nên nhanh).
//! Chỉ khai báo đúng những hàm cần dùng của chakra.dll.

use std::{ffi::c_void, ptr::null_mut};

type Ref = *mut c_void;

/// 1 = DisableBackgroundWork: không tạo thêm luồng dọn rác / biên dịch
const FLAGS: u32 = 1;

#[link(name = "chakra", kind = "raw-dylib")]
extern "system" {
    fn JsCreateRuntime(attributes: u32, thread_service: Ref, runtime: *mut Ref) -> u32;
    fn JsDisposeRuntime(runtime: Ref) -> u32;
    fn JsCollectGarbage(runtime: Ref) -> u32;
    fn JsCreateContext(runtime: Ref, context: *mut Ref) -> u32;
    fn JsSetCurrentContext(context: Ref) -> u32;
    fn JsRunScript(script: *const u16, source_context: usize, url: *const u16, result: *mut Ref) -> u32;
    fn JsGetGlobalObject(global: *mut Ref) -> u32;
    fn JsGetPropertyIdFromName(name: *const u16, id: *mut Ref) -> u32;
    fn JsGetProperty(object: Ref, id: Ref, value: *mut Ref) -> u32;
    fn JsCallFunction(function: Ref, args: *mut Ref, count: u16, result: *mut Ref) -> u32;
    fn JsDoubleToNumber(value: f64, result: *mut Ref) -> u32;
    fn JsPointerToString(text: *const u16, length: usize, result: *mut Ref) -> u32;
    fn JsStringToPointer(value: Ref, text: *mut *const u16, length: *mut usize) -> u32;
    fn JsGetTypedArrayStorage(array: Ref, buffer: *mut *mut u8, bytes: *mut u32, kind: *mut i32, size: *mut i32) -> u32;
    fn JsGetAndClearException(exception: *mut Ref) -> u32;
    fn JsConvertValueToString(value: Ref, result: *mut Ref) -> u32;
}

pub enum Arg<'a> {
    Num(f64),
    Text(&'a str),
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Một runtime Chakra, chỉ dùng trên luồng đã tạo ra nó.
pub struct Js {
    runtime: Ref,
}

impl Js {
    pub fn new() -> Option<Self> {
        unsafe {
            let mut runtime = null_mut();
            if JsCreateRuntime(FLAGS, null_mut(), &mut runtime) != 0 {
                return None;
            }
            let js = Self { runtime };
            let mut context = null_mut();
            (JsCreateContext(runtime, &mut context) == 0 && JsSetCurrentContext(context) == 0).then_some(js)
        }
    }

    pub fn run(&self, source: &str) -> Option<()> {
        unsafe {
            let mut result = null_mut();
            check(JsRunScript(wide(source).as_ptr(), 0, wide("meo.js").as_ptr(), &mut result))
        }
    }

    pub fn collect(&self) {
        unsafe { JsCollectGarbage(self.runtime) };
    }

    /// Gọi một hàm toàn cục.
    fn invoke(&self, name: &str, args: &[Arg]) -> Option<Ref> {
        unsafe {
            let (mut global, mut id, mut function) = (null_mut(), null_mut(), null_mut());
            check(JsGetGlobalObject(&mut global))?;
            check(JsGetPropertyIdFromName(wide(name).as_ptr(), &mut id))?;
            check(JsGetProperty(global, id, &mut function))?;
            // phần tử đầu là "this"; mảng nằm trên stack để bộ dọn rác nhìn thấy
            let mut values: [Ref; 16] = [global; 16];
            assert!(args.len() < values.len(), "quá nhiều tham số cho {name}");
            for (slot, arg) in values[1..].iter_mut().zip(args) {
                match arg {
                    Arg::Num(n) => check(JsDoubleToNumber(*n, slot))?,
                    Arg::Text(t) => {
                        let text = wide(t);
                        check(JsPointerToString(text.as_ptr(), text.len() - 1, slot))?;
                    }
                }
            }
            let mut result = null_mut();
            check(JsCallFunction(function, values.as_mut_ptr(), args.len() as u16 + 1, &mut result))?;
            Some(result)
        }
    }

    pub fn call(&self, name: &str, args: &[Arg]) {
        self.invoke(name, args);
    }

    /// Hàm trả về Float64Array.
    pub fn call_numbers(&self, name: &str, args: &[Arg], out: &mut Vec<f64>) -> Option<()> {
        out.clear();
        let value = self.invoke(name, args)?;
        unsafe {
            let (mut buffer, mut bytes, mut kind, mut size) = (null_mut(), 0, 0, 0);
            check(JsGetTypedArrayStorage(value, &mut buffer, &mut bytes, &mut kind, &mut size))?;
            out.extend_from_slice(std::slice::from_raw_parts(buffer.cast::<f64>(), bytes as usize / 8));
        }
        Some(())
    }

    /// Hàm trả về chuỗi.
    pub fn call_text(&self, name: &str) -> String {
        self.invoke(name, &[]).and_then(|v| unsafe { text_of(v) }).unwrap_or_default()
    }
}

unsafe fn text_of(value: Ref) -> Option<String> {
    let (mut text, mut length) = (std::ptr::null(), 0);
    (JsStringToPointer(value, &mut text, &mut length) == 0)
        .then(|| String::from_utf16_lossy(std::slice::from_raw_parts(text, length)))
}

fn check(code: u32) -> Option<()> {
    if code == 0 {
        return Some(());
    }
    unsafe {
        let (mut exception, mut message) = (null_mut(), null_mut());
        if JsGetAndClearException(&mut exception) == 0 && JsConvertValueToString(exception, &mut message) == 0 {
            eprintln!("JavaScript: {}", text_of(message).unwrap_or_default());
        } else {
            eprintln!("Chakra error {code:#x}");
        }
    }
    None
}

impl Drop for Js {
    fn drop(&mut self) {
        unsafe {
            JsSetCurrentContext(null_mut());
            JsDisposeRuntime(self.runtime);
        }
    }
}
