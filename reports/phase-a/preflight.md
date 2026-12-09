# Phase A Preflight — A-ENV-01 / A-GIT-01

**Status:** PASS_WITH_LIMITATIONS (WebGL2 hardware path verified; no installs, no GUI, no host GPU changes)
**Audited:** 2026-12-09 10:00 +07:00 (2026-12-09T03:00Z)
**Baseline revision:** `b449855c191d1ac860d5cccf984cb38e6ec15dba` (branch `main`, upstream `origin/main`, 0 ahead / 0 behind)
**Machine-readable record:** `reports/phase-a/env.json`
**Durable guidance:** `docs/ENVIRONMENT.md`

All probes were read-only with respect to the user's files and the host. Disposable tooling and evidence live outside the repository in `D:\tmp\ts-audit`; nothing was installed and no GUI was opened. In the command table, `.../__audit/<file>` means `http://127.0.0.1:8123/__audit/<file>`, which the disposable server maps to `D:\tmp\ts-audit`.

## 1. Host and toolchain

| Item | Value |
|---|---|
| OS | Microsoft Windows 11 Home Single Language, 10.0.26300, x64 |
| Shell | Git Bash (MINGW64), also default `bash` for the agent |
| CPU | Intel Core i7-11800H, 16 logical processors |
| Memory | 31.77 GiB total, 20.93 GiB free |
| GPU | NVIDIA GeForce RTX 3050 Ti Laptop (driver 32.0.16.1714); Intel UHD (30.0.101.1273); two virtual display adapters |
| Disk | `D:` (project) 225 GiB, 203 GiB used, 23 GiB free (91%); `C:` 250 GiB, 35 GiB free |
| Node | v24.14.1 (V8 13.6, uv 1.51.0, OpenSSL 3.5.5), global `fetch` and `WebSocket` present |
| npm | 11.11.0, registry `https://registry.npmjs.org/`, cache on `C:` |
| corepack | 0.34.6 |
| Git | 2.53.0.windows.2 (MINGW64), Git LFS 3.7.1, `core.autocrlf=true`, `core.ignorecase=true` |
| Python | 3.12 (project's `tools/build.py` / `tools/extract.py` remain runnable, not used here) |

Package state: no lockfile and no `node_modules`. `package.json` appeared at 09:55 local from concurrent R00 work (it did not exist when the audit started); it declares scripts only and no dependencies, with `engines.node >=22`. Until a lockfile exists, `npm ci` is not usable — run `npm install` once, commit the lockfile, then use `npm ci` in CI.

## 2. Commands executed (exact, with exit codes)

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `node --version` | 0 | `v24.14.1` |
| 2 | `npm --version` | 0 | `11.11.0` |
| 3 | `git --version` | 0 | `2.53.0.windows.2` |
| 4 | `git lfs version` | 0 | `git-lfs/3.7.1` |
| 5 | `uname -a` | 0 | `MINGW64_NT-10.0-26300 ... x86_64 Msys` |
| 6 | `nproc` | 0 | `16` |
| 7 | `df -h .` | 0 | `D: 225G 203G 23G 91% /d` |
| 8 | `git rev-parse HEAD` | 0 | `b449855c191d1ac860d5cccf984cb38e6ec15dba` |
| 9 | `git status --short --branch` | 0 | `## main...origin/main`, 14 dirty entries (section 6) |
| 10 | `git remote -v` | 0 | `origin https://github.com/anhluong447/three-season-one-summer.git` (no embedded credentials) |
| 11 | `git ls-remote --heads origin` | 0 | reached GitHub; `main` = baseline SHA |
| 12 | `git rev-parse --is-shallow-repository` | 0 | `false` |
| 13 | `npm config get registry` | 0 | `https://registry.npmjs.org/` |
| 14 | `chrome-for-testing --version` | 0 | `Google Chrome for Testing 158.0.8127.91` |
| 15 | `chrome-headless-shell --version` | 0 | `Google Chrome for Testing 158.0.8127.91` |
| 16 | PowerShell `VersionInfo.ProductVersion` (Edge, Firefox) | 0 | `160.0.4443.8`, `80.0.1` |
| 17 | `curl -o /dev/null -w '%{http_code}' https://registry.npmjs.org/` | 0 | 200, 0.28 s |
| 18 | `curl ... https://github.com` | 0 | 200, 0.51 s |
| 19 | `curl ... https://poly.pizza` | 0 | 200, 0.42 s |
| 20 | `curl ... https://kenney.nl` | 0 | 403 (Cloudflare bot page; host reachable, plain curl not) |
| 21 | `curl ... https://unpkg.com/three@0.169.0/build/three.module.js` | 0 | 200 |
| 22 | `curl ... https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js` | 0 | 200 |
| 23 | `node D:/tmp/ts-audit/serve.js` (background) | — | loopback static server on `127.0.0.1:8123` |
| 24 | `curl http://127.0.0.1:8123/` | 0 | 200, 5,409,153 bytes |
| 25 | `curl http://127.0.0.1:8123/data/config.json` | 0 | 200, 742 bytes |
| 26 | `chrome --headless=new --dump-dom http://127.0.0.1:8123/__audit/webgl2-probe.html` | 0 | WebGL2 hardware PASS (section 3) |
| 27 | `chrome --headless=new --use-angle=swiftshader --dump-dom ...webgl2-probe.html` | 0 | WebGL2 software PASS |
| 28 | `chrome --headless=new --dump-dom file:///D:/tmp/ts-audit/webgl2-probe.html` | 0 | WebGL2 hardware PASS from `file://` |
| 29 | `chrome-headless-shell --dump-dom ...webgl2-probe.html` | 0 | WebGL2 software PASS |
| 30 | `msedge --headless=new --dump-dom ...webgl2-probe.html` | 0 | WebGL2 hardware PASS |
| 31 | `chrome --headless=new --disable-gpu --dump-dom ...webgl2-probe.html` | 0 | `hasWebGL2:false`, `hasWebGL1:false` |
| 32 | `firefox -headless -screenshot ... .../__audit/webgl2-probe.html` | 0 | `{"ok":false,"hasWebGL2":false,"hasWebGL1":false}` |
| 33 | `chrome --headless=new --window-size=800,576 --screenshot=D:/tmp/ts-audit/game-http.png --dump-dom http://127.0.0.1:8123/` | 0 | title screen rendered, 0 console errors |
| 34 | `chrome --headless=new ... --screenshot=D:/tmp/ts-audit/game-file.png --dump-dom file:///D:/gem/index.html` | 0 | DOM and screenshot byte-identical to the HTTP run |
| 35 | `chrome --headless=new --dump-dom .../__audit/io-probe.html` (HTTP) | 0 | `fetch` 200/742, XHR 200/742, `localStorage` OK |
| 36 | `chrome --headless=new --dump-dom file:///D:/tmp/ts-audit/io-probe.html` | 0 | `fetch` "Failed to fetch", XHR `network-error`, `localStorage` OK |
| 37 | `chrome --headless=new --log-net-log=D:/tmp/ts-audit/netlog2.json http://127.0.0.1:8123/` | 0 | page requests loopback-only; browser background hits Google endpoints |
| 38 | `chrome ... --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"` | 0 | legacy page still loads; only `/` and `/favicon.ico` hit the server |
| 39 | `git diff \| grep -inE 'token\|secret\|password\|api[_-]?key\|bearer\|BEGIN'` | 1 | no secret markers in the unstaged diff |
| 40 | `node -e "require('./reports/phase-a/env.json')"` | 0 | report JSON parses |

## 3. Browser availability and WebGL2 evidence

| Browser | Version | Launch | WebGL2 | Backend/renderer | Draw + readPixels |
|---|---|---|---|---|---|
| Chrome for Testing (`%USERPROFILE%\.cache\puppeteer\...`) | 158.0.8127.91 | PASS | PASS | hardware D3D11: `ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Ti Laptop GPU ..., D3D11)` | `[255,127,64,255]`, `drawOk:true`, `glError:0` |
| Chrome for Testing + `--use-angle=swiftshader` | 158.0.8127.91 | PASS | PASS | software: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)` | `[255,128,64,255]`, `drawOk:true` |
| Chrome for Testing, `--disable-gpu` | 158.0.8127.91 | PASS | **FAIL** | none — both WebGL2 and WebGL1 unavailable | n/a |
| chrome-headless-shell | 158.0.8127.91 | PASS | PASS | software SwiftShader | `[255,128,64,255]`, `drawOk:true` |
| Microsoft Edge | 160.0.4443.8 | PASS | PASS | hardware D3D11, same NVIDIA renderer string | `[255,127,64,255]`, `drawOk:true` |
| Mozilla Firefox | 80.0.1 | PASS (headless screenshot) | **FAIL** | no WebGL2 or WebGL1 in headless | n/a |

The probe compiles a `#version 300 es` program, clears black, draws a fullscreen triangle (fragment colour `1.0, 0.5, 0.25`), and reads the centre pixel with `readPixels`. Hardware reports `MAX_TEXTURE_SIZE=16384`, `MAX_SAMPLES=8`, 33 extensions; SwiftShader reports `8192`, `4`, 31 extensions. No `WEBGL_debug_renderer_info` was missing.

