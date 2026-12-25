"""Tạo icon.ico từ MeowMeow.png: bỏ nền xám, giữ con mèo và viền trắng. Cần Pillow."""
import pathlib
from PIL import Image, ImageChops, ImageDraw, ImageFilter

here = pathlib.Path(__file__).parent
image = Image.open(here / "MeowMeow.png").convert("RGBA").resize((1024, 1024), Image.LANCZOS)

# Nền xám = các điểm không trắng nối liền với mép ảnh
r, g, b, _ = image.split()
gray = ImageChops.darker(ImageChops.darker(r, g), b).point(lambda v: 255 if v > 205 else 0)
for corner in [(x, y) for i in range(0, 1024, 8) for x, y in ((i, 0), (i, 1023), (0, i), (1023, i))]:
    if gray.getpixel(corner) == 0:
        ImageDraw.floodfill(gray, corner, 128)
mask = gray.point(lambda v: 0 if v == 128 else 255)
# gọt các chi tiết nhọn bám bên ngoài viền, rồi thu vào một chút cho mép sạch
mask = mask.filter(ImageFilter.MinFilter(61)).filter(ImageFilter.MaxFilter(61)).filter(ImageFilter.MinFilter(5))
# viền xám lem ở sát mép dưới
clean = ImageChops.darker(ImageChops.darker(r, g), b).point(lambda v: 255 if v > 232 else 0)
mask.paste(ImageChops.darker(mask, clean).crop((0, 990, 1024, 1024)), (0, 990))
image.putalpha(mask.filter(ImageFilter.GaussianBlur(1)))

# Cắt sát con mèo cho icon to nhất có thể, giữ khung vuông
image = image.crop(mask.getbbox())
side = max(image.size)
square = Image.new("RGBA", (side, side))
square.paste(image, ((side - image.width) // 2, (side - image.height) // 2))
square = square.resize((256, 256), Image.LANCZOS)
square.save(here / "icon.png")
square.save(here / "icon.ico", sizes=[(s, s) for s in (16, 20, 24, 32, 40, 48, 64, 128, 256)])
