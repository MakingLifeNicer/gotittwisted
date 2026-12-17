"""Rebuild data/domains.txt from public gambling lists.

Usage: python -I tools/build_lists.py <download folder>
The folder must hold hagezi.txt, stevenblack.txt, blp.txt, shadow.txt,
sinfonietta.txt (see README, Credits) and tranco.zip (https://tranco-list.eu).
Keeps listed sites that are also in the Tranco top million.
"""
import pathlib, re, sys, zipfile

src = pathlib.Path(sys.argv[1])
data = pathlib.Path(__file__).resolve().parent.parent / "data"
DOMAIN = re.compile(r"[a-z0-9_.-]+\.[a-z0-9-]+")


def lines(name):
    return [x.strip() for x in (data / name).read_text().splitlines() if x.strip() and not x.startswith("#")]


def read(name):
    out = set()
    for line in (src / name).read_text(encoding="utf-8", errors="ignore").splitlines():
        line = line.split("#")[0].strip().lower()
        if line:
            d = line.split()[-1].lstrip("*.")
            if DOMAIN.fullmatch(d):
                out.add(d[4:] if d.startswith("www.") else d)
    return out


listed = set().union(*(read(n + ".txt") for n in ("hagezi", "stevenblack", "blp", "shadow", "sinfonietta")))
z = zipfile.ZipFile(src / "tranco.zip")
top = {row.split(",")[1] for row in z.read(z.namelist()[0]).decode().split()}
allow, allow_re = set(lines("allow.txt")), re.compile("|".join(lines("allow_names.txt")))
predictions = set(lines("predictions.txt"))


def parents(d):
    p = d.split(".")
    return {".".join(p[i:]) for i in range(len(p) - 1)}


keep = sorted(d for d in listed & top if not parents(d) & (allow | predictions) and not allow_re.search(d))
(data / "domains.txt").write_text("\n".join(keep) + "\n", newline="\n")
names = re.compile("|".join(lines("names.txt")))
kept = set(keep)
hit = sum(1 for d in listed if names.search(d) or parents(d) & kept)
print(f"listed {len(listed)}, kept {len(keep)}, covered by names + list {hit / len(listed):.1%}")
