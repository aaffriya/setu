# Regression implementation and commit review

Implemented against `5db400f`; final local validation: 21 September 2026,
Darwin/arm64. The original B00 runner changes remain included. The user expanded
the task to history-informed behavior coverage and approved minimal fixes for
bugs demonstrated by failing tests. No commit, push, or deployment was made.

The [design plan](testing-plan.md) maps all 41 reachable commits and the three
stash records. Their messages and changed-file history were reviewed, with
targeted diffs for behavior changes. No stash was applied, no branch was
checked out, and this does not claim every historical revision was executed.
The [B00 inventory](testing-inventory.md) remains the named baseline; existing
Go regressions were retained rather than rewritten.

## What now executes

There are **293 top-level Go Test functions in 49 files**, including one
explicitly gated browser helper, plus **five fuzz targets**. Table/subtest cases
are additional. B00 had 247 functions in 32 files. New tests use capability-sized
fakes, real loopback peers, temporary stores, controlled promises, and fake
application clocks. No default test controls household hardware.

The web gate executes **73 retained Node tests, 73 Vitest unit cases and 47
Chromium component cases**. Of the Node tests, 62 are structural source checks
and 11 execute worker/validation behavior. Two superseded source assertions
were removed only after equivalent behavior tests passed. WebKit repeats the
47 component cases. Three separate built-application journeys use real HTTP,
WebSocket, inventory, accounts, automations and persistence.

| Batch / history family | Added executable evidence | Important boundary |
| --- | --- | --- |
| B01 command vocabulary; `a4767b3`, `e53755b`, `c9e1808` | `internal/control/dispatch_test.go`, `internal/device/device_test.go` | All 22 actions, capability refusal, endpoints and invalid values, exact driver error propagation, validation performs zero I/O, live reachability opt-in |
| B02 API; `4239444`, `a208702`, `4de8676` | `internal/api/permission_matrix_test.go`, `command_budget_test.go` | Denial before body read or mutation; shared command/refresh buckets; existing restricted automation, grant, token and WebSocket tests retained |
| B03 state races; `a4d2463`, `5db400f`, `a208702` | `web/tests/unit/store-reconciliation.test.ts`, `socket-lifecycle.test.ts`, `internal/manager/event_order_test.go` | Deliberately reversed completions, authoritative state, account switches, late queued commands, session permissions, coalesced inventory refresh |
| B04 persistence; `8ee6ebe`, `e7063a9`, `02618b7` | `internal/{store,users,inventory}/failure_test.go` | File-size edges, invalid stored JSON, encode/rename failures, section concurrency, account/token/grant rollback, provisional driver cleanup, metadata-only rename |
| B05 automation; `f6a4f97`, `a4767b3`, `4de8676` | `internal/automation/boundaries_test.go` | Rule/action/condition limits, unsafe actions even when disabled, strict metric operators, offline suppression, completed-minute recovery edges; existing queue/cooldown/worker/guard tests retained |
| B06 backup; `2f4ba32`, `e7063a9`, `4de8676` | `web/tests/unit/backup-restore.test.ts`, built backup journey | Device-first restore, current revision, unsupported and nested-rule disabling, four failure stages, local rollback, legacy migration, size rejection before reading |
| B07 scene/state; `5db400f`, `9caff4a`, `874cd6d` | `web/tests/unit/store-scenes.test.ts`, component favorites and device groups | Brightness-lock replay, command ordering, independent fan lamp, six device shapes, failure isolation and removed targets |
| B08 interaction; `7fb189d`, `8ee6ebe`, `4de8676`, `c9e1808` | `web/tests/component/{controls,device-groups,automations,diagnostics}.test.ts` | Real compiled controls, bounded four-worker room commands, typed editor values, incomplete drafts, conflicts, cached diagnostics and isolated refresh; Users/Devices/Scenes/BackupRestore also exercised in built UI |
| B09 Samsung; `b1d4b1b`, `aad4591`, `3451354`, `c9e1808` | `internal/devices/samsung/protocol_test.go` | Real TLS HTTP/WS and XML, pairing/token reuse, denied/malformed/EOF greeting, hold/release/close, Unicode IME, standby power, UPnP failure and app fallback |
| B10 WiZ; `3448105`, `5db400f` | `internal/devices/wiz/protocol_test.go` | Real UDP command/poll, exact payloads, mutually exclusive modes, brightness floor, malformed/error/mismatched/timeout replies, cache invalidation and catalog metadata |
| B11 drivers/resolution; `e53755b`, `8d09b8c`, `c384082` | `internal/devices/{atomberg,wol}/*test.go`, `internal/{resolver,wol}/*test.go` | Existing isolated Atomberg protocol tests plus parser fuzzing, malformed ARP, MAC normalization, WoL packet destinations/repeat bound/partial failure without broadcast |
| B12 lifecycle/layout; `795806a`, `985f99d`, `62d8a16`, `49b9e17` | `web/tests/component/{slider,focus-trap,masonry}.test.ts`, `unit/browser-helpers.test.ts` | Pointer ownership/cancel/capture loss, trailing commit after unmount, keyboard focus, real grid measurements/observer cleanup, wake-lock races, theme/storage errors, haptics, installation prompts |
| B13 PWA/application; `35572be`, `8e67226`, `fcb05cc` | `web/tests/service-worker.test.mjs`, `tests/e2e/application.test.mjs`, `internal/api/browser_test.go` | Real embedded shipping assets/catalog/auth/recovery, add/rename/control, explicit grants and live revoke, webhook, offline reload, 320px modal layout, scene replay, downloaded backup/restore/restart |
| B14 gates/resources | `.github/workflows/test.yml`, `scripts/`, `internal/events/concurrency_test.go` | Minimum/current Go, race and shuffled lifecycle tests, bounded fuzzing, platform builds, bounded subscriber backlog/churn, measured coverage floors; image publication depends on the reusable test workflow |

