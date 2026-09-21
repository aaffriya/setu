# Setu regression testing plan

Status: regression implementation added across B01–B14 after B00, validated
21 September 2026. The user expanded the original B00-only scope and authorized
minimal production fixes for demonstrated failing regressions. See the
[implementation ledger, measured results and remaining release checks](testing-regressions.md).
The [B00 results](testing-baseline.md) and [named baseline inventory](testing-inventory.md)
remain historical records, not descriptions of the current worktree.
Reviewed 6–7 September 2026 against `5db400f` on `main`.

इस plan का उद्देश्य existing fixes को executable regression tests से सुरक्षित
करना है। इसे नीचे दिए गए छोटे batches में implement करना है। Existing tests को
दोबारा लिखने के बजाय उनकी gaps भरनी हैं और source-text checks को actual behavior
tests से मजबूत करना है।

## 1. Scope and evidence

Reviewed the current source/test inventory, package READMEs, runtime rules,
catalog registration, all locally available commit messages and changed-file
history, and targeted diffs for behavior changes. The local history contains
41 commits reachable from HEAD and 3 additional stash records. This is a
history-informed coverage audit, not a claim that every historical revision was
executed or that every line of every patch was independently proved correct.
No stash was applied and no other branch was checked out.

There is no standalone file named `catalog` or `isolated` in the current source
inventory. Relevant catalogs live in `internal/config/factory.go`, production
registration in `cmd/setu/main.go`, brand scene/app catalogs, and the web device
picker. Existing isolated loopback fixtures are particularly useful in Atomberg
and discovery tests.

The goal is executable coverage of supported behavior and failure boundaries:
commands, devices, accounts, persistence, automations, UI state, transport,
browser lifecycle, and the built single-binary application. Unit tests alone
cannot validate all of these boundaries. Use unit, component, protocol, and a
small number of application integration tests, plus optional hardware checks.

### Observed baseline

| Check | Result |
| --- | --- |
| Worktree before planning | Clean; HEAD `5db400f` |
| Go test inventory | 247 top-level `Test...` functions in 32 files; subtests are additional |
| `go test -count=1 ./...` | Passed with loopback socket access |
| `gofmt -l .` | No files reported |
| `go vet ./...` | Passed |
| `go build ./...` | Passed |
| `cd web && bun run test` | 71/71 passed across 10 files |
| `cd web && bun run check` | 0 errors, 0 warnings |
| `cd web && bun run build` | Passed |
| Go coverage | Unavailable: local toolchain reported missing `covdata` and coverage package setup failures |
| Race, fuzz, browser behavior coverage | Not run as part of this planning baseline |

The first sandboxed Go run could not bind an `httptest` loopback socket. The
uncached run with socket access passed. Do not treat the sandbox error as an
application failure, or cached test output as a fresh execution.

Local Go is `go1.26.2`; `go.mod` and Docker target Go 1.23. Phase 0 must measure
coverage on a complete, supported toolchain and verify minimum-version
compatibility. Do not invent a coverage percentage from test counts. Do not use
newer Go-only testing APIs, such as `testing/synctest`, while supporting 1.23.

### What existing coverage means

- API, automation, manager, users, inventory, events, and Atomberg already have
  useful behavioral tests, including several important regressions.
- Most web tests inspect source using string slices or regex assertions.
  `refresh-reconciliation.test.mjs`, for example, checks the presence of version
  bookkeeping without executing the race it is meant to prevent.
- The service-worker suite executes worker code with a fake environment; backup
  validation also executes actual validation functions. Preserve those useful
  tests rather than treating the entire web suite as text-only.
- `internal/control` has only two top-level test functions, covering a small
  subset of the full dispatch vocabulary. Samsung has one test in
  `samsung_test.go` plus six discovery/reachability tests; its main protocol
  surface needs substantially more coverage.
- `internal/device` and `internal/devices/wol` have no direct test files.
  Interface declarations need no artificial coverage, but reachability helpers
  and WoL driver behavior do. `web/embed.go` belongs in build/integration checks.
- The only workflow, `.github/workflows/build-and-push.yml`, builds and publishes
  images on main/tags/manual dispatch. It has no explicit test job or PR gate.
  `make test` currently runs only Go tests.

## 2. Contracts to settle before writing assertions

The latest code, intended runtime behavior, and existing regression tests must
be compared together. Neither a stale README nor an accidental implementation
detail should become a permanent test oracle.

| Contract | Test expectation / clarification |
| --- | --- |
| Samsung live reachability | `b1d4b1b` added `Reachable()` and opted Samsung into offline/recovery rules. `Online=true` still permits MAC-based wake. The Samsung README still says it does not opt in; correct that documentation in the relevant implementation batch. |
| Device labels | Latest rename behavior updates manager metadata without rebuilding a live driver. Keep protocol instance, state, order, and connections. An unusable entry may be built when repaired. |
| State authority | Automation conditions/baselines use manager views, not a driver's potentially stale `State()`. Live reachability is a separate, explicitly opted-in driver signal. |
| Restore atomicity | Inventory replacement and grant pruning are one backend state update. A whole browser backup restore is multi-step: devices restore first and remain restored if a later section fails; local preference changes roll back when automation save fails. Rollback itself is best effort if browser storage keeps failing. |
| Rate limits | Commands and single-device refresh share account/device buckets. Manual automation runs have separate account/rule keys in the same limiter, not a debit from every affected device's bucket. Webhooks have engine limits too. |
| Slider collapse | `sliderCommit` deliberately sends the last scheduled value even after its control unmounts. Do not cancel it in tests merely for convenient cleanup. Test cleanup must advance and drain the pending operation. |
| Unknown session | A missing/unreachable `/api/session` leaves UI permissions permissive; every server request still enforces access. This compatibility behavior must not be mistaken for server authorization. |
| Account switch | UI preferences remain browser-local; previous account devices, session, and pending device cache are cleared. Also test old asynchronous work completing after the switch; this is a coverage risk, not a proven fixed case. |
| JSON edge cases | Characterize `null`, missing values, partial RGB, unknown fields, and trailing JSON per endpoint. If current acceptance contradicts the intended command contract, record a bug and a failing reproducer; do not silently declare it valid or broaden scope into a parser redesign. |
| Startup preflight | A missing state directory may be created; probe files are removed. Do not assert that preflight never touches the filesystem. |

## 3. History-to-regression ledger

