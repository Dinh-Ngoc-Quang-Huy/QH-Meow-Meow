//! Con mèo trên desktop, không dùng trình duyệt: Chakra chạy hành vi,
//! tiny-skia vẽ, cửa sổ nhỏ trong suốt đi theo con mèo và chuột bấm xuyên qua.

use std::time::Instant;

use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Mask, Paint, PathBuilder, Pixmap, Stroke, Transform,
};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, SIZE},
    Foundation::{LPARAM, RECT},
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        HiDpi::GetDpiForSystem,
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON, VK_VOLUME_DOWN, VK_VOLUME_UP,
        },
        WindowsAndMessaging::*,
    },
};

use crate::{
    js::{Arg, Js},
    sound::Sound,
    wheel,
};

/// Cài đặt của con mèo, do main.rs giữ và lưu lại.
#[derive(Clone, Copy)]
pub struct Options {
    pub sound: bool,
    /// 1.0 = 100%
    pub volume: f32,
    /// Tự đi lòng vòng, không theo chuột
    pub free: bool,
}

unsafe extern "system" fn add_screen(monitor: HMONITOR, _: HDC, _: *mut RECT, list: LPARAM) -> i32 {
    let mut info: MONITORINFO = std::mem::zeroed();
    info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
    if GetMonitorInfoW(monitor, &mut info) != 0 {
        (*(list as *mut Vec<RECT>)).push(info.rcWork);
    }
    1
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Cửa sổ trong suốt từng pixel (layered window) cùng vùng nhớ ảnh của nó.
struct Surface {
    hwnd: HWND,
    dc: HDC,
    bitmap: HBITMAP,
    old: HGDIOBJ,
    bits: *mut u8,
    width: i32,
    height: i32,
}

impl Surface {
    /// `clickable`: phần có hình bắt được chuột, phần trong suốt vẫn bấm xuyên qua.
    fn new(width: i32, height: i32, title: &str, clickable: bool) -> Option<Self> {
        unsafe {
            let class = wide("QHMeoMeowPet");
            let instance = GetModuleHandleW(std::ptr::null());
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(DefWindowProcW);
            wc.hInstance = instance;
            wc.lpszClassName = class.as_ptr();
            wc.hCursor = LoadCursorW(std::ptr::null_mut(), IDC_HAND);
            RegisterClassW(&wc); // lần sau báo đã đăng ký, không sao
            let through = if clickable { 0 } else { WS_EX_TRANSPARENT };
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | through | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class.as_ptr(),
                wide(title).as_ptr(),
                WS_POPUP,
                0, 0, width, height,
                std::ptr::null_mut(), std::ptr::null_mut(), instance, std::ptr::null(),
            );
            if hwnd.is_null() {
                return None;
            }
            let dc = CreateCompatibleDC(std::ptr::null_mut());
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            info.bmiHeader.biWidth = width;
            info.bmiHeader.biHeight = -height; // hàng đầu nằm trên
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            let mut bits = std::ptr::null_mut();
            let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            if bitmap.is_null() {
                DeleteDC(dc);
                DestroyWindow(hwnd);
                return None;
            }
            let old = SelectObject(dc, bitmap);
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            Some(Self { hwnd, dc, bitmap, old, bits: bits.cast(), width, height })
        }
    }

    fn present(&self, pixmap: &Pixmap, left: i32, top: i32) {
        let source = pixmap.data();
        // Windows cần BGRA, tiny-skia cho RGBA (đều đã nhân alpha)
        let target = unsafe { std::slice::from_raw_parts_mut(self.bits, source.len()) };
        for (out, px) in target.chunks_exact_mut(4).zip(source.chunks_exact(4)) {
            out.copy_from_slice(&[px[2], px[1], px[0], px[3]]);
        }
        let position = POINT { x: left, y: top };
        let size = SIZE { cx: self.width, cy: self.height };
        let origin = POINT { x: 0, y: 0 };
        let blend = BLENDFUNCTION {
            BlendOp: AC_SRC_OVER as u8,
            BlendFlags: 0,
            SourceConstantAlpha: 255,
            AlphaFormat: AC_SRC_ALPHA as u8,
        };
        unsafe {
            UpdateLayeredWindow(self.hwnd, std::ptr::null_mut(), &position, &size, self.dc, &origin, 0, &blend, ULW_ALPHA);
        }
    }

    fn show(&self, visible: bool) {
        unsafe { ShowWindow(self.hwnd, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE }) };
    }

    fn raise(&self) {
        unsafe {
            SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }
}

