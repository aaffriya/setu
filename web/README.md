# `web`

Svelte 5 PWA built to `web/dist` and embedded by `embed.go`. Static output only;
no SSR or UI framework.

## Main ownership

- `index.html`, `main.ts`, `app.css`: first-paint splash, mount, theme tokens.
- `App.svelte`: shell, header actions, card layout, settings, resume lifecycle.
- `lib/api.ts`: API types, authenticated fetch, WebSocket URL.
- `lib/store.ts`: cached devices, optimistic commands, per-device queues,
  reconnect, and local UI state.
- `lib/backup.ts`: versioned selective backup and rollback-aware restore.
- `lib/components`: capability-driven controls, device management,
  diagnostics, rooms, scenes, automations, people, and backup/restore.
- `public/service-worker.js`: production app-shell cache only.

## State boundaries

Server-owned:

- device inventory and live state;
- automations;
- people: accounts, roles, and per-device access.

`localStorage`:

- access token and last device snapshot;
- favourites, rooms, manual scenes, card order/expanded state;
- system/light/dark theme choice.

Resetting UI preferences preserves the access token. Backup selection can
include both server and client sections, but never exports the access token.

## Runtime rules

- Cards render existing controls from reported capabilities; never add
  brand-specific card markup.
- A brand-new capability still needs API types, normalization, optimistic
  updates, a `DeviceCard` group/control, automation/backup filtering, and tests.
- Commands queue per device and continuous inputs debounce before sending.
- Only one WebSocket may be active/connecting. Old handlers identity-check
  their socket; token changes disconnect before reconnecting.
- Foreground/online events coalesce refresh and reconnect; `pagehide` closes
  the socket. Newer refreshes supersede older ones, and a refresh never
  overwrites state that arrived while it was in flight.
- Optional browser features such as vibration and wake lock are feature-tested
  and fail soft.
- `GET /api/session` says what the signed-in account may do, and the UI hides
  the rest. This is presentation only: the server re-checks every request, so an
  unanswered session (an older or unreachable Setu) shows everything rather than
  locking someone out of what they are entitled to.
- A generated token is shown once, in the response that created or rotated it.
  Any screen that receives one must display it before moving on.
- Use `ink`, `panel`, and `--card-shadow` theme tokens for neutral surfaces.
  The user can follow the OS or force light/dark; do not hardcode neutral
  white/black/slate colors.

Cross-package lifecycle details are in
[`docs/runtime.md`](../docs/runtime.md).

## Service worker

The build stamps a content-derived cache ID and precaches emitted boot assets.
It never caches `/api` or `/ws`. Controlled navigations use the cached canonical
`/` shell; failed/HTML asset responses are never stored as JS/CSS. Old Setu
caches are removed on activation without force-reloading a suspended client.

The worker is inert during Vite development and is registered only in secure
contexts.

## Commands

From `web/`:

```sh
bun install --frozen-lockfile
bunx --no-install playwright install chromium # add --with-deps on Linux CI
bun run dev
bun run test
bun run test:unit
bun run test:component
bun run test:webkit # install webkit with Playwright first
bun run test:coverage
bun run test:e2e
bun run check
bun run build
```

Tests require Node 24 and Bun 1.4; Chromium is a development-only download.
`bun run test` runs the retained Node suites plus Vitest unit and real Chromium
component suites, with no watch mode. `test:coverage` runs the same suites and
writes Vitest's source-mapped report to ignored `coverage/`. The legacy worker
VM and backup transpilation tests still execute, but their hits are not merged
into Vitest coverage. Their production files remain in its denominator at zero
until instrumented tests import them. Browser journeys exercise the built CSS
and shell; OS-level gestures are not JavaScript coverage. Coverage floors include
all production modules: 52% statements/lines, 50% functions, 40% branches.

Test discovery is recursive under `src/` and `tests/`: `*.test.mjs` and
`*.spec.mjs` use Node; `*.test.ts/js` and `*.spec.ts/js` use Vitest. Tests under
`tests/component/`, or named `*.browser.test.ts`/`*.svelte.test.ts` (also `.spec`
and `.js`), use Browser Mode. `tests/e2e/` is excluded from these runners and runs
through `test:e2e`: it builds the frontend, the actual shipping Go binary and a
test-only API harness, then starts each in isolated temporary state on loopback.
It needs a complete Go toolchain (`SETU_TEST_GO` can select the executable).
No running Setu instance or household device is used. Failure screenshots and
traces go to ignored `test-results/`. Both non-E2E suites and E2E run in CI;
WebKit repeats component interactions separately without V8 coverage.

Import stateful modules dynamically inside each case, after `tests/setup.ts`
resets the module cache. Supply a fetch/socket fake; unexpected networking fails
by default. Unmount components, remove their containers, and dispose listeners
in `finally`. Fake-time cleanup drains pending slider commits rather than
cancelling a user's last value; recurring timers must be stopped by their owner.
The default gate includes all non-E2E projects; do not use a focused command as
the only PR check. The B00 baseline remains in
[`docs/testing-baseline.md`](../docs/testing-baseline.md); current coverage,
regression evidence and limitations are in
[`docs/testing-regressions.md`](../docs/testing-regressions.md).

`bun.lock` is the sole npm-package lockfile. Update it with Bun whenever
`package.json` changes; do not add `package-lock.json`/`npm-shrinkwrap.json` or
maintain a second npm dependency graph. Test tooling versions are pinned exactly.
`bunfig.toml` selects isolated linking because a transitive Vitest dependency
ships Go examples: its files stay under `.bun`, outside Go's `./...` traversal.
Docker copies this setting before installing. Only built `dist` enters the Go
embed; browsers, Node, and test tools do not enter the final image.

Vite dev proxies `/api` and `/ws` to `localhost:8080`. `dist/.gitkeep` lets Go
compile before the first frontend build.
