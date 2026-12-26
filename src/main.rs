// Ẩn cửa sổ console khi chạy bản release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod autostart;
mod js;
mod pet;
mod sound;
mod update;
mod wheel;

use std::{
    borrow::Cow,
    path::PathBuf,
    time::{Duration, Instant},
};

use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::IconExtWindows,
    window::{Icon as WindowIcon, Window, WindowBuilder},
};
use tray_icon::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    Icon, MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_ALREADY_EXISTS},
    System::Threading::{CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE},
};
use wry::{http, WebContext, WebView, WebViewBuilder};

pub enum UserEvent {
    Show,
    TogglePet,
    ToggleSound,
    ToggleFree,
    ToggleKennel,
    ToggleFence,
    ToggleBox,
    ToggleSquare,
    ToggleCapture,
    ToggleBell,
    ToggleSing,
    Toy(String),
    Rope(u32),
    ToggleAutostart,
    CheckUpdate,
    Update(update::Status, bool),
    Volume(u32),
    SyncPet,
    Coat(String),
    Quit,
}

/// Giao diện được nhúng thẳng vào file exe, không cần file rời.
fn asset(path: &str) -> Option<(&'static [u8], &'static str)> {
    Some(match path {
        "/" | "/index.html" => (include_bytes!("../ui/index.html"), "text/html; charset=utf-8"),
        "/cat.min.js" => (include_bytes!("../ui/cat.min.js"), "text/javascript; charset=utf-8"),
        "/pets.js" => (include_bytes!("../ui/pets.js"), "text/javascript; charset=utf-8"),
        "/kennel.js" => (include_bytes!("../ui/kennel.js"), "text/javascript; charset=utf-8"),
        "/sounds.js" => (include_bytes!("../ui/sounds.js"), "text/javascript; charset=utf-8"),
        _ => return None,
    })
}

fn webview_builder<'a>(context: &'a mut WebContext, page: &str) -> WebViewBuilder<'a> {
    WebViewBuilder::new_with_web_context(context)
        .with_custom_protocol("app".into(), |_id, request| {
            let (status, body, mime) = match asset(request.uri().path()) {
                Some((body, mime)) => (200, body, mime),
                None => (404, &b""[..], "text/plain"),
            };
            http::Response::builder()
                .status(status)
                .header("Content-Type", mime)
                .body(Cow::Borrowed(body))
                .unwrap()
        })
        .with_url(format!("app://localhost/{page}"))
        // Chỉ cho mở giao diện của app, không điều hướng ra web
        .with_navigation_handler(|url| url.starts_with("http://app.localhost/"))
}

fn open_webview(
    window: &Window,
    context: &mut WebContext,
    proxy: EventLoopProxy<UserEvent>,
) -> wry::Result<WebView> {
    webview_builder(context, "index.html")
        // Nút bật/tắt trong giao diện gửi tin về đây
        .with_ipc_handler(move |request| {
            let event = match request.body().as_str() {
                "pet:toggle" => UserEvent::TogglePet,
                "pet:query" => UserEvent::SyncPet,
                "sound:toggle" => UserEvent::ToggleSound,
                "free:toggle" => UserEvent::ToggleFree,
                "kennel:toggle" => UserEvent::ToggleKennel,
                "fence:toggle" => UserEvent::ToggleFence,
                "box:toggle" => UserEvent::ToggleBox,
                "square:toggle" => UserEvent::ToggleSquare,
                "capture:toggle" => UserEvent::ToggleCapture,
                "bell:toggle" => UserEvent::ToggleBell,
                "sing:toggle" => UserEvent::ToggleSing,
                "autostart:toggle" => UserEvent::ToggleAutostart,
                other => match other.split_once(':') {
                    Some(("coat", coat)) if coat.len() < 20 => UserEvent::Coat(coat.to_owned()),
                    Some(("volume", n)) => match n.parse::<u32>() {
                        Ok(n) => UserEvent::Volume(n.min(MAX_VOLUME)),
                        Err(_) => return,
                    },
                    Some(("toy", kind)) => UserEvent::Toy(kind.to_owned()),
                    Some(("rope", n)) => match n.parse::<u32>() {
                        Ok(n) => UserEvent::Rope(n.clamp(ROPE.0, ROPE.1)),
                        Err(_) => return,
                    },
                    _ => return,
                },
            };
            let _ = proxy.send_event(event);
        })
        .build(window)
}

