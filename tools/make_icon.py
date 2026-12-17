"""Draws src/app.ico and site/icon.png: a coin with a heart, on green."""
from PIL import Image, ImageDraw
S = 1024
im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle((0, 0, S - 1, S - 1), 220, fill="#16453A")
d.ellipse((172, 172, 852, 852), fill="#F4B63F")
import math
pts = []
for i in range(721):
    t = math.radians(i / 2)
    pts.append((512 + 12.6 * 16 * math.sin(t) ** 3, 500 - 12.6 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))))
d.polygon(pts, fill="#16453A")
im.resize((256, 256), Image.LANCZOS).save("src/app.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
im.resize((256, 256), Image.LANCZOS).save("site/icon.png", optimize=True)