The production browser harness is a `Test...` helper process compiled with
`go test -c`. Its only simulated part is the hardware device. It adds no
production switch, route, driver registration, service or dependency. The
shipping-binary smoke independently asserts the six actual driver registrations.

## Bugs reproduced before their minimal fixes

Each row below was observed failing before the fix, then passing with it.
These are changed contracts, not tests relaxed to accept accidental behavior.

| Reproducer | Observed failure and fix |
| --- | --- |
| `TestCommandValuesRequireJSONValuesRatherThanNullOrMissing`, `TestRGBRequiresThreeNumericChannels` | `null` silently became zero/false/empty values, and partial RGB changed a device. Reject null and require three non-null numeric channels; explicit zero/false and unknown object fields keep their existing behavior. |
| `old refresh and session responses cannot repopulate a signed-out account`, `queued commands from the previous account never run using the next token`, late add/rename/remove cases | Old work populated the next account or sent a queued command using its token. A monotonic account generation now guards completion and dispatch. Local preferences remain browser-local. |
| `newer session refresh wins after a permission change` | An older session restored stale permissions. Session responses now obey request order as well as account identity. Server authorization remains mandatory. |
| `a new account inventory event is not blocked by an old account request or its cleanup` | An old account's pending request blocked the next account's list refresh. Coalescing is now scoped to the account generation. |
| `TestQueuedPollEventCannotRewindCompletedCommand` | A buffered poll event overwrote the newer synchronous command cache. The manager tracks a per-device timestamp and rejects older queued events, clearing the map with device lifecycle. |
| `TestLoadEnforcesUserCountBound` | Editing the stored file bypassed the 32-user limit. Startup validates the same bound before loading accounts. |
| `TestUDPFailuresDoNotConfirmCommandAndInvalidateTransport` | Empty and wrong-method WiZ replies confirmed an operation. Require a result and the expected response method. |
| `TestRemoteRefusesAnUnacceptedPairingBeforeSendingCommands` | Samsung reported success or sent keys after unauthorized, malformed, unrelated or EOF pairing replies. Only a valid connect greeting establishes a remote socket. The invalid socket is closed without starting a drain reader. |
| `runtime caching refuses HTML, failures and redirects, but accepts a good asset` | Redirected assets were admitted into the service-worker cache. Reject them alongside HTML/error responses. |
| `masonry measures real card heights, repacks on resize/order changes and releases removed children` | Removed cards remained observed. Track current children, unobserve removals and disconnect/clear on teardown. |

The narrow testability changes are an unexported WiZ peer port for ephemeral
loopback tests, and extracted WoL packet dispatch/address calculation functions
so tests can record sends without broadcasting. No extra application interface
or dependency was introduced. Samsung reachability and config preflight README
statements were corrected to match behavior.

Two additional controlled mutations removed (1) refresh precedence and (2)
scene brightness locking. Each made its focused unit suite fail with an
assertion error. Original file bytes were restored in `finally`, and the full
suite was then run again. The earlier B00 debounce mutation is recorded in the
baseline report. This demonstrates sensitivity to those historical defects;
it is not an exhaustive mutation score.

## Validation and coverage

Toolchains: official SHA-256-verified Go 1.23.0 and 1.27.1, Node 24.14.0,
Bun 1.4.2; the B00 pinned dependencies and lockfile are unchanged. CI uses the
existing pinned Bun 1.4.0. Local temporary Go installations set GOROOT explicitly
because the host Go 1.26.2 installation lacks coverage tooling. Chromium
153.0.8010.12 and WebKit 26.6 are development-only Playwright downloads.