Every HEAD commit appears below, grouped where changes share a contract. Batch
IDs refer to section 6. Existing test references are evidence, not claims of
complete coverage. B00 attaches representative exact test names below; the
[full inventory](testing-inventory.md) distinguishes behavioral and structural
evidence. Names prove only their stated behavior, not every contract in a row.

| Commit(s) | Behavior to protect | Existing evidence and planned extension |
| --- | --- | --- |
| `5db400f` | Scene brightness locking; scene replay order; fan lamp independent of motor; rename retains driver; manager state authority; web dependency build | `TestUpdateAndRemove`, `TestStateReadsUseManagerAuthority`, `TestBrightnessStateLeavesTheActiveScene`; web `favourite replay respects per-scene brightness behavior and stops after a failed mode command` is structural only; B03, B04, B05, B08, B10 |
| `a4d2463` | Refresh reply uses final read model; browser holds newer command/WS state; resume/editor and zoom UX | `TestHardwareRefreshKeepsStateFromACommandDuringThePoll` (one timing failure observed in B00; see baseline), web `a device whose state advanced during the request keeps it` is structural only; B03, B05, B12 |
| `b1d4b1b` | Separate live reachability for Samsung and offline/recovery automation | `TestTVReportsReachabilityViaReachableNotOnline`, `TestOfflineAndOnlineTriggersUseLiveReachabilityNotAlwaysOnline`; B01, B07, B09 |
| `4239444` | Bearer handling, input limits/normalization, retained device/account semantics, fan-light optimistic power | `TestBearerSchemeIsCaseInsensitive`, `TestNameLimitCountsCharactersNotBytes`, `TestAccessIsExplicitPerDevice`; fan-light behavior remains structural; B01, B02, B03, B08 |
| `a208702` | Restricted response/token filtering, manual-run limiting, unusable device repair/removal, admin delete, account-cache clearing | `TestRestrictedSaveReceivesOnlyItsOwnWebhookTokens`, `TestManualAutomationRunsAreRateLimited`, `TestOnlyTheAdministratorMayDeleteADevice`, `TestWebSocketStopsSendingStateAfterAGrantIsRevoked`; account-switch web tests remain structural; B02, B03, B04, B08 |
| `8ee6ebe` | Catalog labels, inventory/grant WS invalidation, recovery triggers, timed/guarded actions, UI device tools | `TestProductionDeviceCatalogGroupsManualPicker`, `TestWebSocketSignalsEveryInventoryMutation`, `TestRetainDevicesAndStateUpdateCommitTogether`, `TestTimedSchedulePreservesDeclaredOrderWithinOneOffset`; B02, B04, B06, B07, B08 |
| `4de8676` | Accounts, explicit grants, nested rule ownership, metrics/presence, preflight, model/driver migration | `TestSessionDescribesTheAccount`, `TestPresenceTriggerFiresOnArrival`, `TestPreflightLeavesNoFilesBehind`, `TestLoadUpgradesVersionOneDevices`; extend B01, B02, B04, B06, B07 |
| `f6a4f97` | Full queue does not consume cooldown; safe manager close/replace; fresh beacon resolution; held key release; multi-room picks; fan backup actions | `TestFullQueueDoesNotConsumeCooldown`, `TestCloseWaitsForInFlightCommandAndRejectsNewOperations`, `TestResolveIPReplacesStaleCacheWithFreshBeacon`, `TestCloseReleasesHeldKeyAndPreventsReconnect`; B05, B07, B08, B09, B11 |
| `bda4783` | Package/runtime documentation and architecture constraints | Documentation/architecture review; no runtime test for wording. B00 named inventory and measured baseline now recorded; B14 keeps documentation aligned |
| `e53755b` | Atomberg listener, discovery, push state, capabilities and fan controls | `TestListenerPushesStateToTheFan`, `TestFanCommandsGoOnTheWire`, `TestDecodeStateString`; B01, B08, B11 |
| `e7063a9` | Stored inventory/discovery replaces YAML configuration; env settings; MAC identity; shared slider commit and layout changes | `TestAddedDeviceSurvivesRestart`, `TestLoadFromEnvironment`, `TestScanReportsBeaconedFans`; B00 `slider still commits the scheduled value after its control unmounts` now executes in Chromium; B01, B04, B08, B11, B12 |
| `7fb189d` | Diagnostics, one-device refresh, room commands | `TestPerDeviceRefreshAndDiagnostics`, `TestDiagnosticsKeepLatestPollAndCommandOutcome`; `room controls combine targets from multiple selected rooms` remains structural; B05, B08 |
| `985f99d`, `2a8dca4`, `f997c28` | Modal scrolling, focus, mobile editor/layout and button usability | `Settings locks background scroll and modal scrollers contain gestures`, `automation mobile layout and form focus stay inside their bounds` are structural only; rendered interaction remains B08/B12 |
| `a6ee103` | Frontend dependency/CSS build changes | B00 type/build checks pass with pinned test tooling; no behavior test for dependency metadata; B12/B14 |
| `a4767b3` | Nested bounded automations, serialized control, reconciled errors, event recovery, WoL reliability, modal focus | `TestNestedAutomationRunsInlineInActionOrder`, `TestCommandWaitsForInFlightPoll`, `TestCommandReconcilesAmbiguousTransportFailure`, `TestRecoverableSubscriberGetsCoalescedResync`; B00 `sendCommand preserves the server error and reconciled device state`; B05, B06, B07, B11, B12 |
| `2f4ba32` | Sectioned backup, rollback, server automations/webhooks, command safety, focus trap | `TestWebhookUsesOnlyPerRuleHeaderToken`, `TestValidateDoesNotExecuteAndExecuteSharesValidation`, executable `backup validation rejects malformed favourites and scenes before restore`; rollback/focus remain structural; B01, B06, B07, B12 |
| `8d09b8c` | MAC resolution instead of stored IP hints | `TestResolveIPCachesAndReresolvesAfterInvalidation`, `TestDiscovererVerifiesCandidateMAC`; B04, B09, B10, B11 |
| `d37dd0a` | Adaptive polling, manual refresh, activity hints | `TestAdaptiveInterval`, `TestManualRefreshWhenScheduledPollingDisabled`, `TestActivityDoesNotPostponeActivePolls`; B03, B05 |
| `3448105` | WiZ tunable-white capability/range/scene restrictions | `TestTunableWhiteModelCapabilities`, `TestTunableWhiteScenes`, `TestViewOfIncludesColorTempRange`; B01, B08, B10 |
| `49b9e17` | PWA cache recovery, canonical shell, stale assets, request timeout, lifecycle reconnect | `TestStaticHandlerCacheControl`, worker `canonical cached root serves refresh without the network`; B00 `listDevices aborts a stalled request at eight seconds and drains its timer`; broader B03, B12, B13 |
| `02618b7` | Defensive device/localStorage normalization | B00 `sendCommand preserves the server error and reconciled device state` exercises partial normalization; `backup validation rejects malformed favourites and scenes before restore` executes admission. Broader defensive stores remain B03/B06 |
| `795806a` | Pointer slider and initial splash behavior | B00 `slider shows keyboard changes immediately and commits only the last settled value` executes keyboard/runes; pointer and splash behavior remain B08/B12 |
| `874cd6d` | Manual scenes exclude generic WoL; brightness behavior | `Scenes require an eligible non-WoL device before opening` and `manual scenes retain a dimmable fan lamp while its motor is off` are structural only; B03, B08 |
| `703f5b0` | Multi-architecture static image/release | B00 reusable test gate now precedes image publication; multi-architecture runtime evidence remains B14 |
| `c384082` | Generic WoL and wake UI | `TestMagicPacketFormat`, `TestMagicPacketRejectsInvalidMAC`; no direct WoL driver behavioral suite yet; B08, B11 |
| `94d9e98` | Device controls/connection handling and local certificate tooling | `TestCloseReleasesHeldKeyAndPreventsReconnect` covers one connection lifetime; other controls and certificate tooling remain B03/B09/B12/B14; temp certificates only |
| `35572be` | Install affordance and resilient local persistence | `restore has one action for every section present in the file` is structural only; installation and resilient storage behavior remain B06/B12 |
| `62d8a16` | Manual scene capture/replay, theme override, wake-lock concurrency | `manual scene replay serializes commands for each device` is structural only; broad scene/theme/wake-lock execution remains B03/B06/B12 |
| `fcb05cc` | Native TLS, PWA assets and wake lock | `TestTLSNeedsBothFilesAndMovesTheDefaultPort`, `TestPreflightCatchesAnUnusableCertificate`; build checks pass; wake-lock/PWA application behavior remains B01/B12/B13 |
| `8e67226` | Persistent WS lifecycle, concurrent polling, static assets | `TestPollOnceConcurrent`, `TestPollerRace`, `TestStaticHandlerCacheControl`; browser reconnect and remaining protocols remain B03/B05/B09/B13 |
| `aad4591` | Samsung power-state transitions and remote UI | `TestPollReportsMissingLiveResponseWithoutDisablingWake`; physical power transitions and remote UI remain B08/B09 |
| `c9e1808` | TV text/IME, hold/release, absolute volume/mute | `TestCloseReleasesHeldKeyAndPreventsReconnect` covers held-key shutdown only; IME, volume/mute and other protocol paths remain B01/B08/B09 |
| `f34fb3f` | Default bind port/config behavior | `TestLoadDefaultsWithEmptyEnvironment`, `TestLoadRejectsBadValues`; B01/B14 |
| `9caff4a` | Favorites retain direct-mode brightness | `favourite replay respects per-scene brightness behavior and stops after a failed mode command` is structural only; B03/B08 |
| `5598308` | Hardware labels, app/key shortcuts, volume, haptics | `TestLoadUpgradesVersionOneDevices` covers current model/driver migration; apps, key catalogs, volume and haptics remain B01/B04/B08/B09/B12 |
| `3451354` | Samsung app launch fallbacks and power controls | No isolated app-launch fallback regression yet; Samsung held-key and reachability tests do not prove it; B09 |
| `b45ef9f` | Capability-driven card controls, color/temp/scenes, theme and favorites | `TestTunableWhiteModelCapabilities`, `TestPilotResultReportsOneActiveLightMode`; capability-driven card/theme/favorites behavior remains B01/B03/B08/B10/B12 |
| `322970a` | App shell, REST/WS, store, drivers, config, resolver, embed | `TestFactory`, `TestBusPublishSubscribe`, `TestARPResolverLookup`, `TestNonAPIPathStillServesTheApp`; broader foundation tracked in named inventory and B01–B14 |
| `238ffd1` | Initial repository/license | No runtime regression case required |
| Stash `20cec86`, `622f9d4`, `a2880e4` | Historical runtime/poller/scene/theme/wake-lock/PWA/assets work | Inspected as history context only; map surviving behavior to B03/B05/B12. Do not restore obsolete code or treat stash-only behavior as a shipping requirement. |

