//! Con mèo trên desktop, không dùng trình duyệt: Chakra chạy hành vi,
//! tiny-skia vẽ, cửa sổ nhỏ trong suốt đi theo con mèo và chuột bấm xuyên qua.

use std::time::Instant;

use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Mask, Paint, PathBuilder, Pixmap, Stroke, Transform,
};
use windows_sys::Win32::System::{ProcessStatus::K32EmptyWorkingSet, Threading::GetCurrentProcess};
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
    /// Hiện chuồng
    pub kennel: bool,
    /// Chiều dài dây cột hoặc bán kính hàng rào (px ở màn hình 100%)
    pub rope: f32,
    /// Dùng hàng rào thay cho dây
    pub fence: bool,
    /// Chuồng là thùng carton
    pub boxed: bool,
    /// Hàng rào hình vuông (không thì tròn)
    pub square: bool,
    /// Không cho ảnh chụp, quay, chia sẻ màn hình thấy pet
    pub hide_capture: bool,
    /// Đặt cái chuông ra màn hình
    pub bell: bool,
    /// Mèo thỉnh thoảng ngồi hát karaoke
    pub sing: bool,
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

unsafe fn dib(dc: HDC, width: i32, height: i32) -> Option<(HBITMAP, *mut u8)> {
    let mut info: BITMAPINFO = std::mem::zeroed();
    info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    info.bmiHeader.biWidth = width;
    info.bmiHeader.biHeight = -height; // hàng đầu nằm trên
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    let mut bits = std::ptr::null_mut();
    let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
    (!bitmap.is_null()).then(|| (bitmap, bits.cast()))
}

/// Một lớp hình phụ (chuồng, dây): cửa sổ riêng, chỉ vẽ lại khi hình đổi.
struct Layer {
    surface: Surface,
    pixmap: Pixmap,
    ops: Vec<f64>,
    last: Vec<f64>,
    visible: bool,
}

impl Layer {
    fn new(width: i32, height: i32, title: &str, clickable: bool) -> Option<Self> {
        let surface = Surface::new(width, height, title, clickable)?;
        surface.show(false);
        let pixmap = Pixmap::new(width as u32, height as u32)?;
        Some(Self { surface, pixmap, ops: Vec::new(), last: Vec::new(), visible: false })
    }

    /// `ops` bắt đầu bằng góc trái trên; nếu `sized` thì kèm cả rộng và cao.
    /// Trả về true khi lớp vừa hiện hoặc vừa ẩn.
    fn update(&mut self, sized: bool, origin: (i32, i32)) -> bool {
        let head = if sized { 4 } else { 2 };
        let visible = self.ops.len() > head;
        if visible && self.ops != self.last {
            if sized {
                let (w, h) = ((self.ops[2] as i32).clamp(64, 4096), (self.ops[3] as i32).clamp(64, 4096));
                if (w, h) != (self.surface.width, self.surface.height) {
                    let Some(pixmap) = Pixmap::new(w as u32, h as u32) else { return false };
                    if !self.surface.resize(w, h) {
                        return false;
                    }
                    self.pixmap = pixmap;
                }
            }
            render(&mut self.pixmap, &self.ops[head..]);
            self.surface.present(&self.pixmap, self.ops[0] as i32 + origin.0, self.ops[1] as i32 + origin.1);
            self.last.clone_from(&self.ops);
        }
        let changed = visible != self.visible;
        if changed {
            self.visible = visible;
            self.surface.show(visible);
        }
        changed
    }

    /// Chuột có nằm trên phần có hình không.
    fn hit(&self, cursor: (i32, i32)) -> bool {
        if !self.visible || self.last.len() < 2 {
            return false;
        }
        let (x, y) = (cursor.0 - self.last[0] as i32, cursor.1 - self.last[1] as i32);
        x >= 0 && y >= 0 && self.pixmap.pixel(x as u32, y as u32).is_some_and(|p| p.alpha() > 120)
    }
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
            let Some((bitmap, bits)) = dib(dc, width, height) else {
                DeleteDC(dc);
                DestroyWindow(hwnd);
                return None;
            };
            let old = SelectObject(dc, bitmap);
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            Some(Self { hwnd, dc, bitmap, old, bits, width, height })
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