| Check | Final local result |
| --- | --- |
| Go 1.23.0: vet, uncached `test -count=1 -timeout=5m ./...`, build | Passed |
| Go 1.27.1: formatting, vet, uncached tests/coverage, build | Passed |
| Go 1.27.1: `test -race -count=1 -timeout=5m ./...` | Passed |
| Events/manager: race + shuffle, ten repetitions | Passed; no retry used to turn a failing test into a passing result |
| Five parser fuzz targets, five seconds each, two workers | Passed; ordinary tests also execute all committed seed cases |
| Linux amd64, arm64, arm/v5, arm/v6, arm/v7, 386, mipsle | All compiled with `CGO_ENABLED=0`; not runtime execution evidence |
| Web: legacy, unit and Chromium component suites plus coverage | 193 cases passed |
| WebKit components | 47 cases passed |
| Built application | Three journeys passed, including actual shipping binary |
| Svelte check and production Vite build | Passed, zero Svelte errors/warnings |
| Shell syntax, coverage-floor positive/negative probe, JS syntax, diff whitespace | Passed |

During runner validation, simultaneous browser processes sharing Vite's cache
left one WebKit tester iframe unable to initialize. Browser transform caches
are now separate; the final WebKit run executed all 47 cases successfully.
Earlier expectation/locator mistakes were corrected in tests without weakening
their behavioral assertions. The reported totals are from the completed final
runs, not from retries hiding an unresolved application failure.

Go package-local coverage: **79.24% (4188/5285 statements)**, compared with
B00's **66.9% (3511/5245)**. Representative packages: control **99.5%**, device
and events **100%**, resolver **96.9%**, manager **88.7%**, users **85.4%**, WiZ
**85.0%**, Samsung **69.8%**. Ordinary Go coverage deliberately retains cmd/setu
and web/embed in its denominator, even though the separate built-binary tests
do not contribute instrumented hits. This is not branch coverage.

Frontend V8 coverage: **55.87% lines (1565/2801), 55.90% statements (2314/4139),
43.79% branches (1041/2377), 53.34% functions (558/1046)**. All 38 production
JS/TS/Svelte modules, including unimported files and the service worker, remain
in the report. B00 lines were 3.78%. Svelte instrumentation changes the number
of generated executable branches/functions as more components are imported;
the counts are measured, not inferred from test totals. Node VM worker tests
and built-app journeys do not credit V8 coverage, so some exercised UI/worker
files correctly remain at zero in that report.

CI floors: Go **78%** raw statements; frontend **52%** statements/lines,
**50%** functions and **40%** branches. Small margin covers platform/compiler
variation; lowering these floors requires a reviewed explanation. No hard
application module is excluded to meet them. Artifacts retain Go function
coverage and web coverage/failure screenshots/traces. GitHub's native Linux and
macOS jobs are configured; they have not been run remotely in this task.

## Running and reviewing the change

From the root: `make test`, `make test-race`, `make test-fuzz`,
`make test-cross-build`, and `make test-e2e`. Web prerequisites and separate
Chromium/WebKit commands are in [web/README.md](../web/README.md). Fuzz duration
is controlled by `FUZZ_TIME`; default five seconds per parser. Go tests that
bind isolated loopback sockets need socket permission. Sandbox bind errors and
the interrupted usage-limit run were not classified as product failures.

Suggested final commit title:

```text
test: add history-informed regression coverage and fix reproduced failures
```

Suggested body:

```text
Exercise command validation, authorization, persistence failures, automation
bounds, device protocols, UI reconciliation, browser lifecycle and built-app
backup/restore with isolated behavioral fixtures.

Fix regressions demonstrated by the new tests: null/partial command values,
stale account and event responses, over-cap stored accounts, invalid protocol
acknowledgments, redirected asset caching and removed layout observers.

Gate builds with Go compatibility/race/fuzz checks, Chromium/WebKit tests,
built-binary journeys and measured coverage floors. Record evidence and
limitations in docs/testing-regressions.md.
```

The broader design remains a roadmap, not a claim of complete path coverage.
Physical TVs/fans/bulbs, actual LAN wake delivery, real iOS installation/OS
gestures, prolonged router RSS/latency benchmarks, exhaustive protocol fuzzing
and every possible service-worker upgrade remain release/lab checks. No
hardware or performance budget is invented from laptop tests. Merge protection
also depends on repository branch settings; this task configures the workflow
and publication dependency, without changing hosted branch protection.

## Named Go additions

Top-level names below include the gated browser helper; parameterized subcases
are defined next to their fixtures.

