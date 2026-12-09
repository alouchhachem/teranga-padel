#!/usr/bin/env python3
"""Publie la version web de l'app (apps/mobile/dist, `npx expo export --platform web`) sur Vercel en production.
Usage : python3 scripts/deploy-vercel.py apps/mobile/dist   (jeton Vercel injecté par le proxy de la session)"""
import hashlib, json, os, sys, urllib.request

TEAM = "team_vQgoTFxXdEzisriGeqNxRHjP"
API = "https://api.vercel.com"
ROOT = sys.argv[1]
H = {"Authorization": "Bearer proxy-injected"}

def call(method, path, body=None, headers=None, raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = dict(H, **(headers or {}))
    if raw is None and body is not None: h["Content-Type"] = "application/json"
    req = urllib.request.Request(f"{API}{path}{'&' if '?' in path else '?'}teamId={TEAM}", data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=300) as r: return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: sys.exit(f"{method} {path} → {e.code} {e.read().decode()[:800]}")

# SPA : toute adresse inconnue sert index.html (Expo Router gère la route côté navigateur).
with open(os.path.join(ROOT, "vercel.json"), "w") as f:
    json.dump({"cleanUrls": False, "rewrites": [{"source": "/(.*)", "destination": "/index.html"}]}, f)

files = []
for base, _, names in os.walk(ROOT):
    for name in names:
        path = os.path.join(base, name)
        content = open(path, "rb").read()
        sha = hashlib.sha1(content).hexdigest()
        call("POST", "/v2/files", headers={"x-vercel-digest": sha, "Content-Length": str(len(content)), "Content-Type": "application/octet-stream"}, raw=content)
        files.append({"file": os.path.relpath(path, ROOT), "sha": sha, "size": len(content)})

d = call("POST", "/v13/deployments?skipAutoDetectionConfirmation=1", {
    "name": "teranga-padel", "target": "production", "files": files,
    "projectSettings": {"framework": None, "buildCommand": None, "outputDirectory": None, "installCommand": None},
})
print(d.get("id"), d.get("url"), d.get("readyState"))
