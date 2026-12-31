"""Joins the two halves written by statewide.mjs 0/2 and 1/2 (even and odd rows). python3 tools/join_statewide.py"""
import json, os, sys, numpy as np
LENS = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + "/data/lens/"
index = json.load(open(LENS + "index.json")); jobs = {**{k: v for k, v in index["lenses"].items()}, "layers": index["layers"]}
for v in jobs.values():
    parts = [np.fromfile(f"{LENS}{v['file']}.part{p}", dtype=v["type"]).reshape(-1, index["rows"], index["cols"]) for p in (0, 1)]
    out = parts[0].copy(); out[:, 1::2] = parts[1][:, 1::2]; out.tofile(LENS + v["file"] + ".new"); os.replace(LENS + v["file"] + ".new", LENS + v["file"])
    for p in (0, 1): os.remove(f"{LENS}{v['file']}.part{p}")
print("total MB", round(sum(os.path.getsize(LENS + f) for f in os.listdir(LENS)) / 1e6, 2))