const MAX_VOLUME: u32 = 400;
/// Chiều dài dây cột: ngắn nhất, dài nhất
const ROPE: (u32, u32) = (80, 400);

/// Tạo con mèo và đặt chuồng vào chỗ cũ.
fn spawn_pet(coat: &str, kennel: &(String, bool), bell_at: &str) -> Option<pet::Pet> {
    let mut pet = pet::Pet::new(coat)?;
    if let Some((x, y)) = kennel.0.split_once(',') {
        if let (Ok(x), Ok(y)) = (x.parse(), y.parse()) {
            pet.kennel_at = (x, y);
        }
    }
    pet.tied = kennel.1;
    if let Some((x, y)) = bell_at.split_once(',') {
        if let (Ok(x), Ok(y)) = (x.parse(), y.parse()) {
            pet.bell_at = (x, y);
        }
    }
    Some(pet)
}

fn show_state(webview: &Option<WebView>, pet: bool, options: pet::Options) {
    if let Some(webview) = webview {
        let _ = webview.evaluate_script(&format!(
            "window.setPet && setPet({pet}); window.setSound && setSound({}); window.setFree && setFree({}); window.setVolume && setVolume({}); window.setAutostart && setAutostart({}); window.setKennel && setKennel({}); window.setRope && setRope({}); window.setFence && setFence({}); window.setBox && setBox({}); window.setSquare && setSquare({}); window.setCapture && setCapture({}); window.setBell && setBell({}); window.setSing && setSing({})",
            options.sound,
            options.free,
            (options.volume * 100.0).round(),
            autostart::enabled(),
            options.kennel,
            options.rope,
            options.fence,
            options.boxed,
            options.square,
            options.hide_capture,
            options.bell,
            options.sing
        ));
    }
}

/// Trả về false nếu app đã chạy sẵn (khi đó báo cho bản kia hiện cửa sổ).
fn claim_single_instance(wake: bool, on_second_run: impl Fn() + Send + 'static) -> bool {
    let name: Vec<u16> = "Local\\QHMeoMeow.Show\0".encode_utf16().collect();
    unsafe {
        let event = CreateEventW(std::ptr::null(), 0, 0, name.as_ptr());
        if event.is_null() {
            return true;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            if wake {
                SetEvent(event);
            }
            return false;
        }
        let event = event as usize;
        std::thread::spawn(move || {
            while WaitForSingleObject(event as _, INFINITE) == 0 {
                on_second_run();
            }
        });
    }
    true
}