    /// Đổi cỡ ảnh: tạo lại vùng nhớ, giữ nguyên cửa sổ.
    fn resize(&mut self, width: i32, height: i32) -> bool {
        if (width, height) == (self.width, self.height) {
            return true;
        }
        unsafe {
            let Some((bitmap, bits)) = dib(self.dc, width, height) else { return false };
            SelectObject(self.dc, bitmap);
            DeleteObject(self.bitmap);
            (self.bitmap, self.bits, self.width, self.height) = (bitmap, bits, width, height);
        }
        true
    }

    /// Ẩn cửa sổ này khỏi ảnh chụp màn hình (Windows 10 2004 trở lên); mắt vẫn thấy.
    fn hide_from_capture(&self, hidden: bool) {
        let affinity = if hidden { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
        unsafe { SetWindowDisplayAffinity(self.hwnd, affinity) };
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
    house: Layer,
    rope: Layer,
    fence_back: Layer,
    fence_front: Layer,
    bell: Layer,
    bell_front: bool,
    /// Chỗ đặt chuông (toạ độ của con mèo); main.rs đọc để lưu lại
    pub bell_at: (f64, f64),
    /// Đang kéo chuông: (lệch x, lệch y, chuột lúc bấm x, y)
    bell_drag: Option<(f64, f64, f64, f64)>,
    bell_sent: Option<(bool, f64, f64)>,
    sing_sent: Option<bool>,
    next_trim: f64,
    house_front: bool,
    /// Chân chuồng (toạ độ của con mèo); main.rs đọc để lưu lại
    pub kennel_at: (f64, f64),
    pub tied: bool,
    /// Đang kéo chuồng: khoảng cách từ chuột tới chân chuồng
    kennel_drag: Option<(f64, f64)>,
    /// Lần cuối đã báo cho desk.js
    kennel_sent: Option<(bool, f64, f64, f32, bool, bool, bool)>,
    hidden_from_capture: bool,
    sound: Sound,
    areas: Vec<RECT>,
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
        js.run(include_str!("../ui/pets.js"))?;
        js.run(include_str!("../ui/desk.js"))?;
        js.run(include_str!("../ui/kennel.js"))?;
        let house_size = ((170.0 * dpi) as i32, (150.0 * dpi) as i32);
        let mut pet = Self {
            js,
            // rào sau, chuồng và dây tạo trước để nằm dưới con mèo
            fence_back: Layer::new(64, 64, "QHMeoMeow Fence", false)?,
            fence_front: Layer::new(64, 64, "QHMeoMeow Fence Front", false)?,
            bell: Layer::new((100.0 * dpi) as i32, (72.0 * dpi) as i32, "QHMeoMeow Bell", true)?,
            bell_front: false,
            bell_at: (-1.0, -1.0),
            bell_drag: None,
            bell_sent: None,
            sing_sent: None,
            next_trim: 8_000.0,
            house: Layer::new(house_size.0, house_size.1, "QHMeoMeow Kennel", true)?,
            rope: Layer::new(64, 64, "QHMeoMeow Rope", false)?,
            house_front: false,
            kennel_at: (-1.0, -1.0),
            tied: false,
            kennel_drag: None,
            kennel_sent: None,
            hidden_from_capture: false,
            // cuộn len tạo trước để con mèo nằm trên nó
            yarn: Surface::new(yarn_size.0, yarn_size.1, "QHMeoMeow Yarn", false)?,
            yarn_pixmap: Pixmap::new(yarn_size.0 as u32, yarn_size.1 as u32)?,
            yarn_ops: Vec::new(),
            yarn_front: false,
            dragging: false,
            surface: Surface::new(width, height, "QHMeoMeow Pet", true)?,
            pixmap: Pixmap::new(width as u32, height as u32)?,
            sound: Sound::default(),
            areas: Vec::new(),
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
        self.fence_back.surface.raise();
        if !self.bell_front {
            self.bell.surface.raise();
        }
        if !self.house_front {
            self.house.surface.raise();
        }
        self.rope.surface.raise();
        if self.yarn_front {
            self.surface.raise();
            self.yarn.raise();
        } else {
            self.yarn.raise();
            self.surface.raise();
        }
        if self.house_front {
            self.house.surface.raise();
        }
        if self.bell_front {
            self.bell.surface.raise();
        }
        self.fence_front.surface.raise();
    }

    /// Đặt chuồng vào chỗ đã lưu; chỗ đó không còn trên màn hình nào thì về góc phải dưới.
    fn place(&self, (x, y): (f64, f64), left_of_corner: f64) -> (f64, f64) {
        let areas = &self.areas;
        let inside = areas.iter().any(|r| {
            let (l, t) = self.css((r.left - self.origin.0, r.top - self.origin.1));
            let (right, bottom) = self.css((r.right - self.origin.0, r.bottom - self.origin.1));
            x >= l && x <= right && y >= t && y <= bottom
        });
        if inside {
            return (x, y);
        }
        let mut work: RECT = unsafe { std::mem::zeroed() };
        unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, (&mut work as *mut RECT).cast(), 0) };
        let (x, y) = self.css((work.right - self.origin.0, work.bottom - self.origin.1));
        (x - left_of_corner, y - 30.0)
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
        self.areas = areas;
        self.kennel_sent = None;
        self.kennel_drag = None;
        self.bell_sent = None;
        self.sing_sent = None;
        self.bell_drag = None;
        self.bell.last.clear();
        self.house.last.clear();
        self.fence_back.last.clear();
        self.fence_front.last.clear();
        self.free = false;
        self.dragging = false;
        self.last_ops.clear();
    }

