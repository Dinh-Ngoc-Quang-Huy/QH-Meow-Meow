# QHMeoMeow

Con mèo nhỏ sống trên màn hình Windows: đi theo chuột, tự đi dạo, chơi cuộn len và kêu meo.

## Tải về

**[Tải QHMeoMeow-Setup.exe](https://github.com/Dinh-Ngoc-Quang-Huy/QH-Meow-Meow/releases/latest/download/QHMeoMeow-Setup.exe)** (Windows 10/11 64-bit)

Cài cho riêng người dùng hiện tại, không cần quyền admin. File chưa ký số nên SmartScreen có thể hỏi: chọn **More info → Run anyway**.

## Cách dùng

- Bấm X: app xuống khay hệ thống, mèo vẫn chạy. Chuột trái vào icon để mở lại.
- Chuột phải vào icon: Mở, bật/tắt mèo, thả tự do, tiếng, khởi động cùng Windows, kiểm tra cập nhật, Thoát.
- **Giữ chuột trái trên mình mèo để kéo** nó đi chỗ khác. Thả ra nó nằm yên; bấm vào nó thì theo chuột lại.
- **Thả tự do:** mèo tự đi khắp màn hình, tự làm trò, lâu lâu chơi cuộn len.
- Lăn con lăn chuột để mèo lăn. Kéo thanh **Âm lượng** (0–400%).
- Đổi thú ngay trong cửa sổ app.

## Tự cập nhật

Bản cài đặt kiểm tra trang Releases sau khi mở và mỗi 6 giờ. Có bản mới thì tải về, đối chiếu SHA-256, cài im lặng rồi mở lại. Bản chạy rời chỉ báo trong menu.

## Build và phát hành

Cần Rust (msvc), Inno Setup 6 và GitHub CLI.

```powershell
cargo build --release
```

Phát hành bản mới: đổi `version` trong `Cargo.toml`, commit, rồi chạy:

```powershell
.\release.ps1
```

## Kỹ thuật

Mèo desktop vẽ thuần Rust, chạy hành vi bằng Chakra có sẵn trong Windows, RAM khoảng 21 MB. Cửa sổ app dùng WebView2 (Windows 11 có sẵn).

## Nguồn

Bộ xương, hoạt ảnh và âm thanh: Cat cursor của @bitan_builds, thuộc quyền của tác giả gốc.
