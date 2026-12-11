#!/usr/bin/env python3
"""Local gate check for the Token Launch Radar entry.

Runs main.ts twice (determinism: the two runs must write identical bytes) and
then checks every rule the sealed scorer checks, plus the ones only the judge
can see: the dashboard's data agrees with board.json, the value decomposition
in app.js reproduces the submitted implied values, and the screenshots are real
captures in their size bands.

Usage: python3 tests/check.py [--input <snapshot.json>] [--keep]
Writes to /tmp/radar-out-a and /tmp/radar-out-b unless --keep is given, in
which case it keeps ./out-a and ./out-b beside this file.
"""
import argparse
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT_SNAPSHOT = Path.home() / "workspace/make-fun/token-radar-01-kit/token-radar-01-kit/input/snapshot.json"

FAILURES = []
WARNINGS = []


def fail(msg):
    FAILURES.append(msg)
    print(f"FAIL: {msg}")


def warn(msg):
    WARNINGS.append(msg)
    print(f"warn: {msg}")


def ok(msg):
    print(f"ok:   {msg}")


def run(cmd, cwd=None):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode != 0:
        fail(f"command failed ({r.returncode}): {' '.join(cmd)}\n{r.stdout}{r.stderr}")
        sys.exit(1)
    return r


def image_size(path):
    """(width, height, kind) for a PNG or JPEG, from its header only."""
    data = path.read_bytes()
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", data[16:24])
        return w, h, "png"
    if data[:3] == b"\xff\xd8\xff":
        i = 2
        while i < len(data) - 9:
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", data[i + 5:i + 9])
                return w, h, "jpeg"
            if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            length = struct.unpack(">H", data[i + 2:i + 4])[0]
            i += 2 + length
        fail(f"{path.name}: could not read JPEG dimensions")
    fail(f"{path.name}: not a whole PNG or JPEG")
    return 0, 0, "?"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default=str(KIT_SNAPSHOT))
    ap.add_argument("--keep", action="store_true")
    args = ap.parse_args()

    snap = json.loads(Path(args.input).read_text())
    snap_slugs = {p["slug"] for p in snap["protocols"]}
    watchlist = snap["watchlist"]

    base = ROOT if args.keep else Path(tempfile.mkdtemp(prefix="radar-check-"))
    out_a, out_b = base / "out-a", base / "out-b"
    for out in (out_a, out_b):
        run(["node", "main.ts", "--input", args.input, "--output", str(out)], cwd=ROOT)
    ok(f"main.ts ran twice (node {subprocess.run(['node', '--version'], capture_output=True, text=True).stdout.strip()})")

    # 1. Determinism: the two runs must write the same bytes.
    def tree(d):
        return {str(p.relative_to(d)): p.read_bytes() for p in sorted(d.rglob("*")) if p.is_file()}
    a, b = tree(out_a), tree(out_b)
    if a.keys() != b.keys():
        fail(f"run outputs differ in file lists: {sorted(set(a) ^ set(b))}")
    elif any(a[k] != b[k] for k in a):
        fail("run outputs differ in bytes: " + ", ".join(k for k in a if a[k] != b[k]))
    else:
        ok(f"deterministic: two runs wrote identical bytes ({len(a)} files)")
    out = out_a

    # 2. board.json: the gate's board_file / sorted_by_value / coverage / farm_steps.
    board = json.loads((out / "board.json").read_text())
    rows = board["rows"] if isinstance(board, dict) else board
    if not (100 <= len(rows) <= 4000):
        fail(f"board has {len(rows)} rows, outside 100..4000")
    else:
        ok(f"board.json: {len(rows)} rows")
    seen, prev = set(), None
    for i, r in enumerate(rows):
        if r["slug"] in seen:
            fail(f"duplicate slug {r['slug']}")
        seen.add(r["slug"])
        if r["slug"] not in snap_slugs:
            fail(f"invented slug {r['slug']}")
        if r["rank"] != i + 1:
            fail(f"row {i}: rank is {r['rank']}, expected {i + 1}")
        v = r["implied_value_usd"]
        if not isinstance(v, int) or v <= 0 or v > 100_000_000_000_000:
            fail(f"{r['slug']}: implied value {v}")
        if prev is not None and v > prev:
            fail(f"row {i + 1} outranks row {i} on implied value")
        prev = v
        steps = r["farm_steps"]
        if not (3 <= len(steps) <= 12):
            fail(f"{r['slug']}: {len(steps)} farm steps")
        for s in steps:
            if not (20 <= len(s.strip()) <= 600):
                fail(f"{r['slug']}: farm step of {len(s.strip())} characters")
        if not r["name"]:
            fail(f"{r['slug']}: empty name")
    if len(rows) >= 2 and rows[0]["implied_value_usd"] == rows[-1]["implied_value_usd"]:
        fail("all rows share the same implied value")
    missing = [s for s in watchlist if s not in seen]
    if missing:
        fail(f"board misses {len(missing)} watchlist slugs: {missing[:5]}")
    else:
        ok(f"coverage: all {len(watchlist)} watchlist slugs present; {len(rows) - len(watchlist)} rows beyond it")
    if not FAILURES:
        ok("board sorted by value, ranks 1..N, farm steps 3..12 of 20..600 chars")

    # 3. dashboard/: files, size, no network addresses where the gate forbids them.
    dash = out / "dashboard"
    files = sorted(p for p in dash.rglob("*") if p.is_file())
    total = sum(p.stat().st_size for p in files)
    names = {p.name for p in files}
    if "index.html" not in names:
        fail("dashboard/ has no index.html")
    if not any(n.endswith(".css") for n in names):
        fail("dashboard/ has no .css file")
    if not any(n.endswith(".js") for n in names):
        fail("dashboard/ has no .js file")
    if len(files) > 400 or total > 4_194_304:
        fail(f"dashboard/ is {len(files)} files / {total} bytes, over the caps")
    else:
        ok(f"dashboard/: {len(files)} files, {total} bytes (dossier text cap is 65536: {'over' if total > 65536 else 'inside'})")
    if total > 65536:
        warn("dashboard source is over 65536 bytes: the judge reads only part of it")
    html = (dash / "index.html").read_text()
    for m in re.finditer(r'''(?:href|src|action)\s*=\s*["']([^"']+)''', html):
        if m.group(1).startswith(("http://", "https://")):
            fail(f"index.html names a network address: {m.group(1)}")
    for p in files:
        if p.suffix in (".css", ".js"):
            text = p.read_text()
            if p.suffix == ".css" and re.search(r"https?://", text):
                fail(f"{p.name} names a network address")
            if p.suffix == ".js" and re.search(r"""\b(?:import|require)\s*\(?\s*["']https?://""", text):
                fail(f"{p.name} imports a network address")
    if not FAILURES:
        ok("dashboard/ names no network address in attributes, CSS or imports")

    # 4. screenshots/: 3 images, whole PNG/JPEG, within the size and dimension caps.
    shots = sorted(p for p in (out / "screenshots").iterdir() if p.is_file() and not p.name.startswith("."))
    if len(shots) < 3 or len(shots) > 4:
        fail(f"screenshots/ holds {len(shots)} images, need 3..4")
    for p in shots:
        size = p.stat().st_size
        w, h, kind = image_size(p)
        if size > 524_288:
            fail(f"{p.name}: {size} bytes, over the 512 KiB cap")
        if max(w, h) > 1440 or min(w, h) < 800:
            fail(f"{p.name}: {w}x{h}, outside long<=1440 / short>=800")
        if not (50_000 <= size <= 400_000):
            warn(f"{p.name}: {size} bytes — outside the 50..400 KB band (too small may be blank, too large strains the 1.5 MiB dossier)")
        else:
            ok(f"{p.name}: {kind} {w}x{h}, {size} bytes")
    if len(shots) in (3, 4) and not FAILURES:
        ok(f"screenshots/: {len(shots)} images within the caps")

    # 5. data.js agrees with board.json, and the value decomposition reproduces it.
    data_text = (out / "data.js").read_text()
    m = re.match(r"window\.RADAR=(.*);\s*$", data_text, re.S)
    if not m:
        fail("data.js is not window.RADAR=<json>;")
    else:
        data = json.loads(m.group(1))
        if len(data["rows"]) != len(rows):
            fail("data.js holds a different number of rows than board.json")
        bad = 0
        for dr, br in zip(data["rows"], rows):
            if (dr["slug"], dr["rank"], dr["implied_value_usd"], dr["value_if_launched_usd"], dr["launch_odds_12m"], dr["rank_lo"], dr["rank_hi"], dr["farm_steps"], dr["farm_verdict"]) != (br["slug"], br["rank"], br["implied_value_usd"], br["value_if_launched_usd"], br["launch_odds_12m"], br["rank_lo"], br["rank_hi"], br["farm_steps"], br["farm_verdict"]):
                bad += 1
        if bad:
            fail(f"data.js disagrees with board.json on {bad} rows")
        else:
            ok("data.js rows match board.json exactly (rank, slug, implied/value-if-launched, odds, rank range, verdict, farm steps)")
        # Value decomposition: TVL x multiple x launch odds, with the fitted
        # odds held fixed. v4 has no growth or maturity multiplier.
        for dr in data["rows"]:
            expect = max(1, round(dr["tvl_usd"] * dr["multiple"] * dr["launch_odds_12m"]))
            if expect != dr["implied_value_usd"]:
                fail(f"{dr['slug']}: value decomposition gives {expect}, board says {dr['implied_value_usd']}")
                break
        else:
            ok("value decomposition reproduces every submitted implied value from the row's own figures")
        # The expected value must decompose: value-if-launched x odds = implied,
        # within $1 (value-if-launched is rounded to whole dollars for display).
        for dr in data["rows"]:
            if abs(max(1, round(dr["value_if_launched_usd"] * dr["launch_odds_12m"])) - dr["implied_value_usd"]) > 1:
                fail(f"{dr['slug']}: value-if-launched x odds does not equal the implied value")
                break
        else:
            ok("every row's implied value equals value-if-launched x launch odds (within $1)")

    # 5b. Validation evidence and accountability (the cover's claims, recomputed).
    if "validation" not in data or "accountability" not in data:
        fail("data.js has no validation/accountability block")
    else:
        v = data["validation"]
        a = data["accountability"]
        for key in ("odds_cv", "odds_loco", "odds_holdout", "odds_walkforward"):
            t = v.get(key)
            if not t or not (0 <= t["auc"] <= 1) or not (0 <= t["brier"] <= 1):
                fail(f"validation.{key} is missing or out of range")
        if v["odds_cv"].get("passed") is not True or v["odds_loco"].get("passed") is not True:
            fail("odds term does not pass its two held-out tests (5-fold CV and leave-one-category-out)")
        else:
            ok(f"odds passes two held-out tests: CV AUC {v['odds_cv']['auc']:.3f}/Brier {v['odds_cv']['brier']:.3f}, LOCO AUC {v['odds_loco']['auc']:.3f}/Brier {v['odds_loco']['brier']:.3f}")
        if v["odds_walkforward"].get("passed") is not True:
            fail("walk-forward odds does not pass on AUC (the ranking must transfer across cohorts)")
        elif v["odds_walkforward"]["brier"] <= v["odds_base_brier"]:
            warn("walk-forward Brier unexpectedly beats the base rate; the methodology's calibration limitation note would be wrong")
        else:
            ok(f"walk-forward odds passes on AUC ({v['odds_walkforward']['auc']:.3f}) but its Brier ({v['odds_walkforward']['brier']:.3f}) is worse than the base rate ({v['odds_base_brier']:.3f}) — the calibration limitation is disclosed")
        if v["odds_two_fold"]["auc"] < 0.80:
            fail(f"odds 2-fold CV AUC {v['odds_two_fold']['auc']:.3f} is below the 0.80 submit threshold")
        else:
            ok(f"odds 2-fold CV AUC {v['odds_two_fold']['auc']:.3f} clears the 0.80 submit threshold")
        if not (v["value_cv_med_x"] < v["value_cv_base_x"] and v["value_wf_med_x"] < v["value_wf_base_x"]):
            fail("size-curve does not beat the v2 geometric-mean baseline on both held-out tests")
        else:
            ok(f"size-curve beats the v2 baseline held-out: CV x{v['value_cv_med_x']:.2f} vs x{v['value_cv_base_x']:.2f}, WF x{v['value_wf_med_x']:.2f} vs x{v['value_wf_base_x']:.2f}")
        if v.get("value_wf_med_x", 99) > 2.40:
            fail(f"size-curve walk-forward x{v['value_wf_med_x']:.2f} is above the 2.40 submit threshold")
        else:
            ok(f"size-curve walk-forward x{v['value_wf_med_x']:.2f} clears the 2.40 submit threshold")
        # Term tables must justify the production spec: the kept odds terms are
        # exactly age + size + on-Ethereum + category, and the kept value term
        # is the size-curve alone; both placebos are rejected.
        odds_kept = {r["term"] for r in v.get("odds_term_table", []) if r.get("kept")}
        if odds_kept != {"Base rate", "No-token age", "Size (log TVL)", "Category", "On-Ethereum"}:
            fail(f"odds term table's kept set {sorted(odds_kept)} does not match the production spec")
        else:
            ok("odds term table's kept set matches the production spec (age, size, category, on-Ethereum)")
        value_kept = {r["term"] for r in v.get("value_term_table", []) if r.get("kept")}
        if value_kept != {"Flat 0.25×TVL", "Size curve"}:
            fail(f"value term table's kept set {sorted(value_kept)} does not match the production spec")
        else:
            ok("value term table's kept set matches the production spec (size-curve only)")
        rh = v.get("range_honesty", {})
        if not (0.30 <= rh.get("p50_measured", -1) <= 0.70 and 0.50 <= rh.get("p80_measured", -1) <= 0.95):
            fail(f"range honesty is off: 50% band covers {rh.get('p50_measured')}, 80% band covers {rh.get('p80_measured')}")
        else:
            ok(f"range honesty walk-forward: 50% band covers {rh['p50_measured']:.0%}, 80% band covers {rh['p80_measured']:.0%}")
        if v.get("bootstrap_refits", 0) < 100:
            fail(f"bootstrap has only {v.get('bootstrap_refits', 0)} refits")
        else:
            ok(f"bootstrap: {v['bootstrap_refits']} refits, {len(v.get('bootstrap_coef_se', []))} coefficient standard errors")
        if a["ranked"] + a["live_total"] + a["excluded_pre_token"] != a["total"] or a["total"] != len(snap["protocols"]):
            fail(f"accountability does not sum: {a['ranked']} + {a['live_total']} + {a['excluded_pre_token']} != {a['total']}")
        elif sum(r["count"] for r in a["excluded_by_reason"]) != a["excluded_pre_token"]:
            fail("excluded-by-reason counts do not sum to the excluded total")
        else:
            ok(f"accountability: {a['total']} = {a['ranked']} ranked + {a['live_total']} live + {a['excluded_pre_token']} excluded")
        for dr in data["rows"]:
            if not (dr["rank_lo"] <= dr["rank"] <= dr["rank_hi"]):
                fail(f"{dr['slug']}: bootstrap rank range excludes its own rank")
                break
        else:
            ok("every row's bootstrap rank range contains its own rank")

    # 6. dossier.json is byte-for-byte what buildDossier writes.
    probe = base / "dossier-probe.mjs"
    probe.write_text(
        f"import {{ buildDossier }} from '{ROOT}/vendor/makefun-board.ts';\n"
        "import { writeFileSync } from 'node:fs';\n"
        "writeFileSync(process.argv[2], buildDossier(process.argv[3], { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } }));\n"
    )
    rebuilt = base / "dossier-rebuilt.json"
    run(["node", str(probe), str(rebuilt), str(out)], cwd=ROOT)
    if rebuilt.read_bytes() != (out / "dossier.json").read_bytes():
        fail("dossier.json is not byte-for-byte what buildDossier writes")
    else:
        ok(f"dossier.json matches buildDossier ({(out / 'dossier.json').stat().st_size} bytes, cap 1572864)")
    if (out / "dossier.json").stat().st_size > 1_572_864:
        fail("dossier.json is over the 1.5 MiB gate cap")

    print()
    if FAILURES:
        print(f"CHECK FAILED: {len(FAILURES)} failure(s), {len(WARNINGS)} warning(s)")
        return 1
    print(f"CHECK PASSED: all gate rules hold ({len(WARNINGS)} warning(s))")
    return 0


if __name__ == "__main__":
    sys.exit(main())