## 4. Testing architecture and mocks

### Keep runtime architecture small

- Go uses `testing`, table-driven cases, `httptest`, `t.TempDir`, contexts,
  channels, and existing device/resolver/scanner seams. No mocking framework,
  generated mock forest, service layer, or new runtime dependency.
- Use real manager, event bus, inventory, store, users, and engine in boundary
  tests. Fake devices or transports at their edges. Mocking both sides of a
  boundary would hide the contract being tested.
- Prefer package-local `_test.go` helpers. Extract a shared test helper only
  after multiple packages concretely need the same fixture; it must never be
  imported by production packages.
- A fake must implement only the capabilities needed by its test. One device
  implementing every capability would mask unsupported-capability bugs.
- Do not add production driver flags, fake devices in the shipped catalog, a
  debug HTTP endpoint, or another deployed service to support tests.

### Web runner decision

Retain the existing Node test command during migration. Add a Vite-compatible
Vitest setup for actual TS modules and Svelte compilation, with Browser Mode
for rendered components. Use Playwright for the small built-application suite.
All additions are development dependencies; exact compatible versions must be
verified against this repository's Svelte/Vite/Bun versions in B00.

This choice provides compiler support for `.svelte.ts` runes and a real DOM for
pointer/focus tests. Svelte documents Vitest for unit/component testing and
Playwright for end-to-end testing in its [testing guide](https://svelte.dev/docs/svelte/testing).
Vitest's [Browser Mode](https://vitest.dev/guide/browser/) provides the browser
execution path. Prove one rune/component test before expanding the setup.

Avoid adding jsdom, happy-dom, MSW, Storybook, and multiple assertion frameworks
by default. Use a small fetch stub, controlled promises, and the browser's
actual DOM. If a missing facility requires another dependency, document the
specific test that cannot be covered with the chosen tools.

| Boundary | Fixture/control | Assertions |
| --- | --- | --- |
| Device capability | Small recording fake; selected call can block/fail | Exact method/value, counts, ordering, no I/O on rejection |
| MAC lookup/scanning | Existing interfaces with sequence/error/cancel results | Cache order, invalidation, canonical identity, unknown driver stays unknown |
| HTTP/UPnP/SSDP/UDP/WS | `httptest`/TLS server, existing `http.Client` transport seam, ephemeral loopback sockets | Real request/frame bytes, reply decoding, EOF/error/timeout handling |
| Time | Existing limiter `now`, explicit engine evaluation timestamps, test-controlled channels | Before/at/after boundaries; cooldown, stable periods, coalescing |
| Go timers without a seam | First use controllable state/time already accepted by code; add a narrow concrete time function only for a demonstrated untestable branch | No generic clock interface or newer-Go-only APIs |
| Disk | One temp state directory per test; real files and fresh reload | Atomic state/grants, preserved sections, permissions, failure cleanup |
| Rare disk failures | Portable path-conflict/rename failure fixtures first; a narrowly scoped concrete operation hook only if required | Specify failure before versus after rename; do not fake the whole store |
| Browser API/store | Fake fetch/API boundary, deterministic storage and WS, deferred promises, fake timers | Externally observable state/errors/calls; no parsing source to imitate behavior |
| Components | Compiled Svelte with real mounted DOM; API/optional OS features controlled | Roles/labels, pointer/keyboard actions, emitted commands, visible state |
| App integration | Real server stack and compiled web; test-only device registration on loopback | Browser action → API → control → fake device → events → UI |

Transport fixtures must be incapable of broadcasting to the household LAN.
Use injected loopback targets and an in-memory packet recorder for WoL. Existing
Atomberg `newTestListener`/`newTestFan`, sequence resolvers, and API fake-device
helpers are starting points, not reasons to create a new abstraction layer.

Every test owns and cleans its goroutines, listeners, timers, subscriptions,
stores, browser context and globals. Global ARP-path/environment overrides must
be restored and cannot run in parallel. Synchronize with barriers/channels,
not sleeps whose elapsed time determines correctness. Use bounded timeouts only
to detect a hang. Isolate web module initialization/listeners between cases;
resetting mock call counts alone does not reset `store.ts` or wake-lock state.

## 5. Coverage model and contract fixtures

Use three statuses for each regression: **existing behavioral**, **structural
only**, and **planned behavior**. A passing source-text assertion does not
complete a behavioral item. Each implemented item needs:

`regression ID → commit/contract → production path → exact test name → level →
fixture → meaningful assertion → verification result`.

Use small, reviewed JSON fixtures under a proposed `testdata/contracts/` only
where both Go and web genuinely consume the same schema. Candidates are:
device views for all six registered driver types, scene metadata including
`brightness_locked`, command success and reconciled failure, session, inventory
invalidation, and v1/v2 inventory/backup data. Use synthetic tokens/MACs/names.
Do not generate expected fixtures from the same function being asserted.

The capability matrix must cover every command below through validation and
dispatch; an appropriate subset also goes through API, metadata, optimistic UI,
automation safety, scene capture, and backup validation:

| Command family | Required cases |
| --- | --- |
| `on`, `off`, `wake` | Correct capability, zero transport on unsupported action, exact dispatch, transport failure |
| `set_brightness`, `set_color`, `set_color_temp` | Boundary/range/type handling; RGB channels; hardware floor versus API range; fan lamp versus bulb power |
| `set_scene`, `set_scene_speed` | Catalog membership, dynamic/static behavior, range, locked brightness, mutually exclusive light modes |
| `set_speed`, `set_sleep`, `set_timer`, `set_light` | Device ranges/options and true booleans; motor/lamp independence; timer cancel/reset |
| `volume_up`, `volume_down`, `mute`, `set_volume` | Relative versus absolute dispatch, real mute reconciliation, bounds, unsafe automatic actions rejected |
| `key`, `key_down`, `key_up`, `send_text`, `launch_app` | Strings/limits, key/app catalogs, hold/release and IME; no automated non-idempotent replay |
| `run_automation` | Engine-only nested action, ownership and bounded execution; never a device command |

For a new capability, update this matrix and test capability support, control,
manager metadata, API serialization, automation admission, web normalization/
optimistic state, `DeviceCard`, manual scene behavior, and backup compatibility.
For a new driver using existing capabilities, require protocol and registration
tests without adding brand-specific card markup.

## 6. Implementation batches

**B00 is implemented**; B01–B14 below are **not started**. P0 protects
permissions, data, and recent state regressions; P1 completes functional coverage; P2 adds broader resilience
and resource evidence. Split a large batch into small reviewable changes without
changing its acceptance criteria. Proposed filenames are suggestions, not files
already present.

### B00 — Baseline, runner, and traceability (P0)

Implemented locally. [Results](testing-baseline.md) record the pinned runners,
247 existing Go functions, 76 web tests, per-package/function and per-module
coverage, two fresh process runs, failing discovery probes, and a caught
debounce mutation. The reusable PR gate also precedes image publication.
Hosted CI execution remains to be observed after adoption.

- Inventory every current test by behavior and level; attach names to the ledger
  without duplicating tests that already assert the contract.
- Run coverage on a complete Go toolchain, record per-package/function results,
  and establish the frontend coverage denominator from production source.
- Add unit/component runner configuration, deterministic setup/teardown, and
  one executable API-module test plus one compiled rune/component test.
- Preserve `bun run test` as a command running all required web suites; optional
  focused scripts may select unit/component/E2E. Include all non-E2E suites in
  the default test gate, so new files cannot silently be ignored by a glob.
- Add a PR test workflow early for existing checks; B14 extends it. Freeze the
  chosen dev-tool versions in Bun's lockfile and resolve the repository's
  npm-lockfile maintenance policy explicitly if manifests change.
- Done: uncached suites run twice in fresh processes, test discovery is proven,
  coverage baseline is real, and the six-driver production catalog is unchanged.

### B01 — Commands, capability metadata, and configuration (P0)

Targets: `internal/control/control_test.go`, proposed
`internal/device/device_test.go`, existing config/preflight/main tests.

- Table-drive every command in section 5: valid values, min/max and outside,
  missing/wrong/null values, unknown action, unsupported capability, and device
  error propagation. `Validate` never executes; `Execute` dispatches exactly
  once after equivalent validation.
- Verify `ReportsReachability` combinations: pollable-only, reporter false,
  reporter true, opted-in separate `Reachable()`, and untrusted separate signal.
  Cheap cached reads must cause no transport calls.
- Verify metadata ranges/options/scenes/apps, empty JSON arrays, and optional
  `brightness_locked` compatibility. A metadata-only struct needs no getter
  tests that simply repeat its literals.
- Extend config/factory boundaries: normalized brand/driver/MAC, IDs and Unicode
  character limits, duplicate registration behavior, readable catalog labels,
  unknown driver rejection, v1 field upgrade, defaults/invalid env/TLS pairs.
- Preflight: usable certificate pair, missing/mismatched pair, writable probe
  cleanup, invalid/unavailable bind address, poll floor/negative/zero behavior,
  warning/fatal ordering. Keep tests independent of host UID/interfaces where
  their result is not the subject of the test.
- Done: every command has success, invalid-input, unsupported-capability and
  transport-error evidence, using independent capability fakes.

### B02 — API authorization, users, and rate limiting (P0)

Targets: existing `internal/api/*access*`, `audit`, `routing`, `ws`, `ratelimit`
tests; `internal/users/users_test.go`.

- Build a route × principal table from `Server.Handler`: anonymous, bad token,
  admin, read-own/read-other, modify-own/modify-other, and no grants. Include
  unusable IDs, unknown IDs, optional missing services and wrong methods.
- Assert status, response filtering, and **zero hardware/persistence mutation**
  on denied operations. `read` means a user may control granted devices; delete,
  users, and installation-wide export/replace remain admin-only.
- Cover every response path, including PUT/rotation results, histories,
  diagnostics, generated webhook tokens, and initial/recovery WS snapshots.
  Nested rule ownership must reach a fixpoint; a restricted merge preserves
  unseen rules, cannot steal their IDs, and cannot alter installation pause.
- Revoke grants, rotate/delete tokens, and edit roles while sockets stay open:
  later frames cannot expose old grants; inventory invalidation contains no
  private membership data. Test reconnect and event-overflow recovery too.
- User persistence: create/update/rotate/delete failures leave registry and
  disk consistent; old token invalidation, bounded users/grants, Unicode names,
  duplicate grants, malformed stored users, hash-only storage/export.
- Limiter: shared command/refresh budget; per-account separation including a
  user called Admin; distinct device/rule keys; refill/cap/eviction and
  concurrency; `429`/`Retry-After`. Do not assume manual runs debit device keys.
- Done: all mounted routes have explicit allow/deny coverage and denied calls
  cannot bypass the server through another response or WebSocket path.

### B03 — Executable API/store, ordering, scenes and account isolation (P0)

Targets: `web/src/lib/api.ts`, `store.ts`; proposed `web/tests/unit/api.test.ts`,
`store-refresh.test.ts`, `store-command.test.ts`, `store-account.test.ts`,
`store-scenes.test.ts`, `store-websocket.test.ts`.

- Normalize malformed/partial device, diagnostic, discovery and session data;
  preserve supported catalogs/ranges/flags. Test HTTP auth headers, ID encoding,
  WS URL encoding, HTTP/HTTPS mapping, JSON versus non-JSON errors, `ApiError`
  reconciled device, 8-second list timeout, superseded abort and activity throttle.
- Start an old refresh; deliver a newer command or WS event; finish the old
  response. Assert newer state remains while returned membership/metadata are
  reconciled. Repeat with overlapping full refreshes, one-device refresh,
  delete/add/rename, failure and revoked access.
- Queue A1/A2 on one device and B1 on another. A2 waits for A1; B1 starts without
  waiting. Old successes/failures cannot overwrite later intent, failed queues
  recover, rollback touches only the target, and authoritative error views are
  applied under the intended precedence rules.
- Switch from account A to B with pending REST/session/command/WS work. Complete
  A's old requests after B is active, including B offline. Assert no old device
  cache/session resurrects and no queued A action is sent using B's token.
  This adversarial scenario may expose a new bug; do not weaken it to match
  source-pattern tests.
- WiZ locked scene: old favorite containing brightness sends only the scene.
  Unlocked fan-light favorite sends brightness then scene; failure stops that
  chain. Direct RGB/temp favorites send mode then brightness only on success.
- Capture/replay scenes for on/off bulbs, TV, fan and fan-light, zero lamp
  brightness, missing devices and generic WoL. A stopped motor can retain its
  lamp. Scene metadata outranks constituent temperature. Same-device replay is
  ordered and stops after failure; other device chains continue concurrently.
- One connecting/live WS only; stale callbacks cannot replace it. Test bad
  frames, backoff cap/reset, unauthorized reconnect stop, half-open resume,
  burst inventory events and exactly one needed trailing reconciliation.
- Done: actual imported modules reproduce the high-risk races and scene
  sequences; source-string assertions no longer stand in for those behaviors.

### B04 — Atomic state, inventory lifecycle, and migration (P0)

Targets: existing store/inventory/users/API device suites; fixture files in
package `testdata` as needed.

- Store: missing/corrupt/unsupported/oversized input, unknown fields/trailing
  data, v1 upgrade, valid/invalid legacy automation adoption, independent opaque
  sections, concurrent updates, exact size edges, file mode and temp cleanup.
- Failure before rename must leave old committed data readable. A failure after
  rename is a different durability state: characterize it explicitly instead
  of assuming any returned error proves the old file is still installed.
- Inventory: 64-device cap, duplicate ID and same-brand MAC, allowed cross-brand
  MAC, derived-ID collisions, unsupported constructors, all-or-nothing replace,
  and release of every device constructed before failed persistence/validation.
- Rename during live work preserves instance, protocol connection, state, order,
  capabilities and diagnostics. New labels appear in snapshot, command response
  and reconciled error response; reload retains them. Failed persistence does
  not expose successful labels in RAM.
- Unusable entries remain exportable/listed with reason; only repairable fields
  are offered; repair brings the device live once, removal closes/removes once.
- Delete/replace and grant pruning commit together; forced write failure changes
  neither registry nor inventory. Delete then re-add the same MAC-derived ID
  must not restore old permissions.
- Done: reload and in-memory observations agree at each supported transaction
  boundary; partial whole-backup behavior remains separately tested in B06.

### B05 — Manager, polling, event recovery, and diagnostics (P0)

Targets: `internal/manager`, `internal/events`, API refresh/WS suites.

- Extend existing operation-lock tests with channel barriers: poll/command never
  overlap on one device; independent devices progress; remove/replace/close
  wait for in-flight work and invalidate or redirect captured handles correctly.
- Verify label updates across lifecycle operations, no hardware I/O for
  snapshots/diagnostics, empty `[]`, bounded diagnostic text/latest outcome,
  and snapshot authority even while event consumers are backlogged.
- Success publishes the expected state; unchanged polls do not duplicate events.
  Input errors do not repoll; ambiguous transport failure repolls once;
  sentinel fallback differs from ordinary errors and preserves diagnostics.
- Test every adaptive interval boundary just before/at/after it, configured
  floor, disabled schedule with manual refresh, initial `Ready`, in-flight
  reuse, 5-second reuse expiry, cancelled waiters and shutdown.
- Replace the elapsed-speed assertion in `TestPollOnceConcurrent` with a barrier
  proving all polls enter before any are released, so CPU load does not decide
  correctness.
- Force event overflow while publishing and cancelling subscriptions. Verify
  non-blocking publication, idempotent cancellation, coalesced resync, and
  ordered authoritative snapshot recovery in manager, automation and WS.
- Done: ordering assertions are deterministic and pass race/shuffle runs;
  diagnostics and snapshot reads have transport call count zero.

### B06 — Browser backup/restore and local preferences (P0)

Targets: `backup.ts`, `backup-validation.ts`, persistence functions in `store.ts`,
`BackupRestore.svelte`; proposed executable backup/storage tests.

- Test all selectable sections and combinations with create → serialize →
  validate → restore. Omitted sections stay untouched; selected empty sections
  clear their data. Never include access token/device cache; automation webhook
  hashes remain permitted in the server export form, plaintext is excluded.
- Validate format/version, 256 KB limit, malformed JSON/types, RGB/action values,
  favorites/scenes, v1 device upgrade, order/expanded/room/theme data.
- Restore portability filters actions by real capabilities/ranges/catalogs;
  missing devices, unavailable presence/reachability, and invalid nested targets
  disable affected rules and callers to a fixpoint. Input backup remains intact.
- Inject a failure at inventory replace, following list fetch, automation fetch,
  each local write and automation save/revision conflict. Assert which server
  sections remain committed, local rollback and the UI's accurate partial-result
  message. Include rollback-write failure without claiming guaranteed recovery.
- Corrupt/disabled/full localStorage fails softly in ordinary app state. Test
  250 ms cache coalescing, latest-value flush on hide/pagehide, account-cache
  clearing, reset preserving token, and removal pruning keyed preferences/scenes.
- Done: actual restore functions execute; failure-stage matrix demonstrates
  exactly what is and is not atomic.

### B07 — Bounded automation model, triggers, and execution (P1)

Targets: existing engine/trigger tests; proposed `model_test.go`; API webhook
and automation suites. Preserve existing substantial regression coverage.

- Exhaust validation boundaries: 64 rules, 4 rule/action conditions, 16 actions,
  2 workers, queue 32, history 20, 8 levels, 128 expanded actions, 960 delay
  seconds; action delay 60, offsets 0–1439, cooldown 3600, stable time 300/900,
  offline/recovery threshold 1–1440. Use limit and limit+1, not huge payloads.
- Every metric/comparator and capability pair; crossing rather than repeated
  matches; offline numeric suppression; stable-time reset; startup baselines;
  unreachable episode rearming and completed-minute recovery comparisons.
- Presence arrival/departure, incomplete ARP, unavailable source, stable periods
  and rule removal/re-add. Inventory remove/re-add and event resync must not
  manufacture a recovery; unrelated edits must not rearm an ongoing outage.
- Schedules: weekday, minute dedupe, midnight offsets, no missed-step catch-up,
  wall-clock/timezone and DST semantics where relevant. Define expected behavior
  before testing ambiguous local-time transitions; no real clock waiting.
- Guards use manager state just before each action; nested calls retain order;
  timed rules run only offset zero manually/nested; full queue does not consume
  cooldown; stale queued triggers cannot run replacement rules.
- Cover cycles, numeric feedback oscillation versus settling, implicit power
  effects of brightness/speed, and transitive disabled/missing targets. Bound
  execution even when rules change mid-run; cancellation releases workers.
- Webhooks: header token only, body cannot choose actions, rejection before body
  read, 4 KB body cap, hashed secrets, token rotation/edit persistence, dedupe,
  rate window, revision conflict, full queue and RAM-only history on restart.
- Done: each limit and trigger type has positive/negative/boundary evidence;
  saturation tests observe worker/queue counts rather than elapsed speed.

### B08 — Rendered capability controls and management screens (P1)

Targets: compiled `web/src/lib/components/*.svelte` and `App.svelte` tests.

| Component group | Behavioral cases |
| --- | --- |
| `DeviceCard`, `Toggle`, `WakeButton` | All six driver shapes, supported controls only, online versus power, correct disabled states, wake success/failure feedback |
| `Devices` | Server catalog Type → Brand → Model label flow; earlier selection resets dependent values; hidden driver comes from selected catalog; scan/manual add/duplicate/errors; repair/remove and permission changes |
| `Slider` | Track tap, step/clamp, keyboard arrows/Home/End, disabled state, right click/second pointer, capture failure/loss, release outside, cancel/blur and hover after lost mouseup |
| Brightness/temp/scene-speed/volume/fan-speed sliders | Real device ranges; trailing debounce sends final value once; server updates while dragging; intentional post-unmount commit; no unsupported commands |
| `ColorPicker`, `ScenePicker`, `TimerPicker`, `Favorites` | Values and selected mode reflect state; static/dynamic/brightness-locked catalogs; timer options/cancel; save/apply/remove with exact command order |
| `RemotePad`, `TextEntry`, `AppShortcuts` | Key tap/hold/release; pointer cancellation/card teardown releases held key; IME open/close, Unicode text, send errors, correct app/key selection |
| `RoomControls` | Multi-room union without duplicates, remembered deselections, missing/non-switchable devices, bounded four-command concurrency, partial failures and focus return |
| `Scenes` | Eligible-device gate including WoL exclusion; capture/name/create/delete; motor/lamp cases; missing target skip and failure visibility |
| `Users` | Roles/grants, add/edit/delete/rotate, generated token visibly shown before leaving, error state; no fake admin record or default broad grants |
| `Automations` | All trigger editors, metric/typed catalog values, bounded guards/offsets/nested targets, incomplete draft cannot save, restricted pause, conflicts and generated webhook tokens |
| `DeviceDiagnostics`, `BackupRestore` | Cached diagnostics and isolated refresh; section preview and accurate restore success/partial-failure feedback |
| `App`, `AppIcon` and shell | Search/order/arrange completion, empty/unauthorized/offline states, settings permissions, readable fallback labels, relevant visual state |

Do not snapshot every class or decorative icon. Interact by accessible role and
label, assert visible results plus emitted API calls. Keep shared slider logic
tests central while proving each wrapper supplies the right range/command.

Done: each functional component group above has executable interaction coverage;
replaced regex checks are removed only after equivalent or stronger tests pass.

### B09 — Samsung protocol coverage (P1, high risk)

Targets: split focused files beside `samsung.go` for power, remote, apps,
volume/IME, tokens; extend discovery tests.

- Power: On sends recorded WoL without resolution; Off checks live power before
  toggle; grace-window before/at/after expiry; REST failure clears stale power
  after grace while preserving wake availability and reporting live reachability.
- Remote TLS WS: first pairing response/token, reuse, no unsolicited background
  pairing without cached token, unauthorized/malformed/EOF frames, write failure,
  invalidation/reconnect, no reconnect after close.
- Keys: catalog rejection before I/O; click/press/release frames; held-key
  replacement, mismatched release, watchdog and close exactly once.
- Text: IME event parsing, empty/oversized/Unicode text, wire encoding and input
  closure. UPnP: request action/body, volume bounds, XML parsing, mute readback,
  malformed/error replies and state/event behavior.
- Apps: cached/discovered/static candidate IDs, fallback on refusal, success
  statuses, unknown catalog item, exact-name precedence and ambiguous matching.
- Tokens: synthetic token in temp path, normalization/mode, absent/corrupt file,
  write failure; tokens never leak into API view or diagnostic fixtures.
- Done: real HTTP/XML/WS exchanges with local peers cover the driver surface;
  no real TV, LAN scan or wake packet is required by default tests.

### B10 — WiZ wire protocol and scene catalogs (P1)

Targets: existing WiZ tests and proposed transport/catalog tests.

- Assert actual UDP request and reply handling for every supported capability,
  command acknowledgment failure, malformed/truncated/foreign response, timeout,
  stale IP invalidation and next-command resolution order.
- Cover color bulb versus tunable-white interfaces, Kelvin limits, white scene
  IDs 9–16, full catalog IDs/labels/dynamic/brightness-lock metadata, unsupported
  scene refusal, and hardware brightness floor of 10%.
- Exercise actual command → state/event and poll → state paths: direct dimming
  leaves scene/speed; RGB and white clear incompatible mode; scene wins over its
  constituent temperature; static scene clears stale speed. Existing helper
  tests are necessary but do not prove wire methods invoke them correctly.
- Extend discovery: duplicate MACs, unknown modules, lossy repeats, cancellation,
  no response, invalid MAC and verified identity without ARP availability.
- Done: wire, state, metadata, API and web agree on each supported light mode.

### B11 — Atomberg, resolver, WoL, and example contract (P1)

- Extend Atomberg's existing isolated fixtures: beacon length/prefix/hex/model,
  state bitfields, proxy stripping, stale versus fresh beacons, sighting cap,
  multiple fans/watchers, unregister/re-register and listener close races.
- Fan/FanLight command payloads for every option; no acknowledgment is invented;
  poll accepts only a newer relevant broadcast, timeout wraps the sentinel;
  fan/light state independence, timer index mapping and invalid-input no-I/O.
- Resolver tests: MAC normalization/format round-trip, malformed and incomplete
  ARP rows, duplicate/invalid IP, missing/unreadable table and normalized
  neighbour keys. Scanner timeout/error aggregation and configured annotation.
- WoL: retain packet layout tests; add directed broadcast calculation/dedup,
  interface cases, ports 7/9 and bounded repeats, partial success/all failures,
  invalid MAC before socket work; record sends instead of actual broadcasts.
- Direct WoL driver tests: only advertised wake capability, no poll, no fabricated
  live state, factory registration and failure propagation. Example driver stays
  test/template-only and excluded from production.
- Linux/macOS reuse-port code gets native OS execution where supported; other
  target builds verify compilation without claiming runtime/hardware coverage.
- Done: all supported driver families have isolated protocol and lifecycle
  evidence, and no default test depends on `/proc/net/arp` or a physical device.

### B12 — Browser lifecycle, accessibility, layout and PWA helpers (P1)

- `focus-trap.ts`: initial dialog focus preserves deliberate autofocus; forward/
  backward Tab wraps, zero focusable items, disabled/hidden items, parent yields
  to child, Escape belongs to child, successor focus is not stolen on destroy.
- Shell/modal browser tests: body stays fixed while dialog scrolls, opener
  focus returns, small viewport/editor bounds, search close and arrange Done,
  first-paint theme/splash, keyboard and pointer usability.
- `theme.ts`: system/light/dark, invalid storage and write failure, stale class
  removal. `haptics.ts`: missing/throwing API and throttle boundaries.
- `wakelock.ts`: reference counts, simultaneous request dedupe, denied request,
  late acquisition after hide/release, stale release event and foreground reacquire.
- `pwa.ts`: secure/unsupported/standalone/iOS paths, captured install prompt,
  installed event and failed prompt. Platform prompt availability is simulated;
  no automated claim that real iOS installation was verified.
- `masonry.ts`: order/resize changes, empty/hidden containers, observer teardown
  and rendered layout. Layout assertions need a browser, not fake zero-sized DOM.
- Resume burst (`pageshow`/visibility/online) coalesces refresh, `pagehide` closes
  and flushes, and recovered WS state is reflected in the shell. Include built
  app zoom/gesture behavior without relying only on CSS text matching.
- Done: Chromium exercises interaction; WebKit validates the focused mobile
  regressions in B13. Real iOS OS-level gesture behavior remains a manual check.

### B13 — Service worker and application integration (P1)

- Extend existing worker execution tests: never cache `/api` or `/ws`, canonical
  root, redirected/HTML/error assets rejected, cache read/write/delete failures,
  old Setu cache removal without touching unrelated caches, hashed boot manifest.
- Browser tests serve **built** assets: first load, offline reload, old-to-new
  release update, absent stale chunk, `/api/recover`, preferences/token retained,
  and no forced reload of a suspended client.
- Start an isolated Go test harness using real API/manager/control/events/store/
  inventory/users/engine with a test-only device factory. Use a `Test...` helper
  process or test-only package; it is not a shipped service or production flag.
  Each scenario gets its own temp state and loopback origin. Never reuse a
  running household Setu instance. Playwright supports managing a
  [test web server](https://playwright.dev/docs/test-webserver).
- Critical journeys: admin adds/renames a device; restricted account controls
  only its grant; revoke while open; slow refresh plus command; favorite/manual
  scene across devices; guarded automation/manual webhook; backup restore with
  subsequent restart; offline/background recovery.
- Keep a second smoke test of the actual shipping binary with empty temp state:
  health, auth/session, static shell/assets, recovery, startup/shutdown. The
  harness alone cannot prove production registration and embedding.
- Run Chromium routinely; WebKit for modal/slider/lifecycle/PWA release checks.
  Store failure traces/screenshots and synthetic fixture logs.
- Done: a real browser-to-server-to-device-to-event path passes without mocking
  the application API, plus the production binary embeds and serves the build.

### B14 — CI, fuzzing, bounded resources, and release gate (P2)

- Extend B00's PR gate to all executable suites, race checks on supported native
  Go runners, and the built-app smoke suite. Publishing must depend on successful
  checks for the same commit; compilation alone does not satisfy the gate.
- Minimum supported Go plus a current complete toolchain; Linux primary and
  macOS for platform-sensitive tests. Cross-build each current Docker target:
  amd64, arm64, arm/v5, arm/v6, arm/v7, 386, mipsle, with `CGO_ENABLED=0`.
  Cross-compilation is not execution evidence; do not try `-race` on every target.
- Native Go fuzz seeds: MAC/ARP, WiZ/SSDP replies, Atomberg state/beacons,
  automation validation and stored JSON. Each fuzz target isolates parsers from
  network/timers/files unless given a dedicated temp fixture, bounds input, and
  asserts no panic/hang and valid output invariants. Add portable web malformed
  input/property tables without requiring a property-testing dependency.
- Repeated/shuffled targeted suites exercise concurrent command/poll/close,
  grant mutation/WS and rule replacement. Save reproduction seeds; a flaky
  retry is diagnostic evidence, not a passing release result.
- At caps (64 devices, 32 users, 64 rules), assert fixed automation workers,
  queue/history/maps/subscriber bounds and cleanup after churn/overflow. Add
  `-benchmem` measurements for snapshot, command validation, event delivery,
  rule validation and serialization where they justify resource decisions.
- Set latency/allocation/RSS budgets only after a measured baseline on a named
  runner/router profile. Keep deterministic count/bound assertions as PR gates;
  long soaks, extended fuzzing, multi-browser and hardware runs can be scheduled.
- Done: every merge has a test gate, the release uses that result, and no test
  tooling or simulator enters the final binary/image.

## 7. Order, dependencies, and acceptance

Recommended sequence:

1. **Foundation:** B00, then B01/B02. Establish real runners and command/access
   contracts while preserving current tests.
2. **Recent regression and data safety:** B03, B04, B05, B06. These have the
   highest value before expanding UI or device features.
3. **Functional breadth:** B07–B12. Start Samsung early within this stage because
   its wire coverage is thin; all use the baseline harness from B00.
4. **Full application and release:** B13, B14. Basic CI begins in B00; it must
   not wait for the complete plan to finish.

Each batch can be implemented in a separate future AI task. A large B03, B07,
B08 or B09 should be split by the named files/behavior families. Do not combine
a runner migration, driver refactor and unrelated UI changes into one patch.

### Definition of done for each batch

- Every promised regression has an exact test name and actual behavior assertion.
- Normal, invalid, transport/storage failure and relevant concurrency cases are
  covered; a denial also proves that no side effect happened.
- For a historical bug, demonstrate at least one focused test fails with the
  old behavior (an isolated temporary revert or controlled local mutation) and
  passes with the fix. Do not run modern tests indiscriminately on incompatible
  old revisions or rewrite history.
- Use selected mutations such as removing refresh precedence, grant checks,
  cooldown-on-accept or brightness locking to prove the corresponding test
  catches the defect. No mutation-testing dependency is required initially.
- Tests are independent, cleanup is complete, and applicable race/shuffle checks
  pass. Test changes do not merely mirror the implementation or expand getters
  to manufacture coverage.
- Run the repository checks: Go formatting check, vet, tests, build; web tests,
  check, build; added focused browser/contract suites as applicable. Document
  environment limitations rather than silently skipping required checks.
- Update this ledger with results and any discovered bugs. Do not weaken an
  assertion or silently fix unrelated production behavior to make a batch green.

### Coverage gates

Measure first. Track Go statement coverage and frontend lines/branches/functions
by module, including untested production files in the denominator. Coverage
excludes test fixtures and generated/build output, with explicit rationale for
platform-only paths. It does not exclude hard application code to inflate scores.

Use a ratchet against the recorded baseline, allowing a reviewed explanation
for legitimate new uncovered paths rather than a misleading global percentage.
Require complete enumerated decision cases for access control, command
validation, backup admission and capability safety. For new/touched pure logic,
aim initially for at least 90% statements and 90% frontend branches, then adjust
with measured evidence. Go's statement number is not branch coverage.

Completion of this plan means all P0/P1 contracts have executable evidence,
P2 gates and bounds run in CI/scheduled jobs, and remaining platform/hardware
limitations are named. It cannot promise that no future bug is possible or
that mocks prove undocumented physical-device behavior.

### Commands to establish during implementation

Keep the existing commands working. Proposed additional commands:

```sh
# Go baseline / CI; complete toolchain and loopback access required
go test -count=1 ./...
go test -race -count=1 ./...
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out

# Focused concurrency diagnostics, not a blanket repeat of all slow protocols
go test -race -shuffle=on -count=10 ./internal/manager ./internal/events ./internal/api

# Proposed web scripts, to be added by the relevant batches
cd web
bun run test:unit
bun run test:component
bun run test:e2e
bun run test:coverage
```

Do not add the proposed scripts as empty placeholders. Ensure coverage output,
browser traces and temporary state are ignored/generated artifacts. Hardware
tests must be explicitly opt-in and name the permitted lab devices; they are
never part of an ordinary `go test ./...` or PR run.

## 8. Reusable instruction for a future AI implementation task

> Implement batch BXX from `docs/testing-plan.md` only. Read AGENTS.md, the
> nearest package README, the batch's current code and existing tests, and the
> referenced historical changes. Recheck the plan against current HEAD; do not
> assume the September baseline is still current. Reuse existing tests/fakes
> where they already prove the behavior. Add executable regression tests with
> isolated fixtures and deterministic timing; no real LAN/device access. Keep
> production architecture and Go 1.23 compatibility. If a necessary narrow
> testability change is needed, explain its concrete use. If an intended
> regression test exposes a current bug, report the reproducer and propose the
> smallest fix separately rather than changing the expected behavior. Run the
> relevant checks, update the ledger with exact test names and results, preserve
> unrelated changes, and do not commit unless asked.

The implementation ledger records actual executable evidence by behavior family.
The design above remains the broader coverage roadmap: it is not a claim of
exhaustive path coverage, every physical-device response, or completed manual
platform checks.