    /// Đưa một món đồ chơi ("any" = món nào cũng được).
    pub fn give_toy(&mut self, kind: &str) {
        let now = self.now();
        self.js.call("giveToy", &[Arg::Text(kind), Arg::Num(now)]);
        self.next_frame = 0.0;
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
        let released = (self.dragging || self.kennel_drag.is_some() || self.bell_drag.is_some()) && !keys[0];
        if now < self.next_frame && !pressed.contains(&true) && !released {
            return;
        }
        if options.hide_capture != self.hidden_from_capture {
            self.hidden_from_capture = options.hide_capture;
            let surfaces = [
                &self.surface,
                &self.yarn,
                &self.house.surface,
                &self.rope.surface,
                &self.fence_back.surface,
                &self.fence_front.surface,
                &self.bell.surface,
            ];
            for surface in surfaces {
                surface.hide_from_capture(options.hide_capture);
            }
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
        // Chuông: kéo thì dời chỗ, bấm một cái thì kêu
        if pressed[0] && options.bell && self.bell.hit(cursor) {
            pressed[0] = false;
            self.bell_drag = Some((self.bell_at.0 - mx, self.bell_at.1 - my, mx, my));
        }
        if let Some((dx, dy, x0, y0)) = self.bell_drag {
            let moved = (mx - x0).hypot(my - y0) > 5.0;
            if keys[0] {
                if moved {
                    self.bell_at = (mx + dx, my + dy);
                }
            } else {
                self.bell_drag = None;
                if !moved {
                    self.js.call("ringBell", &[Num(now)]);
                }
            }
        }
        if self.bell_drag.is_none() && options.bell {
            self.bell_at = self.place(self.bell_at, 260.0);
        }
        let bell = (options.bell, self.bell_at.0, self.bell_at.1);
        if self.bell_sent != Some(bell) {
            self.bell_sent = Some(bell);
            self.js.call("setBell", &[Num(if bell.0 { 1.0 } else { 0.0 }), Num(bell.1), Num(bell.2)]);
        }
        // Bấm trái lên chuồng là kéo chuồng đi
        if pressed[0] && options.kennel && self.house.hit(cursor) {
            pressed[0] = false;
            self.kennel_drag = Some((self.kennel_at.0 - mx, self.kennel_at.1 - my));
        }
        if let Some((dx, dy)) = self.kennel_drag {
            if keys[0] {
                self.kennel_at = (mx + dx, my + dy);
            } else {
                self.kennel_drag = None;
            }
        }
        if self.kennel_drag.is_none() && options.kennel {
            self.kennel_at = self.place(self.kennel_at, 120.0);
        }
        let wanted = (options.kennel, self.kennel_at.0, self.kennel_at.1, options.rope, options.fence, options.boxed, options.square);
        if self.kennel_sent != Some(wanted) {
            self.kennel_sent = Some(wanted);
            let flag = |b: bool| if b { 1.0 } else { 0.0 };
            self.js.call(
                "setKennel",
                &[
                    Num(flag(wanted.0)),
                    Num(wanted.1),
                    Num(wanted.2),
                    Num(wanted.3 as f64),
                    Num(flag(self.tied)),
                    Num(flag(wanted.4)),
                    Num(flag(wanted.5)),
                    Num(flag(wanted.6)),
                ],
            );
        }
        if self.sing_sent != Some(options.sing) {
            self.sing_sent = Some(options.sing);
            self.js.call("setSinging", &[Num(if options.sing { 1.0 } else { 0.0 }), Num(now)]);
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

        self.tied = self.js.call_text("isTied") == "1";
        let (hw, hh) = (self.house.surface.width, self.house.surface.height);
        self.js.call_numbers("kennelFrame", &[Num(self.dpi), Num(hw as f64), Num(hh as f64)], &mut self.house.ops);
        self.js.call_numbers("ropeFrame", &[Num(self.dpi)], &mut self.rope.ops);
        let house_changed = self.house.update(false, self.origin);
        let rope_changed = self.rope.update(true, self.origin);
        self.js.call_numbers("fenceFrame", &[Num(self.dpi), Num(0.0)], &mut self.fence_back.ops);
        self.js.call_numbers("fenceFrame", &[Num(self.dpi), Num(1.0)], &mut self.fence_front.ops);
        let back_changed = self.fence_back.update(true, self.origin);
        let front_changed = self.fence_front.update(true, self.origin);
        let (bw, bh) = (self.bell.surface.width, self.bell.surface.height);
        self.js.call_numbers("bellFrame", &[Num(self.dpi), Num(bw as f64), Num(bh as f64)], &mut self.bell.ops);
        let bell_changed = self.bell.update(false, self.origin);
        let bell_front = self.js.call_text("bellFront") == "1";
        let house_front = self.js.call_text("kennelFront") == "1";
        if house_changed || rope_changed || back_changed || front_changed || bell_changed
            || house_front != self.house_front || bell_front != self.bell_front
        {
            self.house_front = house_front;
            self.bell_front = bell_front;
            self.stack();
        }

        // Hình không đổi thì không vẽ lại
        if ops.len() > 2 && ops != self.last_ops {
            render(&mut self.pixmap, &ops[2..]);
            self.surface.present(&self.pixmap, ops[0] as i32 + self.origin.0, ops[1] as i32 + self.origin.1);
            std::mem::swap(&mut ops, &mut self.last_ops);
        }
        self.ops = ops;

        let resting = !self.free && self.js.call_text("restingText") == "1";
        // Đang di chuyển thì vẽ mỗi nhịp đồng hồ (~60 hình/giây): 30 hình/giây bị
        // giật không đều, mắt thấy thành hai con chồng lên nhau
        let delay = if self.dragging || self.kennel_drag.is_some() || self.bell_drag.is_some() || self.js.call_text("movingText") == "1" {
            12.0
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
        // Thỉnh thoảng trả các trang nhớ đang để không về cho Windows. Theo đồng hồ chứ
        // không theo số khung: lúc đang chạy nhảy khung dày hơn lúc ngủ nhiều lần
        if now >= self.next_trim {
            self.next_trim = now + 20_000.0;
            unsafe { K32EmptyWorkingSet(GetCurrentProcess()) };
        }
    }
}