impl Drop for Surface {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.dc, self.old);
            DeleteObject(self.bitmap);
            DeleteDC(self.dc);
            DestroyWindow(self.hwnd);
        }
    }
}

/// Vẽ dãy lệnh canvas do desk.js ghi lại.
fn render(pixmap: &mut Pixmap, ops: &[f64]) {
    pixmap.fill(Color::TRANSPARENT);
    let (width, height) = (pixmap.width(), pixmap.height());
    let mut path: Vec<(u8, [f32; 6])> = Vec::new();
    let mut mask: Option<Mask> = None;
    let mut saved: Vec<Option<Mask>> = Vec::new();
    let mut i = 0;
    let take = |n: usize, i: &mut usize| {
        let mut values = [0f32; 7];
        for value in values.iter_mut().take(n) {
            *value = ops.get(*i).copied().unwrap_or(0.0) as f32;
            *i += 1;
        }
        values
    };
    let build = |path: &[(u8, [f32; 6])]| {
        let mut b = PathBuilder::new();
        for &(verb, p) in path {
            match verb {
                0 => b.move_to(p[0], p[1]),
                1 => b.line_to(p[0], p[1]),
                2 => b.quad_to(p[0], p[1], p[2], p[3]),
                3 => b.cubic_to(p[0], p[1], p[2], p[3], p[4], p[5]),
                _ => b.close(),
            }
        }
        b.finish()
    };
    let paint = |c: &[f32; 7]| {
        let mut paint = Paint::default();
        paint.set_color_rgba8(c[0] as u8, c[1] as u8, c[2] as u8, (c[3] * 255.0).round() as u8);
        paint.anti_alias = true;
        paint
    };

    while i < ops.len() {
        let op = ops[i] as u8;
        i += 1;
        match op {
            0..=3 => {
                let n = [2, 2, 4, 6][op as usize];
                let v = take(n, &mut i);
                path.push((op, [v[0], v[1], v[2], v[3], v[4], v[5]]));
            }
            4 => path.push((4, [0.0; 6])),
            5 => {
                let c = take(4, &mut i);
                if let Some(p) = build(&path) {
                    pixmap.fill_path(&p, &paint(&c), FillRule::Winding, Transform::identity(), mask.as_ref());
                }
            }
            6 => {
                let c = take(7, &mut i);
                let stroke = Stroke {
                    width: c[4],
                    line_cap: [LineCap::Butt, LineCap::Round, LineCap::Square][(c[5] as usize).min(2)],
                    line_join: [LineJoin::Miter, LineJoin::Round, LineJoin::Bevel][(c[6] as usize).min(2)],
                    ..Stroke::default()
                };
                if let Some(p) = build(&path) {
                    pixmap.stroke_path(&p, &paint(&c), &stroke, Transform::identity(), mask.as_ref());
                }
            }
            7 => {
                if let Some(p) = build(&path) {
                    match &mut mask {
                        Some(m) => m.intersect_path(&p, FillRule::Winding, true, Transform::identity()),
                        None => {
                            mask = Mask::new(width, height).map(|mut m| {
                                m.fill_path(&p, FillRule::Winding, true, Transform::identity());
                                m
                            });
                        }
                    }
                }
            }
            8 => saved.push(mask.clone()),
            9 => mask = saved.pop().unwrap_or(None),
            _ => path.clear(),
        }
    }
}

pub struct Pet {
    js: Js,
    surface: Surface,
    pixmap: Pixmap,
    yarn: Surface,
    yarn_pixmap: Pixmap,
    yarn_ops: Vec<f64>,
    yarn_front: bool,
    /// đang nắm kéo mèo
    dragging: bool,
    sound: Sound,
    ops: Vec<f64>,
    last_ops: Vec<f64>,
    /// Lúc được phép vẽ khung kế tiếp (ms)
    next_frame: f64,
    started: Instant,
    last: f64,
    dpi: f64,
    origin: (i32, i32),
    cursor: (i32, i32),
    keys: [bool; 5],
    ticks: u32,
    free: bool,
}

