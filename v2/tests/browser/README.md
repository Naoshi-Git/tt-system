# Browser acceptance tests (Playwright)

Standalone GUI acceptance suites from the Muse reviews (Issues #23 / #26).
They are intentionally **not** wired into `npm test` / CI: they need a real
Chromium binary and a built `v2/dist`.

## Setup

```sh
cd v2
npm ci
npm run build
npm i -D playwright-core   # or set NODE_PATH to an existing install
```

A Chromium executable must be available; set `TT_CHROME` if it is not in the
default ms-playwright cache location (`~/.cache/ms-playwright/...`).

## Run

```sh
node tests/browser/suite-ops.mjs       # OP: TT slot basic operations
node tests/browser/suite-rv.mjs        # RV/M: recovery, search, mobile
node tests/browser/suite-density.mjs   # RV-13: density vs legacy tt.html
```

With no `TT_BASE_URL` set, `suite-lib.mjs` starts a local static server that
serves `v2/dist` at `/v2dist/` and the repository root (for the legacy
`tt.html`) — no other setup is needed. All data is synthetic
(`fixtures/big-legacy.json`, 80 teams); the suites use fresh browser
profiles and never touch real browser storage.

Each case prints `PASS`/`FAIL` with its case ID (matching
`docs/v2/muse-review-round2.md`) and the process exits non-zero on failure.
