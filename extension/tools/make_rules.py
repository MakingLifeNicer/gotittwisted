"""Make the browser extension's blocking rules from the Windows app's data/ folder.

Usage: python -I extension/tools/make_rules.py [--data DIR] [--check]
  --data   the folder with domains.txt, names.txt, allow.txt, allow_names.txt, predictions.txt
           (default: data/ next to extension/)
  --check  write nothing; exit 1 if a made file differs from what is in extension/src/rules/

Writes extension/src/rules/ (background.js turns on the ones that fit):
  gambling.json                  allow rules; frames, scripts and other requests to gambling sites blocked
  gambling_pages.json            gambling pages sent to the extension's own page (needs host access)
  gambling_pages_plain.json      gambling pages blocked plainly (when there is no host access)
  predictions*.json              the same three for prediction markets, while the box is ticked
  predictions_allow.json         prediction markets never blocked, while it is not ticked

The rule is the Windows proxy rule (Engine.BuildPac):
  a name is blocked if a name rule matches it, or it or a parent name is in domains.txt;
  never if it or a parent name is in allow.txt, or it matches allow_names.txt;
  predictions.txt is blocked when the box is ticked and allowed otherwise.

Browsers match "regexFilter" against the whole address, not the site name, and Chrome's
regex flavour (RE2) has no look-ahead. So each name rule is rewritten here into a regex
that can only match inside the site name of an address. Nothing is written until the
rewritten rules, run the way a browser runs them, agree with the real rule on every listed
site, its subdomains, and the test sites in tests/pac.js.
"""
import json, pathlib, re, sys
import re._parser as sre
from re._constants import (ANY, ASSERT, ASSERT_NOT, AT, AT_BEGINNING, AT_END, BRANCH, CATEGORY,
                           CATEGORY_DIGIT, IN, LITERAL, MAX_REPEAT, MAXREPEAT, MIN_REPEAT, NEGATE,
                           NOT_LITERAL, RANGE, SUBPATTERN)

EXT = pathlib.Path(__file__).resolve().parent.parent
REPO = EXT.parent
LISTS = ("domains", "names", "allow", "allow_names", "predictions")
CHUNK = 1000          # site names per rule
PAGE = "/blocked.html"
# The types both Chrome and Firefox know. "main_frame" is in it on purpose: without host
# access the redirect rule is skipped and this block rule still stops the page.
TYPES = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
         "xmlhttprequest", "ping", "csp_report", "media", "websocket", "other"]


def read(folder, name):
    text = (folder / (name + ".txt")).read_text(encoding="utf-8")
    return [x.strip() for x in text.splitlines() if x.strip() and not x.strip().startswith("#")]


# ---- the rule itself, as in Engine.BuildPac --------------------------------------------
class Rules:
    def __init__(self, lists, predictions):
        self.names = re.compile("|".join(lists["names"]))
        self.allow_names = re.compile("|".join(lists["allow_names"]))
        self.allow = set(lists["allow"])
        self.exact = set(lists["domains"])
        (self.exact if predictions else self.allow).update(lists["predictions"])

    def blocked(self, host):
        h = host.lower()
        h = h[:-1] if h.endswith(".") else h
        p = h.split(".")
        b = bool(self.names.search(h))
        for i in range(len(p) - 1):
            s = ".".join(p[i:])
            if s in self.allow:
                return False
            if s in self.exact:
                b = True
        return b and not self.allow_names.search(h)


# ---- a name rule, rewritten to look only at the site name of an address ----------------
# Browsers hand the rules a canonical address: scheme and site name in lower case, other
# scripts as "xn--". So the rules match case-sensitively and list only the ASCII characters a
# site name or a "user:password" part can hold. That keeps each regex inside Chrome's RE2
# memory limit, which case-folding and classes such as [^/?#@:] (all of Unicode) use up fast.
HOST_CHARS = set("-._0123456789abcdefghijklmnopqrstuvwxyz")
USER_CHARS = HOST_CHARS | set("!$&'()*+,;=~:%ABCDEFGHIJKLMNOPQRSTUVWXYZ")
# A choice of more words than this is split over several rules: Chrome refused one of 19 words.
MAX_CHOICE = 6