impl Pet {
    pub fn new(coat: &str) -> Option<Self> {
        let dpi = unsafe { GetDpiForSystem() } as f64 / 96.0;
        let (width, height) = ((320.0 * dpi) as i32, (280.0 * dpi) as i32);
        let yarn_size = ((150.0 * dpi) as i32, (90.0 * dpi) as i32);
        let js = Js::new()?;
        js.run("var globalThis = this;")?; // Chakra cũ chưa có sẵn
        js.run(include_str!("../ui/cat.min.js"))?;
        js.run(include_str!("../ui/desk.js"))?;
        let mut pet = Self {
            js,
            // cuộn len tạo trước để con mèo nằm trên nó
            yarn: Surface::new(yarn_size.0, yarn_size.1, "QHMeoMeow Yarn", false)?,
            yarn_pixmap: Pixmap::new(yarn_size.0 as u32, yarn_size.1 as u32)?,
            yarn_ops: Vec::new(),
            yarn_front: false,
            dragging: false,
            surface: Surface::new(width, height, "QHMeoMeow Pet", true)?,
            pixmap: Pixmap::new(width as u32, height as u32)?,
            sound: Sound::default(),
            ops: Vec::new(),
            last_ops: Vec::new(),
            next_frame: 0.0,
            started: Instant::now(),
            last: 0.0,
            dpi,
            origin: (0, 0),
            cursor: (0, 0),
            keys: [false; 5],
            ticks: 0,
            free: false,
        };
        wheel::start();
        wheel::take(); // bỏ phần cuộn cũ
        pet.yarn.show(false);
        pet.set_coat(coat);
        Some(pet)
    }

    fn now(&self) -> f64 {
        self.started.elapsed().as_secs_f64() * 1000.0
    }

    /// Vị trí chuột theo toạ độ của con mèo (tính trên toàn bộ các màn hình).
    fn mouse(&self) -> Option<(i32, i32)> {
        let mut point = POINT { x: 0, y: 0 };
        (unsafe { GetCursorPos(&mut point) } != 0)
            .then(|| (point.x - self.origin.0, point.y - self.origin.1))
    }

    fn css(&self, p: (i32, i32)) -> (f64, f64) {
        (p.0 as f64 / self.dpi, p.1 as f64 / self.dpi)
    }

    /// Xếp lại thứ tự: cuộn len nằm trước hay sau con mèo.
    fn stack(&self) {
        if self.yarn_front {
            self.surface.raise();
            self.yarn.raise();
        } else {
            self.yarn.raise();
            self.surface.raise();
        }
    }

    /// Chuột có đang nằm trên hình con mèo không (tính cả độ trong suốt).
    fn over_cat(&self, cursor: (i32, i32)) -> bool {
        if self.last_ops.len() < 2 {
            return false;
        }
        let x = cursor.0 - self.last_ops[0] as i32;
        let y = cursor.1 - self.last_ops[1] as i32;
        x >= 0
            && y >= 0
            && self.pixmap.pixel(x as u32, y as u32).is_some_and(|p| p.alpha() > 120)
    }

    /// Tạo (lại) con mèo với bộ lông đã chọn.
    pub fn set_coat(&mut self, coat: &str) {
        let (x, y, w, h) = unsafe {
            (
                GetSystemMetrics(SM_XVIRTUALSCREEN),
                GetSystemMetrics(SM_YVIRTUALSCREEN),
                GetSystemMetrics(SM_CXVIRTUALSCREEN),
                GetSystemMetrics(SM_CYVIRTUALSCREEN),
            )
        };
        self.origin = (x, y);
        self.cursor = self.mouse().unwrap_or((w / 2, h / 2));
        self.sound.silence();
        let ((width, height), (mx, my), now) = (self.css((w, h)), self.css(self.cursor), self.now());
        use Arg::{Num, Text};
        self.js.call("start", &[Text(coat), Num(width), Num(height), Num(mx), Num(my), Num(now)]);

        // Vùng làm việc của từng màn hình, để thả tự do không đi vào chỗ trống
        let mut areas: Vec<RECT> = Vec::new();
        unsafe {
            EnumDisplayMonitors(std::ptr::null_mut(), std::ptr::null(), Some(add_screen), &mut areas as *mut _ as LPARAM);
        }
        let screens: String = areas
            .iter()
            .map(|r| {
                let (x, y) = self.css((r.left - x, r.top - y));
                let (w, h) = self.css((r.right - r.left, r.bottom - r.top));
                format!("{x},{y},{w},{h};")
            })
            .collect();
        self.js.call("setScreens", &[Text(&screens)]);
        self.free = false;
        self.dragging = false;
        self.last_ops.clear();
    }