fn main() {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();

    // Được Windows gọi lúc đăng nhập (hoặc sau khi cập nhật): không bật cửa sổ
    let startup = std::env::args().any(|arg| arg == "--startup");
    let proxy = event_loop.create_proxy();
    if !claim_single_instance(!startup, move || {
        let _ = proxy.send_event(UserEvent::Show);
    }) {
        return;
    }
    // File cài đặt nhìn vào đây để biết app còn đang chạy
    let running: Vec<u16> = "QHMeoMeow.Running\0".encode_utf16().collect();
    unsafe { CreateMutexW(std::ptr::null(), 0, running.as_ptr()) };

    // Icon số 1 là icon đã gắn vào exe trong build.rs
    let window = WindowBuilder::new()
        .with_title("QHMeoMeow")
        .with_visible(!startup)
        .with_inner_size(LogicalSize::new(760.0, 520.0))
        .with_min_inner_size(LogicalSize::new(560.0, 420.0))
        .with_window_icon(WindowIcon::from_resource(1, None).ok())
        .build(&event_loop)
        .expect("khong tao duoc cua so");

    let data_dir = std::env::var_os("LOCALAPPDATA")
        .map(|dir| PathBuf::from(dir).join("QHMeoMeow"))
        .unwrap_or_else(|| std::env::temp_dir().join("QHMeoMeow"));
    // Có file này nghĩa là người dùng đã tắt con mèo trên desktop
    let off_flag = data_dir.join("pet-off");
    let mute_flag = data_dir.join("mute");
    let coat_file = data_dir.join("coat");
    let free_flag = data_dir.join("free");
    let volume_file = data_dir.join("volume");
    let volume = std::fs::read_to_string(&volume_file)
        .ok()
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(200)
        .min(MAX_VOLUME);
    let kennel_flag = data_dir.join("kennel-on");
    let rope_file = data_dir.join("rope");
    let kennel_file = data_dir.join("kennel-at");
    let tied_flag = data_dir.join("tied");
    // (vị trí chuồng "x,y", đang bị cột)
    let mut kennel = (std::fs::read_to_string(&kennel_file).unwrap_or_default(), tied_flag.exists());
    let rope = std::fs::read_to_string(&rope_file)
        .ok()
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or(180)
        .clamp(ROPE.0, ROPE.1);
    let fence_flag = data_dir.join("fence");
    let box_flag = data_dir.join("box");
    let square_flag = data_dir.join("square");
    let capture_flag = data_dir.join("hide-capture");
    let bell_flag = data_dir.join("bell-on");
    // Có file này nghĩa là đã tắt mèo hát
    let sing_off = data_dir.join("sing-off");
    let bell_file = data_dir.join("bell-at");
    let mut bell_at = std::fs::read_to_string(&bell_file).unwrap_or_default();
    let mut options = pet::Options {
        bell: bell_flag.exists(),
        sing: !sing_off.exists(),
        square: square_flag.exists(),
        hide_capture: capture_flag.exists(),
        fence: fence_flag.exists(),
        boxed: box_flag.exists(),
        kennel: kennel_flag.exists(),
        rope: rope as f32,
        sound: !mute_flag.exists(),
        volume: volume as f32 / 100.0,
        free: free_flag.exists(),
    };
    let mut coat = std::fs::read_to_string(&coat_file).unwrap_or_else(|_| "black".into());
    let _ = std::fs::create_dir_all(&data_dir);
    let update_proxy = event_loop.create_proxy();
    let check_now = update::start(data_dir.clone(), move |status, manual| {
        let _ = update_proxy.send_event(UserEvent::Update(status, manual));
    });
    let mut context = WebContext::new(Some(data_dir));
    let ipc_proxy = event_loop.create_proxy();
    let mut webview = (!startup).then(|| {
        open_webview(&window, &mut context, ipc_proxy.clone()).expect("may chua co Microsoft Edge WebView2 Runtime")
    });

    // Menu khi chuột phải vào icon ở khay hệ thống
    let open_item = MenuItem::new("Mở QHMeoMeow", true, None);
    let quit_item = MenuItem::new("Thoát", true, None);
    let pet_item = CheckMenuItem::new("Mèo đi theo chuột", true, !off_flag.exists(), None);
    let sound_item = CheckMenuItem::new("Tiếng mèo", true, !mute_flag.exists(), None);
    let free_item = CheckMenuItem::new("Thả tự do", true, options.free, None);
    let autostart_item = CheckMenuItem::new("Khởi động cùng Windows", true, autostart::enabled(), None);
    let update_text = format!("Kiểm tra cập nhật (đang dùng v{})", update::VERSION);
    let update_item = MenuItem::new(&update_text, true, None);
    // Đã biết có bản mới phải tải tay: bấm vào là mở trang phát hành
    let mut manual_download = false;
    let kennel_item = CheckMenuItem::new("Chuồng cho thú cưng", true, options.kennel, None);
    let capture_item = CheckMenuItem::new("Ẩn khi chụp màn hình", true, options.hide_capture, None);
    let menu = Menu::new();
    menu.append_items(&[
        &open_item, &pet_item, &free_item, &kennel_item, &capture_item, &sound_item, &PredefinedMenuItem::separator(),
        &autostart_item, &update_item, &PredefinedMenuItem::separator(), &quit_item,
    ])
    .expect("khong tao duoc menu");

    let (open_id, quit_id) = (open_item.id().clone(), quit_item.id().clone());
    let pet_id = pet_item.id().clone();
    let sound_id = sound_item.id().clone();
    let free_id = free_item.id().clone();
    let kennel_id = kennel_item.id().clone();
    let capture_id = capture_item.id().clone();
    let (autostart_id, update_id) = (autostart_item.id().clone(), update_item.id().clone());
    let proxy = event_loop.create_proxy();
    MenuEvent::set_event_handler(Some(move |event: MenuEvent| {
        if event.id == open_id {
            let _ = proxy.send_event(UserEvent::Show);
        } else if event.id == quit_id {
            let _ = proxy.send_event(UserEvent::Quit);
        } else if event.id == pet_id {
            let _ = proxy.send_event(UserEvent::TogglePet);
        } else if event.id == sound_id {
            let _ = proxy.send_event(UserEvent::ToggleSound);
        } else if event.id == free_id {
            let _ = proxy.send_event(UserEvent::ToggleFree);
        } else if event.id == capture_id {
            let _ = proxy.send_event(UserEvent::ToggleCapture);
        } else if event.id == kennel_id {
            let _ = proxy.send_event(UserEvent::ToggleKennel);
        } else if event.id == autostart_id {
            let _ = proxy.send_event(UserEvent::ToggleAutostart);
        } else if event.id == update_id {
            let _ = proxy.send_event(UserEvent::CheckUpdate);
        }
    }));
    let proxy = event_loop.create_proxy();
    TrayIconEvent::set_event_handler(Some(move |event| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = event
        {
            let _ = proxy.send_event(UserEvent::Show);
        }
    }));

    let mut tray = None;
    let mut pet: Option<pet::Pet> = None;

    event_loop.run(move |event, _, control_flow| {
        if *control_flow == ControlFlow::Exit {
            return;
        }
        match event {
            Event::NewEvents(tao::event::StartCause::Init) => {
                tray = TrayIconBuilder::new()
                    .with_tooltip("QHMeoMeow")
                    .with_icon(Icon::from_resource(1, None).expect("thieu icon"))
                    .with_menu(Box::new(menu.clone()))
                    .with_menu_on_left_click(false)
                    .build()
                    .ok();
                if !off_flag.exists() {
                    pet = spawn_pet(&coat, &kennel, &bell_at);
                }
                pet_item.set_checked(pet.is_some());
            }
            Event::UserEvent(UserEvent::TogglePet) => {
                if pet.take().is_some() {
                    let _ = std::fs::write(&off_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&off_flag);
                    pet = spawn_pet(&coat, &kennel, &bell_at);
                }
                pet_item.set_checked(pet.is_some());
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::SyncPet) => show_state(&webview, pet.is_some(), options),
            Event::UserEvent(UserEvent::ToggleFree) => {
                options.free = !options.free;
                if options.free {
                    let _ = std::fs::write(&free_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&free_flag);
                }
                free_item.set_checked(options.free);
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::ToggleKennel) => {
                options.kennel = !options.kennel;
                if options.kennel {
                    let _ = std::fs::write(&kennel_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&kennel_flag);
                }
                kennel_item.set_checked(options.kennel);
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::ToggleFence) => {
                options.fence = !options.fence;
                if options.fence {
                    let _ = std::fs::write(&fence_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&fence_flag);
                }
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::ToggleBox) => {
                options.boxed = !options.boxed;
                if options.boxed {
                    let _ = std::fs::write(&box_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&box_flag);
                }
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::Toy(kind)) => {
                if let Some(pet) = &mut pet {
                    pet.give_toy(&kind);
                }
            }
            Event::UserEvent(UserEvent::ToggleSquare) => {
                options.square = !options.square;
                if options.square {
                    let _ = std::fs::write(&square_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&square_flag);
                }
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::ToggleCapture) => {
                options.hide_capture = !options.hide_capture;
                if options.hide_capture {
                    let _ = std::fs::write(&capture_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&capture_flag);
                }
                capture_item.set_checked(options.hide_capture);
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::ToggleBell) => {
                options.bell = !options.bell;
                if options.bell {
                    let _ = std::fs::write(&bell_flag, b"");
                } else {
                    let _ = std::fs::remove_file(&bell_flag);
                }
                show_state(&webview, pet.is_some(), options);
                if let Some(pet) = &mut pet {
                    pet.tick(options, window.is_focused());
                    if options.bell {
                        pet.give_toy("bell");
                    }
                }
            }
            Event::UserEvent(UserEvent::ToggleSing) => {
                options.sing = !options.sing;
                if options.sing {
                    let _ = std::fs::remove_file(&sing_off);
                } else {
                    let _ = std::fs::write(&sing_off, b"");
                }
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::Rope(n)) => {
                options.rope = n as f32;
                let _ = std::fs::write(&rope_file, n.to_string());
            }
            Event::UserEvent(UserEvent::ToggleAutostart) => {
                autostart::set(!autostart::enabled());
                autostart_item.set_checked(autostart::enabled());
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::CheckUpdate) => {
                if manual_download {
                    update::open_releases_page();
                } else {
                    update_item.set_text("Đang kiểm tra cập nhật…");
                    let _ = check_now.send(());
                }
            }
            Event::UserEvent(UserEvent::Update(status, manual)) => {
                manual_download = false;
                match status {
                    update::Status::Ready(setup) => {
                        if update::install(&setup) {
                            tray = None;
                            webview = None;
                            pet = None;
                            *control_flow = ControlFlow::Exit;
                        }
                    }
                    update::Status::Manual(version) => {
                        manual_download = true;
                        update_item.set_text(format!("Có bản mới {version} (bấm để tải)"));
                    }
                    update::Status::Latest if manual => update_item.set_text(format!("Đã là bản mới nhất (v{})", update::VERSION)),
                    update::Status::Failed if manual => update_item.set_text("Không kiểm tra được, bấm để thử lại"),
                    _ => update_item.set_text(&update_text),
                }
            }
            Event::UserEvent(UserEvent::Volume(n)) => {
                options.volume = n as f32 / 100.0;
                let _ = std::fs::write(&volume_file, n.to_string());
            }
            Event::UserEvent(UserEvent::ToggleSound) => {
                options.sound = !options.sound;
                if options.sound {
                    let _ = std::fs::remove_file(&mute_flag);
                } else {
                    let _ = std::fs::write(&mute_flag, b"");
                }
                sound_item.set_checked(options.sound);
                show_state(&webview, pet.is_some(), options);
            }
            Event::UserEvent(UserEvent::Coat(new)) => {
                if new != coat {
                    coat = new;
                    let _ = std::fs::write(&coat_file, &coat);
                    if let Some(pet) = &mut pet {
                        pet.set_coat(&coat);
                    }
                }
            }
            Event::MainEventsCleared => {
                if let Some(pet) = &mut pet {
                    pet.tick(options, window.is_focused());
                    // Nhớ chỗ đặt chuồng và chuyện đang bị cột cho lần mở sau
                    let (x, y) = pet.bell_at;
                    let at = format!("{x:.0},{y:.0}");
                    if x >= 0.0 && at != bell_at {
                        let _ = std::fs::write(&bell_file, &at);
                        bell_at = at;
                    }
                    let (x, y) = pet.kennel_at;
                    let at = format!("{x:.0},{y:.0}");
                    if x >= 0.0 && at != kennel.0 {
                        let _ = std::fs::write(&kennel_file, &at);
                        kennel.0 = at;
                    }
                    if pet.tied != kennel.1 {
                        if pet.tied {
                            let _ = std::fs::write(&tied_flag, b"");
                        } else {
                            let _ = std::fs::remove_file(&tied_flag);
                        }
                        kennel.1 = pet.tied;
                    }
                }
            }
            // Bấm X: ẩn xuống khay và đóng trình duyệt nhúng để trả lại RAM
            Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. }
                if window_id == window.id() =>
            {
                if tray.is_some() {
                    window.set_visible(false);
                    webview = None;
                } else {
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(UserEvent::Show) => {
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
                if webview.is_none() {
                    webview = open_webview(&window, &mut context, ipc_proxy.clone()).ok();
                }
            }
            Event::UserEvent(UserEvent::Quit) => {
                tray = None; // gỡ icon trước khi thoát
                webview = None;
                pet = None;
                *control_flow = ControlFlow::Exit;
            }
            _ => {}
        }
        // Chỉ thức dậy liên tục khi con mèo đang bật
        if *control_flow != ControlFlow::Exit {
            *control_flow = if pet.is_some() {
                ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(8))
            } else {
                ControlFlow::Wait
            };
        }
    });
}
