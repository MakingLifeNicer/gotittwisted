"""Renders video/scene.html to site/demo.mp4, site/demo.webm and site/demo.jpg.

python video/render.py            full render, 60 frames a second
python video/render.py sheet OUT  a contact sheet of key moments
Needs: pip install playwright pillow, and ffmpeg on the PATH.
"""
import io, pathlib, subprocess, sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FPS, POSTER = 60, 5.0

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={"width": 1600, "height": 900}, device_scale_factor=1.2)
    page.goto((ROOT / "video/scene.html").as_uri())
    page.evaluate("document.fonts.load('650 124px Brico').then(()=>document.fonts.load('500 36px Brico'))")

    def frame(t, **kw):
        page.evaluate("t=>{render(t)}", t)
        return page.screenshot(**kw)

    if sys.argv[1:2] == ["sheet"]:
        times = [0.5, 1.5, 2.6, 3.5, 4.0, 5.0, 6.15, 6.5, 7.35, 8.2, 9.4, 10.3, 10.6, 11.9, 12.8]
        w, h = 640, 360
        sheet = Image.new("RGB", (w * 3, h * 5))
        for i, t in enumerate(times):
            sheet.paste(Image.open(io.BytesIO(frame(t))).convert("RGB").resize((w, h), Image.LANCZOS), (i % 3 * w, i // 3 * h))
        sheet.save(sys.argv[2])
    else:
        total = round(page.evaluate("DUR") * FPS)
        master = ROOT / "dist/demo-master.mkv"
        master.parent.mkdir(exist_ok=True)
        ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", str(FPS), "-i", "-",
                               "-c:v", "libx264", "-crf", "8", "-preset", "fast", "-pix_fmt", "yuv444p", str(master)], stdin=subprocess.PIPE)
        for n in range(total):
            ff.stdin.write(frame(n / FPS, type="jpeg", quality=98))
        ff.stdin.close()
        if ff.wait():
            sys.exit("ffmpeg failed")
        tags = ["-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-an"]
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(master), *tags, "-c:v", "libx264", "-crf", "20", "-preset", "veryslow", "-movflags", "+faststart", str(ROOT / "site/demo.mp4")], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(master), *tags, "-c:v", "libvpx-vp9", "-crf", "31", "-b:v", "0", "-row-mt", "1", "-cpu-used", "2", str(ROOT / "site/demo.webm")], check=True)
        Image.open(io.BytesIO(frame(POSTER))).convert("RGB").resize((1600, 900), Image.LANCZOS).save(ROOT / "site/demo.jpg", quality=86)
        print(total, "frames")
    b.close()
