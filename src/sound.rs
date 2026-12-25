//! Tiếng của mèo desktop. Chỉ giải mã đúng tiếng đang phát, rảnh thì đóng thiết bị âm thanh.

use std::{collections::HashMap, io::Cursor, time::{Duration, Instant}};

use rodio::{Decoder, DeviceSinkBuilder, MixerDeviceSink, Player, Source};

macro_rules! clips {
    ($($name:literal),* $(,)?) => {
        fn clip(name: &str) -> Option<&'static [u8]> {
            Some(match name {
                $($name => include_bytes!(concat!("../ui/mp3/", $name, ".mp3")),)*
                _ => return None,
            })
        }
    };
}
clips!(
    "arf1", "arf2", "arf3", "bark1", "bark2", "bark3", "bark4", "boof1", "boof2", "dogsleep",
    "drop", "fall", "hamsleep", "meow1", "meow2", "meow3", "meow4", "mew1", "mew2", "munch",
    "nibble", "pant", "pat", "pats", "peep1", "peep2", "purr", "rabbitsleep", "roll", "rub",
    "ruff1", "ruff2", "ruff3", "sleep", "squeak1", "squeak2", "squeak3", "squeak4", "thump1",
    "thump2", "thump3", "thumplow1", "thumplow2",
);

/// (điểm bắt đầu, thời lượng) của đoạn lặp, tính bằng giây
fn loop_span(name: &str) -> (f32, f32) {
    let length = match name {
        "roll" => 0.46,
        "purr" => 8.03263,
        "sleep" => 5.37363,
        "pant" => 2.02249,
        "dogsleep" => 5.93,
        "hamsleep" => 4.25333,
        "nibble" => 2.071,
        "munch" => 2.27601,
        _ => 3.47172,
    };
    (0.1, length)
}

#[derive(Default)]
pub struct Sound {
    /// 1.0 = đúng độ to của file gốc (file gốc khá nhỏ)
    volume: f32,
    device: Option<MixerDeviceSink>,
    once: Vec<Player>,
    loops: HashMap<String, Player>,
    quiet_since: Option<Instant>,
}

impl Sound {
    fn player(&mut self) -> Option<Player> {
        if self.device.is_none() {
            let mut device = DeviceSinkBuilder::open_default_sink().ok()?;
            device.log_on_drop(false);
            self.device = Some(device);
        }
        Some(Player::connect_new(self.device.as_ref()?.mixer()))
    }

    pub fn set_volume(&mut self, volume: f32) {
        self.volume = volume;
        for player in self.once.iter().chain(self.loops.values()) {
            player.set_volume(volume);
        }
    }

    /// Lệnh từ desk.js: "play|start|stop <tên> <tốc độ>"
    pub fn handle(&mut self, event: &str, muted: bool) {
        let mut parts = event.split(' ');
        let (Some(kind), Some(name)) = (parts.next(), parts.next()) else { return };
        let rate: f32 = parts.next().and_then(|r| r.parse().ok()).unwrap_or(1.0);
        if kind == "stop" {
            self.loops.remove(name);
            return;
        }
        if muted {
            return;
        }
        let Some(data) = clip(name) else { return };
        let Ok(source) = Decoder::new_mp3(Cursor::new(data)) else { return };
        let Some(player) = self.player() else { return };
        player.set_volume(self.volume);
        if kind == "play" {
            player.append(source.speed(rate));
            self.once.push(player);
        } else {
            let (start, length) = loop_span(name);
            player.append(
                source
                    .skip_duration(Duration::from_secs_f32(start))
                    .take_duration(Duration::from_secs_f32(length))
                    .buffered()
                    .repeat_infinite()
                    .speed(rate)
                    .fade_in(Duration::from_millis(500)),
            );
            self.loops.insert(name.to_owned(), player);
        }
    }

    pub fn silence(&mut self) {
        self.once.clear();
        self.loops.clear();
    }

    /// Đóng thiết bị âm thanh sau 10 giây im lặng.
    pub fn tidy(&mut self) {
        self.once.retain(|p| !p.empty());
        if self.once.is_empty() && self.loops.is_empty() {
            let since = *self.quiet_since.get_or_insert_with(Instant::now);
            if since.elapsed() > Duration::from_secs(10) {
                self.device = None;
            }
        } else {
            self.quiet_since = None;
        }
    }
}