def ascii_class(chars):
    """A [...] class of exactly these ASCII characters, as compact ranges."""
    codes = sorted(ord(c) for c in chars)
    if not codes:
        raise Unsupported("empty class")
    out, i = "", 0
    while i < len(codes):
        j = i
        while j + 1 < len(codes) and codes[j + 1] == codes[j] + 1:
            j += 1
        a, b = codes[i], codes[j]
        one = lambda c: chr(c) if chr(c).isalnum() else "\\x%02x" % c
        out += one(a) if a == b else (one(a) + one(b) if b == a + 1 else one(a) + "-" + one(b))
        i = j + 1
    return "[" + out + "]"


def host_class(minus=""):
    """One character of a site name, leaving out the given characters."""
    return ascii_class(HOST_CHARS - set(minus.lower()))


HOST = host_class()                                             # one character of a site name
USER = ascii_class(USER_CHARS)                                  # one character of "user:password"
START = r"^(?:https?|wss?)://(?:" + USER + "*@)?"               # scheme, then any "user:password@"
END = r"\.?(?::[0-9]*)?(?:[/?#]|$)"                             # optional final dot, port, then the path


class Unsupported(ValueError):
    pass


def esc(c, in_class=False):
    ch = chr(c)
    if not ch.isascii():
        raise Unsupported("non-ASCII character")
    if ch.isalnum() or ch == "_" or (ch == "-" and not in_class):
        return ch
    return "\\" + ch


def class_chars(items):
    """The characters of a [...] class, and whether it was negated."""
    neg, out = False, set()
    for op, av in items:
        if op is NEGATE:
            neg = True
        elif op is LITERAL:
            out.add(chr(av))
        elif op is RANGE:
            out |= {chr(c) for c in range(av[0], av[1] + 1)}
        elif op is CATEGORY and av is CATEGORY_DIGIT:
            out |= set("0123456789")
        else:
            raise Unsupported(f"class item {op}")
    if any(not c.isascii() for c in out):
        raise Unsupported("non-ASCII class")
    return out, neg


def class_body(items):
    """The inside of a plain [...] class, as written."""
    out = ""
    for op, av in items:
        if op is LITERAL:
            out += esc(av, True)
        elif op is RANGE:
            out += esc(av[0], True) + "-" + esc(av[1], True)
        elif op is CATEGORY and av is CATEGORY_DIGIT:
            out += "0-9"
        else:
            raise Unsupported(f"class item {op}")
    return out


def atom(op, av):
    """A piece that only matches characters, never a position."""
    if op is LITERAL:
        return esc(av)
    if op is NOT_LITERAL:
        return host_class(chr(av))
    if op is ANY:
        return HOST
    if op is IN:
        chars, neg = class_chars(av)
        return host_class("".join(chars)) if neg else ascii_class(chars & HOST_CHARS)
    if op is SUBPATTERN:
        return "(?:" + plain(av[3]) + ")"
    if op is BRANCH:
        return "(?:" + "|".join(plain(b) for b in av[1]) + ")"
    if op in (MAX_REPEAT, MIN_REPEAT):
        lo, hi, sub = av
        inner = plain(sub)
        if not (len(sub) == 1 and sub[0][0] in (LITERAL, NOT_LITERAL, ANY, IN, SUBPATTERN, BRANCH)):
            inner = "(?:" + inner + ")"
        q = {(0, 1): "?", (0, MAXREPEAT): "*", (1, MAXREPEAT): "+"}.get((lo, hi))
        if q is None:
            q = "{%d,}" % lo if hi is MAXREPEAT else "{%d,%d}" % (lo, hi)
        return inner + q
    raise Unsupported(f"{op} inside a group or repeat")


def plain(seq):
    return "".join(atom(op, av) for op, av in seq)


