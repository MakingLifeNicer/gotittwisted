"""Build the browser extension: dist/gotittwisted-extension-<version>-firefox.zip and -chrome.zip.

Usage: python -I extension/build.py

Both zips hold the same files from extension/src/. Only manifest.json differs: each browser
gets just the keys it reads (Firefox: background "scripts" and browser_specific_settings;
Chrome and Edge: background "service_worker" and minimum_chrome_version), so neither store
sees keys it warns about. The build is reproducible: fixed file order, dates and modes, and
text files with LF line ends whatever git did on checkout. It first checks that the rule
files match data/ (tools/make_rules.py --check).
"""
import hashlib, io, json, pathlib, subprocess, sys, zipfile

EXT = pathlib.Path(__file__).resolve().parent
SRC = EXT / "src"
DIST = EXT.parent / "dist"
TEXT = {".js", ".json", ".html", ".css", ".txt"}
DATE = (1980, 1, 1, 0, 0, 0)


def files():
    out = []
    for p in sorted(SRC.rglob("*")):
        rel = p.relative_to(SRC).as_posix()
        if p.is_dir():
            continue
        if any(part.startswith(".") for part in rel.split("/")) or p.suffix in (".map", ".bak", ".orig"):
            raise SystemExit("stray file in src/: " + rel)
        out.append((rel, p))
    return out


def manifest_for(target, m):
    m = json.loads(json.dumps(m))
    if target == "firefox":
        m["background"] = {"scripts": m["background"]["scripts"]}
        m.pop("minimum_chrome_version", None)
    else:
        m["background"] = {"service_worker": m["background"]["service_worker"]}
        m.pop("browser_specific_settings", None)
    return (json.dumps(m, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def build(target, version, manifest):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel, p in files():
            data = manifest_for(target, manifest) if rel == "manifest.json" else p.read_bytes()
            if p.suffix in TEXT:
                data = data.replace(b"\r\n", b"\n")
            info = zipfile.ZipInfo(rel, DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            info.create_system = 0
            z.writestr(info, data)
    name = f"gotittwisted-extension-{version}-{target}.zip"
    (DIST / name).write_bytes(buf.getvalue())
    digest = hashlib.sha256(buf.getvalue()).hexdigest()
    (DIST / (name + ".sha256")).write_text(f"{digest}  {name}\n", encoding="ascii", newline="\n")
    return name, digest, len(buf.getvalue())


def main():
    r = subprocess.run([sys.executable, "-I", str(EXT / "tools" / "make_rules.py"), "--check"])
    if r.returncode:
        raise SystemExit("the rule files are out of date: run tools/make_rules.py")
    manifest = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
    DIST.mkdir(exist_ok=True)
    for target in ("firefox", "chrome"):
        name, digest, size = build(target, manifest["version"], manifest)
        print(f"{digest}  dist/{name}  ({size:,} bytes)")


if __name__ == "__main__":
    main()
