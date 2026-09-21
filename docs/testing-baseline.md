# B00 baseline and runner evidence

Historical B00 snapshot. Subsequent regression implementation and current
measurements are in [testing-regressions.md](testing-regressions.md).

Implemented 12–13 September 2026 against `5db400f` on main. Only B00 is
implemented; B01–B14 remain planned. The pre-existing untracked plan and its
index link were retained. No application source, Go dependency, or existing test
was changed. The Docker change copies the Bun install configuration into its
existing frontend build stage.

## Runners and reproducibility

- Go: official, SHA-256-verified Darwin/arm64 distributions of **1.23.0** (the
  exact minimum in go.mod) and **1.27.1** (current stable at measurement time).
  Each ran `go test -count=1 ./...` twice in separate processes; one current-Go
  run also collected coverage. Both passed vet and build. Automatic toolchain
  switching was disabled with `GOTOOLCHAIN=local`.
- Host Node **24.14.0**, Bun **1.4.2**, Svelte **5.56.10**, Vite **8.2.2**,
  Svelte Vite plugin **7.3.0**. New development dependencies are pinned to
  Vitest, browser-playwright and coverage-v8 **5.0.0**, Playwright **1.63.0**.
  Chromium **153.0.8010.12**, Playwright revision **1243**, ran headlessly with
  isolated contexts and only loopback test traffic. CI pins Bun **1.4.0**, matching
  the existing packageManager and Docker requirement. A temporary official Bun
  **1.4.0** binary also passed frozen installation, the full coverage gate,
  type checking and production build without changing the installed host Bun.
- Two fresh `bun run test` processes each passed **71 legacy + 3 unit + 2
  component tests**. Svelte check: **0 errors, 0 warnings**. Production build
  passed. The final coverage run after restoring the intentional mutation passed.
  All five new tests also passed shuffled execution with seed **7063** on Bun
  1.4.0 (`vitest run --sequence.shuffle --sequence.seed=7063`).
- Formatting and `git diff --check` passed. The existing production catalog
  tests still assert exactly the same six drivers, and exclude Example.