def lookahead_chars(sub):
    """(?!x) with x one character or one class, as the characters it forbids."""
    if len(sub) != 1:
        raise Unsupported("look-ahead longer than one character")
    op, av = sub[0]
    if op is LITERAL:
        return chr(av)
    if op is IN:
        chars, neg = class_chars(av)
        if not neg:
            return "".join(chars)
    raise Unsupported("look-ahead form")


def has_position(seq):
    """Whether a piece holds ^, $ or a look-ahead anywhere inside."""
    for op, av in seq:
        if op in (AT, ASSERT, ASSERT_NOT):
            return True
        if op is SUBPATTERN and has_position(av[3]):
            return True
        if op is BRANCH and any(has_position(b) for b in av[1]):
            return True
        if op in (MAX_REPEAT, MIN_REPEAT) and has_position(av[2]):
            return True
    return False


def emit(seq, head):
    """Regex for: (some site-name characters, if head == "any") + seq + (the rest of the name).
    head is "any" (the match may start anywhere), "start" (at the first character of the
    name) or "mid" (right after characters already matched). Returns None if impossible."""
    seq = list(seq)
    pre = HOST + "*" if head == "any" else ""
    if not seq:
        return pre + HOST + "*"
    (op, av), rest = seq[0], seq[1:]
    if op is AT and av is AT_BEGINNING:
        return None if head == "mid" else emit(rest, "start")
    if op is AT and av is AT_END:
        if rest:
            raise Unsupported("$ before the end")
        return pre                                   # the site name ends here
    # A group or choice with ^, $ or a look-ahead inside is spelled out with what follows it.
    # Any other is kept as one piece, which keeps the regex small.
    if op is SUBPATTERN and has_position(av[3]):
        return emit(list(av[3]) + rest, head)
    # "(^|x)" in front, the usual way to say "at the start of a name part": written as
    # "(nothing|...x)" before the rest, instead of the rest once per choice, to stay small.
    if op is BRANCH and head == "any" and all(list(b) == [(AT, AT_BEGINNING)] or not has_position(b) for b in av[1]):
        after = emit(rest, "mid")
        if after is None:
            return None
        starts = ["" if list(b) == [(AT, AT_BEGINNING)] else HOST + "*" + plain(b) for b in av[1]]
        return "(?:" + "|".join(starts) + ")" + after
    if op is BRANCH and has_position([(op, av)]):
        alts = [a for a in (emit(list(b) + rest, head) for b in av[1]) if a is not None]
        return "(?:" + "|".join(alts) + ")" if alts else None
    if op is ASSERT_NOT and av[0] == 1:
        if rest:
            raise Unsupported("look-ahead before the end")
        # the name ends here, or the next character is not a forbidden one
        return pre + "(?:" + host_class(lookahead_chars(av[1])) + HOST + "*|)"
    if op in (AT, ASSERT, ASSERT_NOT):
        raise Unsupported(f"{op} {av}")
    after = emit(rest, "mid")
    return None if after is None else pre + atom(op, av) + after


RE2_SAFE = re.compile(r"^[\x20-\x7e]+$")


def split_choices(seq):
    """The pattern as several patterns, none with a choice of more than MAX_CHOICE words.
    Together they match exactly what the pattern matches."""
    seq = list(seq)
    for i, (op, av) in enumerate(seq):
        if op is BRANCH and len(av[1]) > MAX_CHOICE:
            alts = list(av[1])
            parts = [alts[k:k + MAX_CHOICE] for k in range(0, len(alts), MAX_CHOICE)]
            return [x for part in parts for x in split_choices(seq[:i] + [(BRANCH, (None, part))] + seq[i + 1:])]
        if op is SUBPATTERN:
            inner = split_choices(av[3])
            if len(inner) > 1:
                return [x for sub in inner for x in split_choices(seq[:i] + [(SUBPATTERN, (av[0], av[1], av[2], sub))] + seq[i + 1:])]
        if op is BRANCH:
            for k, b in enumerate(av[1]):
                inner = split_choices(b)
                if len(inner) > 1:
                    alts = list(av[1])
                    return [x for sub in inner for x in split_choices(seq[:i] + [(BRANCH, (None, alts[:k] + [sub] + alts[k + 1:]))] + seq[i + 1:])]
    return [seq]


