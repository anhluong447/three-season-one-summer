# Environment and Verification Baseline

Audience: anyone running Phase A tasks (including CI) on this project. Records the audited environment and the rules that follow from it. Machine-readable snapshot: `reports/phase-a/env.json`. Audit log with exact commands: `reports/phase-a/preflight.md`.

Audited: 2026-12-09 (Windows 11 10.0.26300, x64, Git Bash). Baseline revision: `b449855c191d1ac860d5cccf984cb38e6ec15dba`.

## Supported toolchain

| Tool | Audited version | Notes |
|---|---|---|
| Node | v24.14.1 | `package.json` requires `>=22`; global `fetch` and `WebSocket` are available, so CDP scripting needs no dependency |
| npm | 11.11.0 | registry `https://registry.npmjs.org/` reachable |
| corepack | 0.34.6 | available if a package manager with a lockfile is introduced later |
| Git / Git LFS | 2.53.0.windows.2 / 3.7.1 | `core.autocrlf=true`, so checked-out text is CRLF |
| Python | 3.12 | only needed by legacy helper scripts (`tools/build.py`, `tools/extract.py`) |

Both lockfiles are committed: `foundation/package-lock.json` (app, toolchain, tests, asset pipeline) and `tools/migration/package-lock.json` (R00 extraction tooling, `parse5`). Install with `npm ci` in each directory; `node_modules/` is gitignored in both, so a clean checkout must run both installs before `npm run verify:core`. Do not add a second package manager.

Do not run `node tests/run_all.js` in this worktree: it can rewrite the user's `docs/BALANCE.md`. Do not run `node tools/build.js` here: it can overwrite untracked HTML artifacts. Use a separate worktree for those commands.

The untracked root `package.json` appeared during concurrent work and its provenance is unresolved; do not assume its scripts are valid. See `reports/phase-a/status.md` for the scoped commands actually verified.

## Browsers

| Browser | Version | WebGL2 | Role |
|---|---|---|---|
| Google Chrome for Testing (`%USERPROFILE%\.cache\puppeteer\chrome\win64-158.0.8127.91\chrome-win64\chrome.exe`) | 158.0.8127.91 | hardware D3D11, PASS | Preferred automation browser |
| chrome-headless-shell (same cache) | 158.0.8127.91 | software SwiftShader, PASS | Fallback when a shell binary is required |
| Microsoft Edge | 160.0.4443.8 | hardware D3D11, PASS | Second Chromium option |
| Mozilla Firefox | 80.0.1 | **unavailable in headless** | Not usable for WebGL gates |
| Google Chrome (stable channel) | not installed | — | Do not assume it exists |

Playwright is not installed and there is no `ms-playwright` cache; the `puppeteer` npm module is not installed either, although its browser cache is present. Point automation at the cached Chrome for Testing executable (Playwright `executablePath` / `channel` or Puppeteer `executablePath`), or install a browser only with explicit authorization.

### Headless launch recipe

Set `CHROME` to the Chrome for Testing executable listed above, then:

```sh
"$CHROME" --headless=new --no-first-run --no-default-browser-check \
  --user-data-dir="$TEMP/ts-profile-$$" \
  --disable-background-networking --disable-component-update --no-pings \
  --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" \
  --window-size=800,576 --virtual-time-budget=20000 \
  --screenshot=out.png --dump-dom http://127.0.0.1:8123/
```

- Use a throwaway `--user-data-dir` per run so parallel runs do not share profiles.
- The harness must be hermetic in intent: `--host-resolver-rules` denies external names while keeping loopback reachable. A bare `MAP * ~NOTFOUND` also rejects the literal `127.0.0.1` and fails with `net::ERR_NAME_NOT_RESOLVED`.
- Chrome still emits some background component-update/variation traffic to Google endpoints; that is browser-originated, not page-originated. Assert on page requests, not on total sockets.

### WebGL policy

A successful browser launch does **not** prove WebGL works, and `getContext('webgl2') !== null` is not enough either. Assert a real draw and readback:

1. create a WebGL2 context,
2. compile a `#version 300 es` program and draw a triangle,
3. `readPixels` and compare against the expected colour,
4. record the unmasked renderer string (`WEBGL_debug_renderer_info`) and classify the backend as hardware, SwiftShader, or unavailable.

Audited result on this host: hardware `ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Ti Laptop GPU, D3D11)`, centre pixel `[255,127,64,255]`, `glError:0`; with `--use-angle=swiftshader` a software SwiftShader backend also passes with `[255,128,64,255]`.

Rules:

- **Never** pass `--disable-gpu`: on Chrome 158 it disables WebGL2 *and* WebGL1, so the gate would report a false "no WebGL" result.
- Use `--use-angle=swiftshader` when a software path is deliberately wanted; label results as software.
- Never cite SwiftShader FPS or timing as GPU performance. Headless virtual time is not a performance oracle.
- If WebGL is unavailable on a future host, report the affected gates as `BLOCKED` rather than green, and keep core-only verification separate.

## Serving and protocol behaviour

- Serve the project over loopback only, e.g. a small static server bound to `127.0.0.1` on an ephemeral or free port (3000, 4173, 5173, 8080 were free at audit time). Never bind `0.0.0.0` for review; remote access goes through an existing secure tunnel.
- `index.html` is a self-contained single-file build (`window.TS_DATA`), about 5.4 MB, with no external runtime URLs. It renders identically from `http://127.0.0.1:.../` and from `file://`: the audited runs produced byte-identical DOM and screenshot hashes (`e26652320295d5e8…`, `3f92360600af9f…`), zero console errors, and only the expected `AudioContext was not allowed to start` warnings.
- `file://` **cannot** load `data/*.json`: page `fetch` fails with "Failed to fetch" and XHR with `network-error`, although `localStorage` works. Any source-module build that fetches data must be served over HTTP. Do not treat `file://` success as proof that HTTP delivery works, or vice versa.
- Do not add runtime CDN dependencies. `index.html` currently references none; keep that true so the artifact runs offline.

## Storage budgets

- R03 source-asset archives: at most 300 MiB acquired.
- Optimized prototype environment assets: at most 60 MiB.
- Dependencies and browser caches are accounted separately.

Check `df -h .` before bulk downloads. At audit time `D:` had 23 GiB free and `C:` 35 GiB free (npm cache lives on `C:`). Stop and report before approaching a budget.

## Git and checkpoints

- Baseline: `main` at `b449855c191d1ac860d5cccf984cb38e6ec15dba`, upstream `origin/main`, 0 ahead / 0 behind, not shallow.
- The working tree is expected to be dirty during Phase A: user files (`docs/BALANCE.md`, untracked HTML copies and backups), the plan document, `scratch/`, plus concurrent-agent output (`package.json`, `tools/lib/`, `tools/migration/`, `reports/`). Never stage, commit, revert or overwrite another agent's work or the user's files; never run `reset --hard`, force pushes or history rewrites.
- Use local commits on a permitted branch; push only when explicitly asked. Suggested checkpoints and rollback steps are in the Phase A plan (`A-R00-baseline`, `A-R01-foundation`, …).
- `core.autocrlf=true` means on-disk text is CRLF; hash and compare actual bytes, and do not "fix" line endings in a shared tree.

## Known limitations

1. No stable system Chrome; automation depends on the cached Chrome for Testing 158 or an authorized install.
2. Playwright and the `puppeteer` module are absent; use CLI flags or a zero-dependency CDP client (Node 24 `WebSocket` + `fetch`).
3. Firefox 80.0.1 headless exposes no WebGL on this host; it is not a verification target.
4. Headless rendering differs from a real GPU frame loop; visual evidence from headless is valid for correctness, not for performance or final art approval.
5. Two virtual display adapters are installed; GPU selection is not pinned, so record the unmasked renderer with every WebGL result.
6. The audit snapshot reflects a worktree that was changing concurrently; re-check `git status` and `package.json` before relying on exact file lists.