Implications:

- Real browser rendering and pixel verification are available on this host — browser-dependent gates are not blocked.
- Software rendering is available but must never be cited for GPU performance (`SwiftShader` FPS is not GPU FPS).
- `--disable-gpu` is a false-friend flag here: it removes WebGL entirely, so any CI recipe using it would misreport WebGL as unsupported.
- Firefox and any non-Chromium target are unverified; do not add a Firefox WebGL gate without new evidence.

## 4. HTTP loopback and `file://` behaviour

- `index.html` served over `http://127.0.0.1:8123/` returns 200 (5,409,153 bytes); the page makes exactly one same-origin subresource request plus `/favicon.ico` (404). `index.html` contains no external runtime URLs (only `www.w3.org` namespace strings), so the legacy build is self-contained.
- The legacy title screen renders under headless Chrome with **zero console errors**; the only console lines are the expected `AudioContext was not allowed to start` warnings, which follow from having no user gesture in headless. Observed UI: Vietnamese menu (`Trò chơi mới`, `Tải game`, `Cài đặt`, `Thoát`), `MIRA`/`YUKI`/`RIN` cards, lighthouse background.
- The same page loaded from `file:///D:/gem/index.html` produces a **byte-identical DOM (`e26652320295d5e8…`) and screenshot (`3f92360600af9f…`)**. The single-file build therefore behaves the same from `file://` and HTTP because its data is embedded as `window.TS_DATA`.
- `file://` blocks network-style reads: page `fetch('./data/config.json')` → "Failed to fetch", XHR → `network-error`, while `localStorage` works. Over loopback HTTP both return 200 with 742 bytes. Any future source-module build that loads `data/*.json` must be served over HTTP.
- Loopback binding worked on `127.0.0.1:8123`; ports 3000, 4173, 5173, 8080 and 9222 were free. Remote inspection must go through an existing secure tunnel, not by binding a public interface.