def url_regexes(pattern):
    """regexFilters that, together, match an address exactly when the pattern matches its site name."""
    out = []
    for seq in split_choices(sre.parse(pattern).data):
        body = emit(seq, "any")
        if body is None:
            continue
        rx = START + body + END
        # RE2 and JavaScript both take this: no look-around, no back-references, ASCII only.
        if not RE2_SAFE.match(rx) or re.search(r"\(\?[=!<]|\\[1-9]", rx):
            raise Unsupported("not RE2-safe: " + rx)
        out.append(rx)
    if not out:
        raise Unsupported("matches nothing")
    return out


# ---- the rule files ---------------------------------------------------------------------
# A gambling page gets the extension's own page (a redirect) only while the browser gives the
# extension host access; otherwise a plain block. Firefox does not fall back from a redirect it
# may not do to a lower rule, so the two kinds sit in separate files and background.js turns on
# the one that fits. Other requests (frames, scripts, images...) are always blocked.
SUBTYPES = [t for t in TYPES if t != "main_frame"]


def page_redirect(cond):
    return [{"priority": 2, "action": {"type": "redirect", "redirect": {"extensionPath": PAGE}},
             "condition": dict(cond, resourceTypes=["main_frame"])}]


def page_block(cond):
    return [{"priority": 2, "action": {"type": "block"}, "condition": dict(cond, resourceTypes=["main_frame"])}]


def other_block(cond):
    return [{"priority": 1, "action": {"type": "block"}, "condition": dict(cond, resourceTypes=SUBTYPES)}]


def allow(cond):
    return [{"priority": 3, "action": {"type": "allow"}, "condition": dict(cond, resourceTypes=TYPES)}]


def regex_conds(pattern):
    return [{"regexFilter": rx, "isUrlFilterCaseSensitive": True} for rx in url_regexes(pattern)]


# "site.com./" is the same site as "site.com/", but the browsers' site-name lists do not match
# it. With host access, a rule sends such an address to the same address without the final dot,
# where the other rules then apply; it sits at the allow rules' priority, so an allowed site with
# a final dot ends up allowed. Without host access that rewrite is not possible, and every page
# with a final dot is blocked instead (rare, and never needed).
DOT_HOST = "^(" + START[1:] + HOST + "*" + host_class(".") + r")\.((?::[0-9]*)?(?:[/?#].*)?)$"
DOT_REWRITE = {"priority": 3, "action": {"type": "redirect", "redirect": {"regexSubstitution": "\\1\\2"}},
               "condition": {"regexFilter": DOT_HOST, "isUrlFilterCaseSensitive": True, "resourceTypes": ["main_frame", "sub_frame"]}}
DOT_BLOCK = {"priority": 2, "action": {"type": "block"},
             "condition": {"regexFilter": DOT_HOST, "isUrlFilterCaseSensitive": True, "resourceTypes": ["main_frame", "sub_frame"]}}


def number(rules):
    return [dict({"id": i}, **r) for i, r in enumerate(rules, 1)]


