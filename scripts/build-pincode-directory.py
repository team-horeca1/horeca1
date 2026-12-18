#!/usr/bin/env python3
"""Build data/india-pincode-directory.json from the India Post All India Pincode Directory CSV.

Usage: python3 scripts/build-pincode-directory.py <path-to-csv>
Source: https://data.gov.in/resource/all-india-pincode-directory-till-last-month (GODL-India).
Expected columns: OfficeName, Pincode, District, StateName.
"""
import csv, collections, json, sys

src = sys.argv[1]
tree = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(list)))
for r in csv.DictReader(open(src, encoding="utf-8", errors="ignore")):
    k = {x.lower(): v for x, v in r.items()}
    pin = (k.get("pincode") or "").strip()
    if not pin.isdigit() or len(pin) != 6:
        continue
    state = (k.get("statename") or "").strip().title()
    district = (k.get("district") or "").strip().title()
    office = (k.get("officename") or "").strip()
    for suffix in (" B.O", " S.O", " H.O", " G.P.O."):
        if office.endswith(suffix):
            office = office[: -len(suffix)]
    office = office.title()
    if office and office not in tree[state][district][pin]:
        tree[state][district][pin].append(office)
out = {s: {d: {p: v[:6] for p, v in sorted(ps.items())} for d, ps in sorted(ds.items())} for s, ds in sorted(tree.items())}
with open("data/india-pincode-directory.json", "w") as f:
    json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
print("states", len(out))
