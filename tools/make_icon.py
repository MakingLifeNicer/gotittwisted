"""Draws src/app.ico and site/icon.png: a house at night with some windows lit."""
from PIL import Image, ImageDraw
S = 1024
im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle((0, 0, S - 1, S - 1), 220, fill="#1a2040")
d.polygon([(110, 450), (512, 150), (914, 450)], fill="#5a68b8")
d.rectangle((200, 450, 824, 860), fill="#5a68b8")
for i, (x, y) in enumerate([(270, 500), (430, 500), (590, 500), (270, 680), (430, 680), (590, 680)]):
    d.rounded_rectangle((x + 10, y, x + 144, y + 140), 14, fill="#ffcf70" if i < 4 else "#1a2040")
big = im.resize((256, 256), Image.LANCZOS)
big.save("src/app.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
big.save("site/icon.png", optimize=True)