def make(lists):
    names = re.compile("|".join(lists["names"]))
    # Sites the name rules already catch need no entry of their own, as in Engine.BuildPac.
    exact = [d for d in lists["domains"] if not names.search(d)]
    for d in exact + lists["allow"] + lists["predictions"]:
        if not re.fullmatch(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+", d):
            raise SystemExit("not a plain lowercase site name: " + d)
    conds = [{"requestDomains": exact[i:i + CHUNK]} for i in range(0, len(exact), CHUNK)]
    conds += [c for p in lists["names"] for c in regex_conds(p)]
    gambling = allow({"requestDomains": sorted(lists["allow"])})
    gambling += [r for p in lists["allow_names"] for c in regex_conds(p) for r in allow(c)]
    gambling += [r for c in conds for r in other_block(c)]
    pred = {"requestDomains": list(lists["predictions"])}
    return {"gambling": number(gambling),
            "gambling_pages": number([r for c in conds for r in page_redirect(c)] + [DOT_REWRITE]),
            "gambling_pages_plain": number([r for c in conds for r in page_block(c)] + [DOT_BLOCK]),
            "predictions": number(other_block(pred)),
            "predictions_pages": number(page_redirect(pred)),
            "predictions_pages_plain": number(page_block(pred)),
            "predictions_allow": number(allow(pred))}


def enabled(made, on, predictions, host_access):
    """The rule files background.js turns on: keep in step with sync() there."""
    names = ["gambling", "gambling_pages" if host_access else "gambling_pages_plain"]
    names += ["predictions", "predictions_pages" if host_access else "predictions_pages_plain"] if predictions else ["predictions_allow"]
    return [made[n] for n in names] if on else []


# ---- running the rules the way a browser does ---------------------------------------------
class Browser:
    """Picks the action for a page address the way declarativeNetRequest does: the highest
    priority wins, and at equal priority allow > block > redirect. A rewritten address goes
    through the rules again."""
    ORDER = {"allow": 3, "block": 2, "redirect": 1}

    def __init__(self, rulesets):
        self.rules = []
        for rules in rulesets:
            for r in rules:
                c = r["condition"]
                if "main_frame" not in c["resourceTypes"]:
                    continue
                sub = r["action"].get("redirect", {}).get("regexSubstitution")
                self.rules.append((r["priority"], self.ORDER[r["action"]["type"]], r["action"]["type"],
                                   set(c.get("requestDomains", ())),
                                   re.compile(c["regexFilter"], 0 if c.get("isUrlFilterCaseSensitive") else re.I)
                                   if "regexFilter" in c else None, sub))

    @staticmethod
    def canonical(url):
        """As a browser hands it to the rules: scheme and site name in lower case."""
        m = re.match(r"^([a-z]+://)((?:[^/?#@]*@)?)([^/?#]*)(.*)$", url, re.I | re.S)
        return m.group(1).lower() + m.group(2) + m.group(3).lower() + m.group(4)

    def action(self, url, depth=0):
        url = self.canonical(url)
        host = re.match(r"^[a-z]+://(?:[^/?#@]*@)?([^/?#:]*)", url, re.I).group(1).lower()
        parts = host.split(".")
        parents = {".".join(parts[i:]) for i in range(len(parts))}
        hits = [(p, o, t, rx, sub) for p, o, t, doms, rx, sub in self.rules
                if (not doms or doms & parents) and (rx is None or rx.search(url))]
        if not hits:
            return None
        p, o, t, rx, sub = max(hits, key=lambda x: x[:2])
        if sub and depth < 3:   # a rewritten address goes through the rules again
            return self.action(rx.sub(sub, url, count=1), depth + 1) or "allow"
        return t

    def blocks(self, url):
        return self.action(url) in ("block", "redirect")


def pac_test_hosts():
    """The blocked and open test sites of tests/pac.js, for predictions off and on."""
    js = (REPO / "tests" / "pac.js").read_text(encoding="utf-8")
    out = {}
    for pred in (False, True):
        def fill(m):
            return m.group(1) if pred else m.group(2)
        lists = {}
        for name in ("blocked", "open"):
            body = re.search(r"const " + name + r" = `(.*?)`", js, re.S).group(1)
            body = re.sub(r"\$\{pred \? '([^']*)' : '([^']*)'\}", fill, body)
            lists[name] = body.split()
        out[pred] = lists
    return out


# Hosts beyond tests/pac.js that exercise each kind of name rule, and address tricks.
EXTRA_BLOCKED = """lucky-casino-77.com m.stake.com megaslots.net slotgacor88.org judibola.id pin-up7.com
 bet22.com 8888.vip my-bets.org top-bet-1.com stake7.com x.shuffle.io gambling.example""".split()
EXTRA_OPEN = """example.com wikipedia.org flashscore.com gamblershelp.com slothbear.org gambler.example
 stakeholder.com shuffleboard.org""".split()


def check(lists, made):
    bad = []
    tests = pac_test_hosts()
    for pred in (False, True):
        r = Rules(lists, pred)
        sims = [Browser(enabled(made, True, pred, True)), Browser(enabled(made, True, pred, False))]
        want_blocked = tests[pred]["blocked"] + EXTRA_BLOCKED
        want_open = tests[pred]["open"] + EXTRA_OPEN
        bad += [f"rule should block {h} (predictions={pred})" for h in want_blocked if not r.blocked(h)]
        bad += [f"rule should leave {h} open (predictions={pred})" for h in want_open if r.blocked(h)]
        hosts = set(lists["domains"]) | set(lists["allow"]) | set(lists["predictions"])
        hosts |= {"www." + h for h in hosts} | {"x-1.a." + h for h in lists["domains"]}
        hosts |= {"www." + h for h in lists["allow"] + lists["predictions"]}
        hosts |= {h.lower().rstrip(".") for h in want_blocked + want_open} - {"localhost"}
        for h in sorted(hosts):
            want = r.blocked(h)
            urls = ["https://" + h + "/", "http://" + h + ":8080/a/b?c=d#e", "HTTPS://" + h.upper() + "/", "https://" + h + "./x"]
            for n, sim in enumerate(sims):
                for u in urls:
                    got = sim.blocks(u)
                    # Without host access every address with a final dot is blocked: more, never less.
                    if got != want and not (n == 1 and "./" in u and got):
                        bad.append(f"extension rules differ from the real rule on {u} (host access={n == 0}, predictions={pred})")
        # A gambling name outside the site name never blocks an ordinary site.
        for u in ("https://example.com/casino", "https://example.com/?go=stake.com", "https://casino@example.com/",
                  "https://user:bet365@example.com/", "https://example.com:8443/slots", "https://example.com/#bet365.com"):
            if sims[0].blocks(u):
                bad.append("blocks an ordinary site: " + u)
        # ... and a site name inside the user part does not hide a gambling site.
        for u in ("https://example.com@stake.com/", "https://u:p@casino-test.org/x", "wss://stake.com/socket"):
            if not sims[0].blocks(u):
                bad.append("misses: " + u)
    regex = sum(1 for r in made["gambling"] if "regexFilter" in r["condition"])
    if regex > 1000:
        bad.append(f"{regex} regex rules: Chrome takes at most 1000")
    return bad


def render(rules):
    return "[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rules) + "\n]\n"