The tool compatibility checks used npm registry peer/engine metadata and the
[Svelte testing guide](https://svelte.dev/docs/svelte/testing),
[Vitest Browser Mode](https://vitest.dev/guide/browser/) and
[coverage configuration](https://vitest.dev/config/coverage). No DOM simulator,
rendering helper library, mocking framework or application E2E runner was added.
Svelte's own mount/unmount APIs and Vitest's browser locators cover this batch.

The local Go 1.26.2 installation is incomplete (missing covdata). Its inherited
GOROOT also points all manually invoked Go binaries at that installation. For
these measurements GOROOT was explicitly set to each downloaded toolchain root,
with separate temporary build caches. Initial mismatched-GOROOT failures and
sandbox-denied socket binds are environment failures, not coverage results.
Neither the user's Go installation nor its persistent configuration was changed.

The isolated Bun linker is necessary because Vitest's transitive flatted package
contains Go examples. A hoisted install adds a spurious package to `go list ./...`.
With [Bun isolated installs](https://bun.sh/docs/pm/isolated-installs), dependency
files live under .bun; `go list ./...` returns only the original **19 Setu
packages**, and `gofmt -l .` reports nothing. Bun's lockfile remains the only
npm-package lockfile; the PR workflow rejects package-lock/npm-shrinkwrap.

## Named B00 regressions

[The inventory](testing-inventory.md) lists all **247 Go functions in 32 files**
and **76 web tests in 12 files**, with behavior, level, fixture and follow-up
batch. Of the web tests, **12 execute behavior** and **64 inspect source**.
The existing six worker VM tests and one backup-validation test are retained.

| ID / contract | Production path | Exact test name | Level / fixture / assertion |
| --- | --- | --- | --- |
| B00-API-1 / authenticated command transport | web/src/lib/api.ts | `sendCommand authenticates and encodes the device path and command body` | TS unit; recording fetch, synthetic stored token; one exact encoded POST and returned device |
| B00-API-2 / reconciled error (a4767b3 family) | web/src/lib/api.ts | `sendCommand preserves the server error and reconciled device state` | TS unit; real 502 Response; ApiError status/message/device retained, one request |
| B00-API-3 / bounded device list (49b9e17 family) | web/src/lib/api.ts | `listDevices aborts a stalled request at eight seconds and drains its timer` | TS unit; pending fetch and AbortSignal; no abort at 7999 ms, abort/error at 8000 ms, zero timer leak |
| B00-UI-1 / trailing slider commit (e7063a9) | web/src/lib/slider-commit.svelte.ts; components/Slider.svelte | `slider shows keyboard changes immediately and commits only the last settled value` | Chromium; compiled rune fixture, real keyboard and ARIA state; two edits render immediately, exactly one final commit |
| B00-UI-2 / collapse retains intent (e7063a9) | web/src/lib/slider-commit.svelte.ts; components/Slider.svelte | `slider still commits the scheduled value after its control unmounts` | Chromium; explicit unmount and fake-time drain; removed DOM, final callback still runs exactly once |

The new test files import production modules. They do not parse source to
imitate behavior. Shared setup resets module state before per-case dynamic
imports and rejects unexpected fetch/socket creation. Components unmount in
finally blocks; timer cleanup executes the promised final slider commit.

## Discovery and mutation evidence

Temporary files were created one at a time, executed through `bun run test`,
and removed in finally blocks. Each made the default command exit 1 with its
own deliberate assertion failure:

| Probe path | Expected runner / observed marker |
| --- | --- |
| tests/unit/b00-probe.test.mjs | recursive Node / B00_NODE_DISCOVERY |
| src/lib/b00-probe.spec.ts | Vitest unit / B00_UNIT_DISCOVERY |
| src/lib/b00-probe.svelte.test.ts | Chromium component / B00_COMPONENT_DISCOVERY |

A controlled mutation removed `clearTimeout(timer)` from the production
sliderCommit function. B00-UI-1 failed because the earlier value was committed
while the later drag was still pending. Restoring the original bytes returned
both component tests to green. No mutation, sentinel, or screenshot is a source
artifact; runtime test output is ignored. This proves the tests detect a broken
debounce contract, not that all historical revisions were executed.

## Go statement coverage

Measured using `go test -count=1 -coverprofile=coverage.out ./...`, then
`go tool cover -func=coverage.out` on complete Go 1.27.1, Darwin/arm64.
The overall package-local figure is **66.9% (3511/5245 statements)**.
This is statement coverage, not branch coverage. Package-local instrumentation
means cross-package callers do not credit a dependency's separate coverage
profile; zero direct coverage does not imply no integration use.

| Package | Covered / total statements | Coverage |
| --- | --- | --- |
| `setu/cmd/setu` | 4/170 | 2.4% |
| `setu/internal/api` | 700/832 | 84.1% |
| `setu/internal/automation` | 939/1148 | 81.8% |
| `setu/internal/config` | 125/148 | 84.5% |
| `setu/internal/control` | 56/192 | 29.2% |
| `setu/internal/device` | 0/6 | 0.0% |
| `setu/internal/devices/atomberg` | 320/423 | 75.7% |
| `setu/internal/devices/example` | 68/92 | 73.9% |
| `setu/internal/devices/samsung` | 215/671 | 32.0% |
| `setu/internal/devices/wiz` | 131/302 | 43.4% |
| `setu/internal/devices/wol` | 0/15 | 0.0% |
| `setu/internal/events` | 37/37 | 100.0% |
| `setu/internal/inventory` | 172/242 | 71.1% |
| `setu/internal/manager` | 385/446 | 86.3% |
| `setu/internal/resolver` | 48/65 | 73.8% |
| `setu/internal/store` | 74/103 | 71.8% |
| `setu/internal/users` | 226/285 | 79.3% |
| `setu/internal/wol` | 11/64 | 17.2% |
| `setu/web` | 0/4 | 0.0% |

All **546 named function rows** are retained in
[testing-baseline-go.txt](testing-baseline-go.txt), including zero-coverage
functions. The total includes the Example driver/template, as the ordinary
`./...` suite does; it is not a shipping-binary percentage. Tests, dependency
code and generated output are not instrumented. Darwin build-tagged code is
included; Linux/other-OS alternatives are absent on this runner, with native
coverage deferred to B14. cmd/setu startup and web/embed remain in the denominator
at low/zero coverage; compilation is not B13 application evidence.

## Frontend module coverage

Vitest V8, both projects, after B00. **38/38 production code modules** are in
the report: all executable TS/JS/Svelte files under src plus public/service-worker.js.
The source-file list was compared to the report keys, including unimported files.

| Measure | Covered / total | Percent |
| --- | --- | --- |
| Statements | 119/2999 | 3.96% |
| Lines | 93/2459 | 3.78% |
| Branches | 42/2190 | 1.91% |
| Functions | 31/686 | 4.51% |

| Production module | Lines | Branches | Functions |
| --- | --- | --- | --- |
| `public/service-worker.js` | 0/44 (0%) | 0/30 (0%) | 0/21 (0%) |
| `src/App.svelte` | 0/231 (0%) | 0/169 (0%) | 0/52 (0%) |
| `src/lib/api.ts` | 60/137 (43.79%) | 35/118 (29.66%) | 17/49 (34.69%) |
| `src/lib/backup-validation.ts` | 0/33 (0%) | 0/58 (0%) | 0/13 (0%) |
| `src/lib/backup.ts` | 0/154 (0%) | 0/181 (0%) | 0/28 (0%) |
| `src/lib/components/AppIcon.svelte` | 0/18 (0%) | 0/16 (0%) | 0/1 (0%) |
| `src/lib/components/AppShortcuts.svelte` | 0/8 (0%) | 0/6 (0%) | 0/1 (0%) |
| `src/lib/components/Automations.svelte` | 0/387 (0%) | 0/494 (0%) | 0/133 (0%) |
| `src/lib/components/BackupRestore.svelte` | 0/43 (0%) | 0/26 (0%) | 0/6 (0%) |
| `src/lib/components/BrightnessSlider.svelte` | 0/4 (0%) | 0/4 (0%) | 0/3 (0%) |
| `src/lib/components/ColorPicker.svelte` | 0/13 (0%) | 0/7 (0%) | 0/7 (0%) |
| `src/lib/components/ColorTempSlider.svelte` | 0/3 (0%) | 0/7 (0%) | 0/3 (0%) |
| `src/lib/components/DeviceCard.svelte` | 0/90 (0%) | 0/113 (0%) | 0/41 (0%) |
| `src/lib/components/DeviceDiagnostics.svelte` | 0/75 (0%) | 0/103 (0%) | 0/11 (0%) |
| `src/lib/components/Devices.svelte` | 0/211 (0%) | 0/116 (0%) | 0/41 (0%) |
| `src/lib/components/FanSpeedSlider.svelte` | 0/4 (0%) | 0/6 (0%) | 0/3 (0%) |
| `src/lib/components/Favorites.svelte` | 0/30 (0%) | 0/33 (0%) | 0/5 (0%) |
| `src/lib/components/RemotePad.svelte` | 0/24 (0%) | 0/12 (0%) | 0/7 (0%) |
| `src/lib/components/RoomControls.svelte` | 0/102 (0%) | 0/73 (0%) | 0/26 (0%) |
| `src/lib/components/ScenePicker.svelte` | 0/8 (0%) | 0/5 (0%) | 0/4 (0%) |
| `src/lib/components/Scenes.svelte` | 0/61 (0%) | 0/56 (0%) | 0/23 (0%) |
| `src/lib/components/SceneSpeedSlider.svelte` | 0/5 (0%) | 0/5 (0%) | 0/3 (0%) |
| `src/lib/components/Slider.svelte` | 24/50 (48%) | 7/42 (16.66%) | 10/16 (62.5%) |
| `src/lib/components/TextEntry.svelte` | 0/12 (0%) | 0/14 (0%) | 0/2 (0%) |
| `src/lib/components/TimerPicker.svelte` | 0/16 (0%) | 0/19 (0%) | 0/6 (0%) |
| `src/lib/components/Toggle.svelte` | 0/2 (0%) | 0/7 (0%) | 0/1 (0%) |
| `src/lib/components/Users.svelte` | 0/108 (0%) | 0/77 (0%) | 0/20 (0%) |
| `src/lib/components/VolumeControl.svelte` | 0/6 (0%) | 0/8 (0%) | 0/3 (0%) |
| `src/lib/components/WakeButton.svelte` | 0/14 (0%) | 0/7 (0%) | 0/3 (0%) |
| `src/lib/focus-trap.ts` | 0/35 (0%) | 0/37 (0%) | 0/8 (0%) |
| `src/lib/haptics.ts` | 0/12 (0%) | 0/8 (0%) | 0/4 (0%) |
| `src/lib/masonry.ts` | 0/33 (0%) | 0/4 (0%) | 0/7 (0%) |
| `src/lib/pwa.ts` | 0/17 (0%) | 0/11 (0%) | 0/3 (0%) |
| `src/lib/slider-commit.svelte.ts` | 9/9 (100%) | 0/0 (100%) | 4/4 (100%) |
| `src/lib/store.ts` | 0/400 (0%) | 0/279 (0%) | 0/109 (0%) |
| `src/lib/theme.ts` | 0/13 (0%) | 0/8 (0%) | 0/3 (0%) |
| `src/lib/wakelock.ts` | 0/30 (0%) | 0/21 (0%) | 0/9 (0%) |
| `src/main.ts` | 0/17 (0%) | 0/10 (0%) | 0/7 (0%) |

A 0/0 branch denominator means no measured branch, not tested decision cases.
Coverage excludes declarations (.d.ts), test files/fixtures, dependencies, build
output, and test/build configuration. CSS, HTML and static media do not have
JavaScript line/branch coverage. Compiled Svelte source maps define the counters;
these are not counts of markup lines or physical browser states. The legacy
worker VM and transpiled backup-validation executions are **not merged** into
V8 coverage. Their files stay at zero in the denominator, so this is explicitly
the instrumented Vitest baseline rather than a claim of total-suite coverage.

No global threshold is invented from test counts. Later batches can compare
these named module baselines and their enumerated decision cases. Coverage HTML,
JSON and function reports are generated locally/archived by CI; this document
and the Go function table are the reviewed snapshot.

## Existing failure observation and remaining limits

One initial Go 1.26.2 sandbox run reported
`TestHardwareRefreshKeepsStateFromACommandDuringThePoll` returning On=false
after a successful on command, before other tests failed on denied socket binds.
The isolated HTTP-recorder test itself does not bind a socket, so its assertion
failure is **not dismissed as a socket error**. Both complete-toolchain suite
pairs subsequently passed. A focused Go 1.27.1 diagnostic,
`go test -race -count=100 -run '^TestHardwareRefreshKeepsStateFromACommandDuringThePoll$' ./internal/api`,
also passed with no race report. This remains a timing-risk observation for
B05, not a proven fixed bug or permission to weaken that assertion. In particular,
B05 should examine asynchronous state-event consumption alongside synchronous
manager cache updates with a controlled ordering fixture. No production fix was
made in B00.

The live Samsung test remains skipped (SETU_LIVE_SAMSUNG_MAC was not enabled).
The preflight permission test ran as a non-root user; its existing root skip
remains documented. No hardware, full race suite, fuzzing, Linux/macOS matrix,
WebKit, real iOS, built-application browser journey, or production-binary runtime
smoke test is claimed by this batch.

The new reusable test workflow runs on pull requests and manual dispatch;
main/tag/manual image builds call that same workflow and depend on its success
for the same commit. It uses complete Go 1.23.0/1.27.1, Node 24, Bun 1.4.0 and
Chromium, repeats fresh suites, checks/types/builds, and archives coverage/failure
artifacts. YAML was parsed locally; hosted GitHub jobs and branch-protection
settings were not run or changed from this working tree. Required merge checks
must be selected in repository settings when this workflow is adopted. B14 adds
the broader native race/fuzz/resource/release checks.
