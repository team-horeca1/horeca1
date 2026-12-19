#!/usr/bin/env python3
"""Build data/india-pincode-directory.json from the India Post All India Pincode Directory CSV.

Usage: python3 scripts/build-pincode-directory.py <path-to-csv>
Source: https://data.gov.in/resource/all-india-pincode-directory-till-last-month (GODL-India).
Expected columns (case-insensitive): circlename, officename, pincode, district, statename.
The monthly file also carries region, division, delivery and lat/long; they are ignored.

The official file leaves state and district as "NA" on some offices. Those are filled in this order:
  1. another office of the same pincode that has a state and district (majority wins);
  2. the single state named by the postal circle ("Maharashtra Circle"), with district "Not Listed".
Pincodes that neither step can place are skipped and counted in the printed summary.
"""
import csv, collections, json, re, sys

src = sys.argv[1]
rows = []
for r in csv.DictReader(open(src, encoding="utf-8", errors="ignore")):
    k = {x.lower(): (v or "").strip() for x, v in r.items()}
    pin = k.get("pincode", "")
    if pin.isdigit() and len(pin) == 6:
        rows.append((pin, k))

def clean(v):
    return re.sub(r"\s+", " ", v).strip().title()

def known(v):
    return v.strip().upper() not in ("", "NA", "N/A")

placed = collections.defaultdict(collections.Counter)
for pin, k in rows:
    if known(k.get("statename", "")) and known(k.get("district", "")):
        placed[pin][(clean(k["statename"]), clean(k["district"]))] += 1

states = {s for c in placed.values() for (s, _d) in c}
norm = lambda s: re.sub(r"[^a-z]", "", s.lower())
by_norm = {norm(s): s for s in states}
by_norm.update({"tamilnadu": by_norm.get("tamilnadu", "Tamil Nadu"), "chattisgarh": by_norm.get("chhattisgarh", "Chhattisgarh")})

def place(pin, k):
    if pin in placed:
        return placed[pin].most_common(1)[0][0]
    circle = re.sub(r"\s*circle\s*$", "", k.get("circlename", ""), flags=re.I)
    s = by_norm.get(norm(circle))
    return (s, "Not Listed") if s else None

tree = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(list)))
skipped = set()
for pin, k in rows:
    where = place(pin, k)
    if not where:
        skipped.add(pin)
        continue
    state, district = where
    office = clean(re.sub(r"\s+(?:B\.?\s?O|S\.?\s?O|H\.?\s?O|G\.?\s?P\.?\s?O)\.?(?:\s.*)?$", "", k.get("officename", ""), flags=re.I))
    if office and office not in tree[state][district][pin]:
        tree[state][district][pin].append(office)
out = {s: {d: {p: v[:6] for p, v in sorted(ps.items())} for d, ps in sorted(ds.items())} for s, ds in sorted(tree.items())}
with open("data/india-pincode-directory.json", "w") as f:
    json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
print("states", len(out), "pincodes", sum(len(ps) for ds in out.values() for ps in ds.values()), "skipped", len(skipped))