def main():
    args = sys.argv[1:]
    data = REPO / "data"
    if "--data" in args:
        data = pathlib.Path(args[args.index("--data") + 1])
    lists = {n: read(data, n) for n in LISTS}
    try:
        made = make(lists)
    except Unsupported as e:
        raise SystemExit("a name rule cannot be turned into a browser rule: " + str(e))
    bad = check(lists, made)
    if bad:
        print("\n".join(bad[:40]) + (f"\n... and {len(bad) - 40} more" if len(bad) > 40 else ""))
        sys.exit(1)
    files = {f"src/rules/{k}.json": render(v) for k, v in made.items()}
    if "--check" in args:
        stale = [p for p, body in files.items()
                 if not (EXT / p).exists() or (EXT / p).read_text(encoding="utf-8") != body]
        print("\n".join("out of date: " + p for p in stale) or "rules match " + data.name + "/ and agree with the real rule")
        sys.exit(1 if stale else 0)
    for p, body in files.items():
        (EXT / p).parent.mkdir(parents=True, exist_ok=True)
        (EXT / p).write_text(body, encoding="utf-8", newline="\n")
    g = made["gambling"]
    print(f"{len(lists['domains'])} sites, {len(lists['names'])} name rules -> {len(g)} rules "
          f"({sum(1 for r in g if 'regexFilter' in r['condition'])} regex), agreeing with the real rule")


if __name__ == "__main__":
    main()