Browser-background traffic caveat: Chrome for Testing contacts `clients2.google.com`, `update.googleapis.com` and `www.google.com` at startup for component update/variations even with `--disable-background-networking --disable-component-update --no-pings`. Those are browser-originated, not page-originated. For hermetic runs add `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"`: a bare `MAP * ~NOTFOUND` also blocks the literal `127.0.0.1` and the load fails with `net::ERR_NAME_NOT_RESOLVED`.

## 5. Network reachability

`registry.npmjs.org` 200, `github.com` 200, `poly.pizza` 200, `unpkg.com` 200, `cdn.jsdelivr.net` 200, `kenney.nl` 403 (bot protection, page exists but plain curl is refused), `git ls-remote origin` succeeds. No package or asset was downloaded; the 300 MiB source-archive and 60 MiB prototype-asset budgets are untouched.

## 6. Git baseline and dirty state (A-GIT-01)

Baseline `b449855c191d1ac860d5cccf984cb38e6ec15dba` on `main`, tracking `origin/main`, 0/0 ahead/behind, not shallow, `.git` ≈ 14 MiB, 184 tracked files.

Working tree at audit time (unchanged by this audit):

```
 M docs/BALANCE.md                  +1/-1  (generated balance report)
 M tools/build.js                   +25/-11 (concurrent R00 work)
?? .superpowers/  ?? docs/superpowers/  ?? scratch/
?? "Three Seasons_ One Summer.html"  ?? Three_Seasons_One_Summer.html
?? "Three Seasons_ One Summer.html.bak"  ?? "Three Seasons_ One Summer.html.pre_overhaul_bak"
?? Three_Seasons_Renaissance_Phase_A.md
?? package.json  ?? reports/  ?? tools/lib/  ?? tools/migration/
```