- [internal/api/browser_test.go](../internal/api/browser_test.go): `TestBrowserHarness`.
- [internal/api/command_budget_test.go](../internal/api/command_budget_test.go): `TestCommandAndSingleRefreshShareTheSameBucket`.
- [internal/api/permission_matrix_test.go](../internal/api/permission_matrix_test.go): `TestRoutePermissionsRejectBeforeReadingOrMutating`, `TestAutomationRoutePermissionsDoNotMutateRulesOrSecrets`.
- [internal/automation/boundaries_test.go](../internal/automation/boundaries_test.go): `TestValidationLimitsAcceptBoundaryAndRejectAdjacentValues`, `TestValidationCollectionLimitsAndUnsafeActions`, `TestEveryNumericMetricUsesStrictComparisonAndSuppressesOfflineReadings`, `TestRecoveryUsesCompletedMinutesAtThresholdEdges`, `FuzzPortableAutomationValidation`.
- [internal/control/dispatch_test.go](../internal/control/dispatch_test.go): `TestCommandDispatchMatrix`, `TestUnknownAndEngineOnlyActionsNeverDispatch`, `TestCommandValuesRequireJSONValuesRatherThanNullOrMissing`, `TestRGBRequiresThreeNumericChannels`.
- [internal/device/device_test.go](../internal/device/device_test.go): `TestReachabilityRequiresPollingAndExplicitOptIn`, `TestSeparateReachabilityOverridesWakeAvailabilityOnlyWhenTrusted`.
- [internal/devices/atomberg/fuzz_test.go](../internal/devices/atomberg/fuzz_test.go): `FuzzBeaconAndStatePackets`.
- [internal/devices/samsung/protocol_test.go](../internal/devices/samsung/protocol_test.go): `TestUPnPVolumeAndMuteUseSOAPAndPublishAcknowledgedState`, `TestUPnPFailureDoesNotInventSuccessfulState`, `TestOffInNetworkStandbyNeverSendsPowerToggle`, `TestRemoteTLSFramesPairReuseHoldReleaseAndUnicodeText`, `TestRemoteRefusesAnUnacceptedPairingBeforeSendingCommands`, `TestRemoteInvalidInputAndUnpairedBackgroundPollDoNoIO`, `TestAppLaunchFallbackAndLearnedIDPrecedence`, `TestIMEEventsDecodeTextAndClearOnEnd`.
- [internal/devices/wiz/protocol_test.go](../internal/devices/wiz/protocol_test.go): `TestCommandsUseUDPAndApplyExclusiveLightModes`, `TestUDPFailuresDoNotConfirmCommandAndInvalidateTransport`, `TestPollUsesGetPilotWithoutPublishingADuplicateEvent`, `TestPollTimeoutReturnsMeaningfulOfflineState`, `TestNextCommandResolvesAgainAfterMalformedReply`, `TestSceneCatalogMetadataAndUnsupportedWhiteSceneDoNoIO`, `FuzzPilotReply`.
- [internal/devices/wol/wol_test.go](../internal/devices/wol/wol_test.go): `TestFactoryBuildsOnlyWakeCapabilityWithNoFabricatedPowerState`, `TestWakeRejectsInvalidMACBeforeAnyBroadcast`.
- [internal/events/concurrency_test.go](../internal/events/concurrency_test.go): `TestSubscriberChurnAndConcurrentPublishLeaveNoSubscriptions`, `TestSlowSubscriberCannotBlockAnActiveSubscriber`.
- [internal/inventory/failure_test.go](../internal/inventory/failure_test.go): `TestFailedInventoryWritePreservesInstancesAndGrants`.
- [internal/manager/event_order_test.go](../internal/manager/event_order_test.go): `TestQueuedPollEventCannotRewindCompletedCommand`, `TestLabelUpdatePreservesLiveInstanceAndCachedState`.
- [internal/resolver/boundaries_test.go](../internal/resolver/boundaries_test.go): `TestARPRejectsMalformedRowsKeepsFirstAddressAndPropagatesReadFailure`, `FuzzMACNormalization`.
- [internal/store/failure_test.go](../internal/store/failure_test.go): `TestRejectedStateNeverRunsMutationOrRewritesTheFile`, `TestSaveEncodingAndSizeFailuresPreservePreviousBytes`, `TestRenameFailureRemovesTemporaryState`, `TestConcurrentSectionUpdatesDoNotLoseEachOther`, `TestStateByteLimitIncludesEncodedNewline`, `FuzzDecodeStoredJSON`.
- [internal/users/failure_test.go](../internal/users/failure_test.go): `TestPersistenceFailureKeepsAccountsTokensAndGrants`, `TestReturnedUsersCannotMutateStoredGrants`, `TestLoadEnforcesUserCountBound`.
- [internal/wol/send_test.go](../internal/wol/send_test.go): `TestDirectedBroadcastsDeduplicateAndIgnoreUnusableInterfaces`, `TestMagicPacketSendPolicyIsBoundedAndAllowsPartialSuccess`.