    /// Đọc chuột, cho mèo nhúc nhích, vẽ và phát tiếng.
    /// Gọi thường xuyên; mỗi giây vẽ tối đa khoảng 30 khung.
    /// `app_focused`: đang bấm trong cửa sổ app thì không kêu tiếng vỗ lần nữa.
    pub fn tick(&mut self, options: Options, app_focused: bool) {
        use Arg::{Num, Text};
        let now = self.now();
        let keys = [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON, VK_VOLUME_UP, VK_VOLUME_DOWN]
            .map(|key| unsafe { GetAsyncKeyState(key as i32) } < 0);
        let pressed: [bool; 5] = std::array::from_fn(|i| keys[i] && !self.keys[i]);
        self.keys = keys;
        // Cú bấm phải được báo ngay, còn lại đợi đến lượt khung hình
        let released = self.dragging && !keys[0];
        if now < self.next_frame && !pressed.contains(&true) && !released {
            return;
        }
        let dt = ((now - self.last) / 1000.0).min(0.1);
        self.last = now;

        let cursor = self.mouse().unwrap_or(self.cursor);
        let (mx, my) = self.css(cursor);
        let moved = cursor != self.cursor;
        self.cursor = cursor;
        if options.free != self.free {
            self.free = options.free;
            let on = if self.free { 1.0 } else { 0.0 };
            self.js.call("setFree", &[Num(on), Num(mx), Num(my)]);
            if !self.free {
                self.js.call("move", &[Num(mx), Num(my), Num(now)]);
            }
        }
        let scrolled = wheel::take();
        // Thả tự do thì mèo không quan tâm tới chuột
        // Bấm trái ngay trên mình mèo là nắm nó lên
        let mut pressed = pressed;
        if pressed[0] && self.over_cat(cursor) {
            pressed[0] = false;
            self.dragging = true;
            self.js.call("grabCat", &[Num(mx), Num(my), Num(now)]);
        }
        if self.dragging {
            if keys[0] {
                self.js.call("dragTo", &[Num(mx), Num(my)]);
            } else {
                self.dragging = false;
                self.js.call("dropCat", &[Num(mx), Num(my), Num(now)]);
            }
        }
        if moved && !self.free {
            self.js.call("move", &[Num(mx), Num(my), Num(now)]);
        }
        for (i, side) in ["left", "right", "both"].into_iter().enumerate() {
            if pressed[i] && !self.free {
                self.js.call("press", &[Text(side), Num(mx), Num(my), Num(now)]);
            }
        }
        if scrolled != 0 && !self.free {
            self.js.call("wheel", &[Num(scrolled as f64), Num(now)]);
        }
        if pressed[3] || pressed[4] {
            self.js.call("call", &[Num(if pressed[3] { 1.0 } else { 0.0 }), Num(now)]);
        }

        let (w, h) = (self.surface.width, self.surface.height);
        let size = [Num(dt), Num(now), Num(self.dpi), Num(w as f64), Num(h as f64)];
        let mut ops = std::mem::take(&mut self.ops);
        self.js.call_numbers("frame", &size, &mut ops);

        self.sound.set_volume(options.volume);
        for event in self.js.call_text("takeEvents").lines() {
            if app_focused && event.starts_with("play pat") {
                continue;
            }
            self.sound.handle(event, !options.sound);
        }
        if !options.sound {
            self.sound.silence();
        }
        self.sound.tidy();

        let (yw, yh) = (self.yarn.width, self.yarn.height);
        let mut yarn = std::mem::take(&mut self.yarn_ops);
        let had_yarn = !yarn.is_empty();
        self.js.call_numbers("yarnFrame", &[Num(self.dpi), Num(yw as f64), Num(yh as f64)], &mut yarn);
        if yarn.len() > 2 {
            render(&mut self.yarn_pixmap, &yarn[2..]);
            self.yarn.present(&self.yarn_pixmap, yarn[0] as i32 + self.origin.0, yarn[1] as i32 + self.origin.1);
        }
        let front = self.js.call_text("yarnFront") == "1";
        if had_yarn != !yarn.is_empty() || front != self.yarn_front {
            self.yarn_front = front;
            self.yarn.show(!yarn.is_empty());
            self.stack();
        }
        self.yarn_ops = yarn;

        // Hình không đổi thì không vẽ lại
        if ops.len() > 2 && ops != self.last_ops {
            render(&mut self.pixmap, &ops[2..]);
            self.surface.present(&self.pixmap, ops[0] as i32 + self.origin.0, ops[1] as i32 + self.origin.1);
            std::mem::swap(&mut ops, &mut self.last_ops);
        }
        self.ops = ops;

        let resting = !self.free && self.js.call_text("restingText") == "1";
        let delay = if self.dragging {
            15.0
        } else if resting && self.yarn_ops.is_empty() {
            90.0
        } else {
            30.0
        };
        self.next_frame = now + delay;

        self.ticks = self.ticks.wrapping_add(1);
        if self.ticks % 60 == 0 {
            self.stack();
        }
        // Dọn bộ nhớ của engine vài giây một lần để RAM không phình
        if self.ticks % 120 == 0 {
            self.js.collect();
        }
    }
}
