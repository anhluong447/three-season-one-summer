# ADR-012: Published V2 gameplay baseline

Status: accepted for Phase A.1 baseline selection; qualification pending.

## Decision

Use published V2 revision `b449855c191d1ac860d5cccf984cb38e6ec15dba` as the gameplay oracle. Its `index.html` Git blob is `32c8d9dc7d29d9635b5ec831a923d66d0db69f3c` (SHA-256 `131f95d0cf6833a14ba7011053d18dd4a6eaffefcf03f5c55e4d4223e730f1a1`). The historical V1 artifacts are compatibility sources, not substitutes for V2 gameplay.

The Phase A revision is `676ed7662afb521b3c098da47e12e95cde1d9db7`. Its `index.html` and `js/` trees match the published revision. Its data tree differs in exactly four files: `dialogue/rival_mira.json`, `dialogue/rumors.json`, `endings/consequences.json`, and `villagers.json`. `reports/phase-a/r00/baseline.json` records these as owner-approved repairs, with individual hashes and descriptions; `docs/KNOWN_LEGACY_ISSUES.md` section 9 records their impacts. The published data aggregate SHA-256 recorded there is `51860374140451dcc753ef562757d8af0b420be1aa136fe53b945423c6c5c510`; the approved working aggregate is `e8a413a6778ac1a656a771b5f70b6f9d0da1d82f8a3969473ac889564d506f9e`. Do not represent a comparison against the repaired working data as an unqualified comparison against the published artifact.

The authored map IDs at both revisions are `arcade`, `beach`, `cafe`, `city`, `home`, `hotel`, `library`, `riverside`, `rooftop`, `shrine`, and `square`. V2 initializes affection from its configuration, unlike the historical V1 new-game behavior. Preserve V2 relationship, rival, promise, rumor and memory semantics.

## Consequences

The published HTML remains unchanged. Differential evidence must identify whether it uses published data or the explicitly approved repaired data. V1 save fixtures remain compatibility evidence; regeneration requires the historical bytes and their recorded hashes. No content is modified by this decision.

## Checkout byte policy

Development on Windows ran with `core.autocrlf=true`: the index stored LF blobs while the working tree was checked out with CRLF, so a fresh checkout did not reproduce the committed bytes. The root `.gitattributes` now states the policy explicitly:

| Pattern | Rule | Reason |
| --- | --- | --- |
| `*` | `text=auto eol=lf` | Every text file normalizes to LF in the repository and on checkout; binary files are still detected by `text=auto`. |
| `index.html` | `-text` | Mixed-EOL legacy artifact and the V2 gameplay oracle. It must never be normalized, converted or treated as text. |
| `vendor/three.min.js` | `-text` | Minified vendor code committed with CRLF; converting it would change the delivered bytes. |
| `data/strings/ui.json` | `text eol=crlf` | UI string catalog authored and served with CRLF. |
| `data/strings/vi.json` | `text eol=crlf` | Vietnamese string catalog authored and served with CRLF. |

Adding attributes rewrites nothing. Every committed blob keeps its object id, and the SHA-256 of the working bytes for the four pinned files is unchanged:

| File | Blob (HEAD) | Checked-out SHA-256 |
| --- | --- | --- |
| `index.html` | `32c8d9dc7d29d9635b5ec831a923d66d0db69f3c` | `131f95d0cf6833a14ba7011053d18dd4a6eaffefcf03f5c55e4d4223e730f1a1` |
| `vendor/three.min.js` | `2359920a6a2e72d4a13c1fc4301400eff79f6f0d` | `7ae04663bb431808bc025280122162029ea3a354efc5fcca8bd8f95d1a1933e9` |
| `data/strings/ui.json` | `4ff1e568f87dedaee079e58da28e80a70c591f57` | `ad16d5841ad8ca11e8fc396f5613be7eb945f200ca507662b1b516359f2198c5` |
| `data/strings/vi.json` | `940655343077b3c914b70ecfc6a3b2308156dbc9` | `e7688315de88204e92d3c770c94cf638df263002e1453da335aa2520e7f86f89` |

`data/strings/ui.json` and `data/strings/vi.json` have LF blobs but are authored with CRLF; `eol=crlf` makes a checkout reproduce those CRLF bytes exactly. `index.html` and `vendor/three.min.js` are pinned `-text`, so checkout is byte-identical to the table above. Existing working trees that still carry CRLF for other text files remain clean, because Git compares them after normalization; only a fresh checkout changes those working bytes, and their blob hashes do not change.

Read-only verification:

```bash
git check-attr text eol -- index.html vendor/three.min.js data/strings/ui.json data/strings/vi.json
git ls-files --eol index.html vendor/three.min.js data/strings/ui.json data/strings/vi.json
tmp=$(mktemp -d) && git checkout-index --prefix="$tmp/" -- \
  index.html vendor/three.min.js data/strings/ui.json data/strings/vi.json && \
  sha256sum index.html vendor/three.min.js data/strings/ui.json data/strings/vi.json \
            "$tmp"/index.html "$tmp"/vendor/three.min.js \
            "$tmp"/data/strings/ui.json "$tmp"/data/strings/vi.json
```

The simulated checkout reproduces the four recorded SHA-256 values exactly. No blob, fixture or oracle value changes with this policy.

### Materializing the pinned bytes in an existing dirty worktree

Attributes rewrite nothing on their own, but a working tree created before the policy can still carry the wrong bytes for a pinned path. Fix only those paths. Never run `git checkout -- .`, `git restore .`, `git reset --hard`, `git stash` or `git clean` for this: each can discard uncommitted work owned by another change in flight.

```bash
cd /d/gem-phase-a1

# 1. The attribute file must be in the index so every git process reads the same policy.
git add -- .gitattributes

# 2. Guard. Empty output means the four pinned paths hold no uncommitted work.
git status --porcelain -- \
  index.html vendor/three.min.js \
  data/strings/ui.json data/strings/vi.json

# 3. Materialize exactly those four entries from the index. Nothing else is written.
git checkout-index -f -- \
  index.html vendor/three.min.js \
  data/strings/ui.json data/strings/vi.json

# 4. Compare with the recorded checked-out hashes.
sha256sum index.html vendor/three.min.js data/strings/ui.json data/strings/vi.json
```

`git checkout-index -f -- <paths>` writes only the named index entries; every other modified file, staged hunk and untracked directory in the worktree is left untouched.

If step 2 prints anything, do not run step 3 — those bytes are someone's uncommitted work. Materialize into a throwaway prefix instead, which never writes inside the worktree:

```bash
tmp=$(mktemp -d)
git checkout-index --prefix="$tmp/" -- \
  index.html vendor/three.min.js data/strings/ui.json data/strings/vi.json
sha256sum "$tmp"/index.html "$tmp"/vendor/three.min.js \
          "$tmp"/data/strings/ui.json "$tmp"/data/strings/vi.json
rm -rf "$tmp"
```

Recorded state at the time this policy landed: the four paths were clean and already matched the table above exactly, so step 3 was a no-op there, and `git status --porcelain` listed the same files before and after `git add -- .gitattributes` — the attribute file staged as the only new entry, no blob renormalized. Text files that still sit in a working tree with CRLF instead of LF stay clean, because Git normalizes before comparing; only `index.html`, `vendor/three.min.js`, `data/strings/ui.json` and `data/strings/vi.json` are byte-pinned.