Diff scan for credential patterns returned no matches. The dirty entries are user files or concurrent-agent work (`docs/BALANCE.md`, `tools/build.js`, `package.json`, `tools/lib/`, `tools/migration/`, `reports/phase-a/r00/`) and must not be staged, committed, reverted or overwritten by A-ENV/A-GIT tasks. Checkpoints are local commits only; no push without an explicit request; no `reset --hard`, no force operations, no rewriting another agent's worktree.

Source artifacts (read-only hashes; useful as the pre-R00 immutable baseline):

| Path | Bytes | SHA-256 | Git state |
|---|---|---|---|
| `index.html` | 5,409,153 | `131f95d0cf6833a14ba7011053d18dd4a6eaffefcf03f5c55e4d4223e730f1a1` | tracked, clean at HEAD |
| `Three Seasons_ One Summer.html` | 5,407,915 | `575ef2f3d28017c4566cd31e43aab1b9b60284a748ff6e91bb54233f25697483` | untracked |
| `Three_Seasons_One_Summer.html` | 5,407,915 | `575ef2f3d28017c4566cd31e43aab1b9b60284a748ff6e91bb54233f25697483` | untracked (duplicate of the above) |
| `Three Seasons_ One Summer.html.bak` | 1,505,879 | `2f1d4a19e3c7880a671f8214885a0b0d66fd2635947ed2a5821eaa3953b7529e` | untracked |
| `Three Seasons_ One Summer.html.pre_overhaul_bak` | 1,761,090 | `a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392` | untracked |

`index.html` differs from both 5,407,915-byte copies, which are identical to each other. The two large untracked copies are user files: preserve, do not "clean up".

## 7. Limitations

1. No stable system Chrome; automation must use the cached Chrome for Testing 158 path or install a browser later with authorization.
2. Playwright and the `puppeteer` npm module are absent (`ws` too). Today's options are CLI flags (`--dump-dom`, `--screenshot`) or a zero-dependency CDP client using Node 24's global `WebSocket`.
3. Firefox 80.0.1 headless has no WebGL — not usable for WebGL2 verification.
4. `file://` cannot load `data/*.json`; loopback HTTP is mandatory for source-module builds.
5. Chrome background telemetry/updates need the isolation flags above; page traffic itself is loopback-only.
6. No FPS, frame-time or GPU-performance measurement was made. Headless virtual time is not a performance oracle.
7. The worktree changed during the audit (concurrent agents). Section 6 is a snapshot, not a guarantee of a clean tree.
8. No lockfile exists yet, so `npm ci` cannot be the documented CI install path until one is committed.

## 8. Recommendations

- Pin the browser: record `Chrome for Testing 158.0.8127.91` (or the Playwright revision chosen later) in the harness, point it at the cached executable, and never rely on a system Chrome channel that does not exist here.
- Headless gate recipe: `--headless=new --no-first-run --no-default-browser-check --disable-background-networking --disable-component-update --no-pings --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" --user-data-dir=<temp>`, plus `--use-angle=swiftshader` only when a software fallback is intended, and never `--disable-gpu`.
- Serve everything from a loopback-only server on an ephemeral port; keep `file://` documented as a self-contained-artifact convenience only.
- Keep the WebGL2 probe as a preflight assertion: `getContext('webgl2')` alone is insufficient; require the draw + `readPixels` pixel match before treating browser gates as runnable.
- Treat the hardware renderer string as environment-specific: expect `SwiftShader` on other CI hosts and branch the gate to `BLOCKED`/software rather than claiming GPU parity.

## 9. Evidence paths (disposable, outside the repo)

`D:\tmp\ts-audit\webgl2-probe.html`, `io-probe.html`, `serve.js`, `server2.log`, `netlog2.json`, `game-http.png`, `game-file.png`, `game-offline2.png`, `ff2.png`. They are working artifacts for this audit and can be deleted; only the three report files and `docs/ENVIRONMENT.md` are deliverables.
