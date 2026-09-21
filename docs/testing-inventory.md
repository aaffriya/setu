# B00 test inventory

Historical baseline; see [testing-regressions.md](testing-regressions.md) for
the subsequent tests, fixes, and measured results.

Snapshot: `5db400f` plus B00, 12–13 September 2026. This is a named coverage
index, not a claim that the descriptions prove all branches or historical bugs.
Go rows name top-level `Test...` functions; their table/subtest cases remain
inside that row. Helpers, fixtures, and temporary discovery/mutation probes are
not tests in this index. No existing suite was replaced.

247 Go top-level functions in 32 files; 76 web tests in 12 files (12 behavioral, 64 structural).

**Existing behavioral** means production logic or a real boundary executes.
**Structural only** means source/markup is inspected. **Planned behavior**
remains in the linked plan batches, even when a source assertion passes.

## [cmd/setu/main_test.go](../cmd/setu/main_test.go)

Actual production factory: supported six types and exclusion of the Example template. Follow-up: B01.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestProductionDeviceCatalogExcludesExampleDriver` | Registration unit; existing behavioral |
| `TestProductionDeviceCatalogGroupsManualPicker` | Registration unit; existing behavioral |

## [internal/api/access_test.go](../internal/api/access_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestDeviceListIsLimitedToGrantedDevices` | API integration; existing behavioral |
| `TestReadAccountControlsItsOwnDevices` | API integration; existing behavioral |
| `TestReadAccountCannotChangeTheInstallation` | API integration; existing behavioral |
| `TestAddingADeviceGrantsItToTheAccountThatAddedIt` | API integration; existing behavioral |
| `TestDeletingADeviceClearsItsGrants` | API integration; existing behavioral |
| `TestRestoreClearsGrantsForRemovedDevices` | API integration; existing behavioral |
| `TestSessionDescribesTheAccount` | API integration; existing behavioral |
| `TestAdminTokenWorksWithoutAUserRegistry` | API integration; existing behavioral |
| `TestUserManagementRoundTrip` | API integration; existing behavioral |
| `TestCommandsAreRateLimitedPerDevice` | API integration; existing behavioral |
| `TestRateLimitKeysDistinguishAccounts` | API integration; existing behavioral |
| `TestHealthzIsPublicAndDisclosesNothing` | API integration; existing behavioral |

## [internal/api/audit_test.go](../internal/api/audit_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestRestrictedAutomationSaveDoesNotReturnOtherRules` | API integration; existing behavioral |
| `TestRestrictedWebhookRotationDoesNotReturnOtherRules` | API integration; existing behavioral |
| `TestManualAutomationRunsAreRateLimited` | API integration; existing behavioral |
| `TestUnusableStoredDeviceCanStillBeRepairedAndRemoved` | API integration; existing behavioral |
| `TestOnlyTheAdministratorMayDeleteADevice` | API integration; existing behavioral |
| `TestRestrictedSaveReceivesOnlyItsOwnWebhookTokens` | API integration; existing behavioral |
| `TestUnusableStoredDevicesAreListedWithTheirReason` | API integration; existing behavioral |
| `TestRepairingAStoredDeviceBringsItOnlineAndClearsIt` | API integration; existing behavioral |
| `TestUnusableDevicesSayWhetherAnEditCouldFixThem` | API integration; existing behavioral |

## [internal/api/automation_access_test.go](../internal/api/automation_access_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestAutomationsAreScopedToGrantedDevices` | API integration; existing behavioral |
| `TestRestrictedAccountCannotWriteRulesForOtherDevices` | API integration; existing behavioral |
| `TestRestrictedAccountCannotUseOtherDevicesInActionConditions` | API integration; existing behavioral |
| `TestRestrictedAccountCannotUseOtherDevicesInOnlineTriggers` | API integration; existing behavioral |
| `TestRestrictedSaveKeepsRulesItCannotSee` | API integration; existing behavioral |
| `TestRestrictedAccountCannotRunRulesItCannotSee` | API integration; existing behavioral |
| `TestRestrictedAccountCannotCallARuleItCannotSee` | API integration; existing behavioral |
| `TestOwnershipOfNestedCallsCascades` | API integration; existing behavioral |
| `TestRestrictedAccountCannotPauseTheInstallation` | API integration; existing behavioral |
| `TestReadAccountCannotWriteAutomations` | API integration; existing behavioral |

## [internal/api/automations_test.go](../internal/api/automations_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestWebhookUsesOnlyPerRuleHeaderToken` | API integration; existing behavioral |
| `TestWebhookBodyIsBounded` | API integration; existing behavioral |
| `TestWebhookRejectsTokenBeforeReadingBody` | API integration; existing behavioral |
| `TestAutomationViewRedactsWebhookHashButExportKeepsIt` | API integration; existing behavioral |

## [internal/api/devices_test.go](../internal/api/devices_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestAddDeviceGoesLiveAndIsStored` | API integration; existing behavioral |
| `TestAddDeviceRejectsDuplicatesAndBadInput` | API integration; existing behavioral |
| `TestUpdateDeviceKeepsItsPlaceAndState` | API integration; existing behavioral |
| `TestDeleteDevice` | API integration; existing behavioral |
| `TestExportAndReplaceDevices` | API integration; existing behavioral |
| `TestReplaceDevicesAcceptsAVersionOneBackup` | API integration; existing behavioral |
| `TestDeviceTypesListsRegisteredBrands` | API integration; existing behavioral |

## [internal/api/discovery_test.go](../internal/api/discovery_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestScanMarksDevicesAlreadyAdded` | API integration; existing behavioral |
| `TestScannedDeviceCanBeAdded` | API integration; existing behavioral |
| `TestScanRefusesConcurrentRuns` | API integration; existing behavioral |
| `TestScanWithoutScannersIsNotImplemented` | API integration; existing behavioral |

## [internal/api/handlers_test.go](../internal/api/handlers_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestListDevicesHardwareRefresh` | API integration; existing behavioral |
| `TestHardwareRefreshKeepsStateFromACommandDuringThePoll` | API integration; existing behavioral |
| `TestCommandErrorIncludesReconciledDevice` | API integration; existing behavioral |
| `TestPerDeviceRefreshAndDiagnostics` | API integration; existing behavioral |
| `TestPerDeviceRefreshFailureIsRecorded` | API integration; existing behavioral |
| `TestPerDeviceRefreshRejectsUnpollableDevice` | API integration; existing behavioral |

## [internal/api/ratelimit_test.go](../internal/api/ratelimit_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestLimiterRefillsOverTime` | API integration; existing behavioral |
| `TestLimiterKeepsItsMapBounded` | API integration; existing behavioral |

## [internal/api/routing_test.go](../internal/api/routing_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestQueryTokenIsAcceptedOnlyByTheWebSocket` | API integration; existing behavioral |
| `TestWebSocketStillAcceptsQueryToken` | API integration; existing behavioral |
| `TestUnknownAPIPathReturnsJSONNotFound` | API integration; existing behavioral |
| `TestNonAPIPathStillServesTheApp` | API integration; existing behavioral |
| `TestBearerSchemeIsCaseInsensitive` | API integration; existing behavioral |

## [internal/api/static_test.go](../internal/api/static_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestStaticHandlerCacheControl` | API integration; existing behavioral |
| `TestAppRecoveryPreservesLocalPreferences` | HTTP response behavior; preference preservation is structural only |

## [internal/api/ws_test.go](../internal/api/ws_test.go)

Real handlers, manager/control/events and optional state services; recording device fakes, temporary stores, and isolated HTTP/WS fixtures. Status, filtering, state and persistence are asserted. Follow-up: B02/B03/B04/B05/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestWebSocketSignalsEveryInventoryMutation` | API integration; existing behavioral |
| `TestWebSocketReResolvesGrantsBeforeLaterState` | API integration; existing behavioral |
| `TestWebSocketStopsSendingStateAfterAGrantIsRevoked` | API integration; existing behavioral |

## [internal/automation/engine_test.go](../internal/automation/engine_test.go)

Bounded real engine and manager, in-memory device and presence fakes, explicit evaluation times, temporary stored state; admission, execution order, guards and outcomes. Follow-up: B06/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestStateReadsUseManagerAuthority` | Engine integration / validation unit; existing behavioral |
| `TestWebhookSecretIsHashedAndDeliveryIsIdempotent` | Engine integration / validation unit; existing behavioral |
| `TestOrdinaryEditPreservesWebhookSecret` | Engine integration / validation unit; existing behavioral |
| `TestScheduleRunsOncePerMatchingMinute` | Engine integration / validation unit; existing behavioral |
| `TestTimedScheduleRunsOnlyTheDueOffsetAndIgnoresCooldown` | Engine integration / validation unit; existing behavioral |
| `TestTimedScheduleAnchorsWeekdayBeforeMidnightCrossingAndDoesNotCatchUp` | Engine integration / validation unit; existing behavioral |
| `TestRunNowTimedScheduleRunsOnlyOffsetZero` | Engine integration / validation unit; existing behavioral |
| `TestTimedScheduleChecksTopLevelConditionsForEveryStep` | Engine integration / validation unit; existing behavioral |
| `TestTimedSchedulePreservesDeclaredOrderWithinOneOffset` | Engine integration / validation unit; existing behavioral |
| `TestTimedScheduleDoesNotBacklogAnOverlappingStep` | Engine integration / validation unit; existing behavioral |
| `TestFullQueueDoesNotConsumeCooldown` | Engine integration / validation unit; existing behavioral |
| `TestActionConditionSeesStateFromPreviousAction` | Engine integration / validation unit; existing behavioral |
| `TestUnmetActionConditionIsSuccessfulSkip` | Engine integration / validation unit; existing behavioral |
| `TestCommandFailureStillFailsRun` | Engine integration / validation unit; existing behavioral |
| `TestStaleRevisionIsRejected` | Engine integration / validation unit; existing behavioral |
| `TestStaleInternalTriggerCannotRunReplacementRule` | Engine integration / validation unit; existing behavioral |
| `TestWebhookRateLimitIsBoundedPerRule` | Engine integration / validation unit; existing behavioral |
| `TestDeviceRuleUsesStartupBaselineAndRunsOnEdge` | Engine integration / validation unit; existing behavioral |
| `TestOverflowRecoveryDrainsStaleEventsBeforeSnapshot` | Engine integration / validation unit; existing behavioral |
| `TestPowerRelationCycleIsRejected` | Engine integration / validation unit; existing behavioral |
| `TestNestedAutomationRunsInlineInActionOrder` | Engine integration / validation unit; existing behavioral |
| `TestNestedAutomationWithUnmetConditionsIsSkipped` | Engine integration / validation unit; existing behavioral |
| `TestActionConditionAndOffsetValidationIsBounded` | Engine integration / validation unit; existing behavioral |
| `TestNestedAutomationCycleIsRejected` | Engine integration / validation unit; existing behavioral |
| `TestEnabledAutomationCannotCallDisabledTarget` | Engine integration / validation unit; existing behavioral |
| `TestNestedPowerRelationCycleIsRejected` | Engine integration / validation unit; existing behavioral |
| `TestNestedTimedScheduleOnlyContributesImmediateEffects` | Engine integration / validation unit; existing behavioral |
| `TestNestedAutomationExecutionHasBoundedActionBudget` | Engine integration / validation unit; existing behavioral |
| `TestNestedAutomationExecutionHasBoundedDelayBudget` | Engine integration / validation unit; existing behavioral |
| `TestDisabledMissingDeviceRuleIsPortable` | Engine integration / validation unit; existing behavioral |
| `TestNewDisablesRuleAfterDeviceCapabilityChanges` | Engine integration / validation unit; existing behavioral |
| `TestNewCascadeDisablesCallerOfInvalidTarget` | Engine integration / validation unit; existing behavioral |
| `TestStoreRejectsOversizedState` | Engine integration / validation unit; existing behavioral |
| `TestStoreRefusesToWriteOversizedState` | Engine integration / validation unit; existing behavioral |
| `TestStoredStateContainsNoPlaintextWebhookToken` | Engine integration / validation unit; existing behavioral |

## [internal/automation/triggers_test.go](../internal/automation/triggers_test.go)

Bounded real engine and manager, in-memory device and presence fakes, explicit evaluation times, temporary stored state; admission, execution order, guards and outcomes. Follow-up: B06/B07.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestBrightnessTriggerFiresOnTheCrossingOnly` | Engine integration / validation unit; existing behavioral |
| `TestNumericTriggersIgnoreAnUnreachableDevice` | Engine integration / validation unit; existing behavioral |
| `TestMetricTriggerNeedsTheCapability` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerComparesCompletedOfflineMinutes` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerFiresOnceAndRearmsAfterAnotherOutage` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerDoesNotTreatAnOnlineStartupBaselineAsRecovery` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerOfflineStartupMeasuresOnlyPostStartTime` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerUsesNormalRuleGuards` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerUsesNormalCooldown` | Engine integration / validation unit; existing behavioral |
| `TestOnlineTriggerValidation` | Engine integration / validation unit; existing behavioral |
| `TestOfflineTriggerRejectsPollableWithoutReachability` | Engine integration / validation unit; existing behavioral |
| `TestOfflineAndOnlineTriggersUseLiveReachabilityNotAlwaysOnline` | Engine integration / validation unit; existing behavioral |
| `TestInventoryRemovalStopsOfflineClock` | Engine integration / validation unit; existing behavioral |
| `TestReaddedDeviceStartsAsBaselineNotRecovery` | Engine integration / validation unit; existing behavioral |
| `TestStateResyncDoesNotManufactureRecovery` | Engine integration / validation unit; existing behavioral |
| `TestOfflineTriggerFiresOncePerEpisode` | Engine integration / validation unit; existing behavioral |
| `TestEditingRulesDoesNotRearmAnOngoingOutage` | Engine integration / validation unit; existing behavioral |
| `TestPresenceTriggerFiresOnArrival` | Engine integration / validation unit; existing behavioral |
| `TestReaddedPresenceRuleStartsFromABaseline` | Engine integration / validation unit; existing behavioral |
| `TestPresenceRuleIsRefusedWithoutASource` | Engine integration / validation unit; existing behavioral |
| `TestMetricFeedbackLoopIsRejected` | Engine integration / validation unit; existing behavioral |
| `TestSelfLimitingMetricRuleIsAllowed` | Engine integration / validation unit; existing behavioral |
| `TestUnrelatedMetricsAreNotALoop` | Engine integration / validation unit; existing behavioral |

## [internal/config/config_test.go](../internal/config/config_test.go)

Fresh factory and environment; preflight uses temporary files, certificates and host interface lookup. Follow-up: B01.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestLoadDefaultsWithEmptyEnvironment` | Configuration unit / filesystem integration; existing behavioral |
| `TestLoadFromEnvironment` | Configuration unit / filesystem integration; existing behavioral |
| `TestLoadRejectsBadValues` | Configuration unit / filesystem integration; existing behavioral |
| `TestTLSNeedsBothFilesAndMovesTheDefaultPort` | Configuration unit / filesystem integration; existing behavioral |
| `TestDeviceSpecValidation` | Configuration unit / filesystem integration; existing behavioral |
| `TestDeviceSpecNormalized` | Configuration unit / filesystem integration; existing behavioral |
| `TestFactory` | Configuration unit / filesystem integration; existing behavioral |
| `TestFactoryTypesSortForPicker` | Configuration unit / filesystem integration; existing behavioral |
| `TestFactoryRejectsMissingCatalogLabels` | Configuration unit / filesystem integration; existing behavioral |
| `TestNameLimitCountsCharactersNotBytes` | Configuration unit / filesystem integration; existing behavioral |

## [internal/config/preflight_test.go](../internal/config/preflight_test.go)

Fresh factory and environment; preflight uses temporary files, certificates and host interface lookup. Follow-up: B01.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestPreflightPassesASoundInstallation` | Configuration unit / filesystem integration; existing behavioral |
| `TestPreflightCatchesAnUnwritableStateDirectory` | Filesystem integration; existing behavioral, skipped under root |
| `TestPreflightLeavesNoFilesBehind` | Configuration unit / filesystem integration; existing behavioral |
| `TestPreflightCatchesAnAddressThisHostDoesNotHave` | Configuration unit / filesystem integration; existing behavioral |
| `TestPreflightCatchesAnUnusableCertificate` | Configuration unit / filesystem integration; existing behavioral |
| `TestPreflightWarnsAboutTheDefaultToken` | Configuration unit / filesystem integration; existing behavioral |
| `TestPreflightReportsFatalProblemsFirst` | Configuration unit / filesystem integration; existing behavioral |

## [internal/control/control_test.go](../internal/control/control_test.go)

Capability-specific recording devices; validation and exact accepted/rejected dispatch. Follow-up: B01.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestValidateDoesNotExecuteAndExecuteSharesValidation` | Dispatch unit; existing behavioral |
| `TestValidateRejectsValuesOutsideDeviceCatalogs` | Dispatch unit; existing behavioral |

## [internal/devices/atomberg/atomberg_test.go](../internal/devices/atomberg/atomberg_test.go)

Ephemeral loopback UDP listener/fan peers and synthetic beacons/state bitfields; no household fan. Follow-up: B11.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestFansAdvertiseLiveReachability` | Protocol integration / parser unit; existing behavioral |
| `TestListenerResolvesFromBeacon` | Protocol integration / parser unit; existing behavioral |
| `TestListenerLookupUnknownMAC` | Protocol integration / parser unit; existing behavioral |
| `TestLookupWaitsForTheFirstBeacon` | Protocol integration / parser unit; existing behavioral |
| `TestScanReportsBeaconedFans` | Protocol integration / parser unit; existing behavioral |
| `TestListenerPushesStateToTheFan` | Protocol integration / parser unit; existing behavioral |
| `TestUnwatchDoesNotRemoveALaterRegistration` | Protocol integration / parser unit; existing behavioral |
| `TestListenerIgnoresForeignTraffic` | Protocol integration / parser unit; existing behavioral |
| `TestListenerCapsTheSightingTable` | Protocol integration / parser unit; existing behavioral |
| `TestResolveIPReplacesStaleCacheWithFreshBeacon` | Protocol integration / parser unit; existing behavioral |
| `TestFanRejectsOutOfRangeValuesBeforeTheTransport` | Protocol integration / parser unit; existing behavioral |
| `TestFanCommandsGoOnTheWire` | Protocol integration / parser unit; existing behavioral |
| `TestFanLightSendsBrightnessAndMode` | Protocol integration / parser unit; existing behavioral |
| `TestPollReportsNoResponseWhenTheFanIsSilent` | Protocol integration / parser unit; existing behavioral |
| `TestPollAdoptsBroadcastWithoutAMessageID` | Protocol integration / parser unit; existing behavioral |
| `TestDriverFor` | Protocol integration / parser unit; existing behavioral |
| `TestTimerOptionsMatchTheIndexMap` | Protocol integration / parser unit; existing behavioral |
| `TestRegisterExposesBothDrivers` | Protocol integration / parser unit; existing behavioral |

## [internal/devices/atomberg/state_test.go](../internal/devices/atomberg/state_test.go)

Ephemeral loopback UDP listener/fan peers and synthetic beacons/state bitfields; no household fan. Follow-up: B11.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestDecodeStateString` | Protocol integration / parser unit; existing behavioral |
| `TestDecodeStateStringRejectsGarbage` | Protocol integration / parser unit; existing behavioral |
| `TestFanStateToDeviceState` | Protocol integration / parser unit; existing behavioral |
| `TestParseBeacon` | Protocol integration / parser unit; existing behavioral |
| `TestParseState` | Protocol integration / parser unit; existing behavioral |
| `TestStripProxy` | Protocol integration / parser unit; existing behavioral |

## [internal/devices/example/example_test.go](../internal/devices/example/example_test.go)

Synthetic resolver and in-memory template transport; this driver is not registered in production. Follow-up: B11.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestBulbAdvertisesLiveReachability` | Template driver unit; existing behavioral |
| `TestBulbWorksWithoutAnARPTable` | Template driver unit; existing behavioral |
| `TestBulbRejectsOutOfRangeBrightness` | Template driver unit; existing behavioral |
| `TestResolutionPrefersTheInjectedResolver` | Template driver unit; existing behavioral |
| `TestDiscovererRejectsInvalidMAC` | Template driver unit; existing behavioral |

## [internal/devices/samsung/discovery_test.go](../internal/devices/samsung/discovery_test.go)

Loopback HTTP/WS fixtures and controlled resolver/discovery; the one explicit hardware test is listed separately. Follow-up: B09.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestResolveIPCachesAndReresolvesAfterInvalidation` | Protocol integration / reachability unit; existing behavioral |
| `TestTVReportsReachabilityViaReachableNotOnline` | Protocol integration / reachability unit; existing behavioral |
| `TestPollReportsMissingLiveResponseWithoutDisablingWake` | Protocol integration / reachability unit; existing behavioral |
| `TestDiscovererVerifiesCandidateMAC` | Protocol integration / reachability unit; existing behavioral |
| `TestScanReportsTVIdentity` | Protocol integration / reachability unit; existing behavioral |
| `TestLiveMACOnlyDiscoveryAfterCacheClear` | Optional hardware; skipped without SETU_LIVE_SAMSUNG_MAC (not loopback coverage) |

## [internal/devices/samsung/samsung_test.go](../internal/devices/samsung/samsung_test.go)

Loopback HTTP/WS fixtures and controlled resolver/discovery; the one explicit hardware test is listed separately. Follow-up: B09.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestCloseReleasesHeldKeyAndPreventsReconnect` | Protocol integration / reachability unit; existing behavioral |

## [internal/devices/wiz/discovery_test.go](../internal/devices/wiz/discovery_test.go)

Ephemeral loopback UDP discovery and controlled resolvers, pilot replies, scene and capability tables. Follow-up: B10.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestScanListsEveryDistinctBulb` | Protocol integration / state unit; existing behavioral |
| `TestScanStopsWhenContextEnds` | Protocol integration / state unit; existing behavioral |
| `TestLookupPicksTheMatchingBulb` | Protocol integration / state unit; existing behavioral |
| `TestModelForModuleName` | Protocol integration / state unit; existing behavioral |
| `TestSysConfigReplyShape` | Protocol integration / state unit; existing behavioral |

## [internal/devices/wiz/wiz_test.go](../internal/devices/wiz/wiz_test.go)

Ephemeral loopback UDP discovery and controlled resolvers, pilot replies, scene and capability tables. Follow-up: B10.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestBulbsAdvertiseLiveReachability` | Protocol integration / state unit; existing behavioral |
| `TestPollOfUnreachableBulbReportsOffline` | Protocol integration / state unit; existing behavioral |
| `TestTunableWhiteModelCapabilities` | Protocol integration / state unit; existing behavioral |
| `TestColorBulbTemperatureRange` | Protocol integration / state unit; existing behavioral |
| `TestBrightnessStateLeavesTheActiveScene` | Protocol integration / state unit; existing behavioral |
| `TestPilotResultReportsOneActiveLightMode` | Protocol integration / state unit; existing behavioral |
| `TestTunableWhiteScenes` | Protocol integration / state unit; existing behavioral |
| `TestRegisterIncludesTunableWhite` | Protocol integration / state unit; existing behavioral |

## [internal/events/events_test.go](../internal/events/events_test.go)

Real bus/subscribers and bounded overflow recovery; event/snapshot ordering. Follow-up: B05.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestBusPublishSubscribe` | Concurrency unit; existing behavioral |
| `TestUnsubscribeIsSafe` | Concurrency unit; existing behavioral |
| `TestRecoverableSubscriberGetsCoalescedResync` | Concurrency unit; existing behavioral |
| `TestResyncMakesSnapshotAndPublicationOrdered` | Concurrency unit; existing behavioral |

## [internal/inventory/inventory_test.go](../internal/inventory/inventory_test.go)

Real factory, manager and temporary store; recording drivers and construction/close counts. Follow-up: B04.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestAddedDeviceSurvivesRestart` | State integration; existing behavioral |
| `TestAddRejectsDuplicateIdentity` | State integration; existing behavioral |
| `TestDerivedIDsDoNotCollide` | State integration; existing behavioral |
| `TestUnbuildableDeviceIsSkippedNotFatal` | State integration; existing behavioral |
| `TestUpdateAndRemove` | State integration; existing behavioral |
| `TestReplaceIsAllOrNothing` | State integration; existing behavioral |
| `TestConfiguredMatchesBrandAndMAC` | State integration; existing behavioral |
| `TestSameMACIsAllowedForAnotherBrand` | State integration; existing behavioral |
| `TestFailedReplaceReleasesEveryDeviceItBuilt` | State integration; existing behavioral |

## [internal/manager/manager_test.go](../internal/manager/manager_test.go)

Recording/blocking drivers, bus and poller; barriers, operation lifetime, cache, diagnostics and explicit adaptive-interval cases. Follow-up: B05.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestViewOfIncludesColorTempRange` | Manager integration / timing unit; existing behavioral |
| `TestViewOfIncludesPollableMetadata` | Manager integration / timing unit; existing behavioral |
| `TestCommandWaitsForInFlightPoll` | Manager integration / timing unit; existing behavioral |
| `TestRemovedOperationHandleCannotReachClosedDevice` | Manager integration / timing unit; existing behavioral |
| `TestCapturedOperationUsesReplacementDevice` | Manager integration / timing unit; existing behavioral |
| `TestCloseWaitsForInFlightCommandAndRejectsNewOperations` | Manager integration / timing unit; existing behavioral |
| `TestCommandReconcilesAmbiguousTransportFailure` | Manager integration / timing unit; existing behavioral |
| `TestCommandDoesNotPollAfterInputError` | Manager integration / timing unit; existing behavioral |
| `TestDiagnosticsKeepLatestPollAndCommandOutcome` | Manager integration / timing unit; existing behavioral |
| `TestDiagnosticsBoundRetainedText` | Manager integration / timing unit; existing behavioral |
| `TestManagerResyncsAfterEventOverflow` | Manager integration / timing unit; existing behavioral |
| `TestPollAdoptsFallbackStateOnlyWhenSentinelIsWrapped` | Manager integration / timing unit; existing behavioral |
| `TestClosedManagerHandsOutNoDevices` | Manager integration / timing unit; existing behavioral |

## [internal/manager/poller_test.go](../internal/manager/poller_test.go)

Recording/blocking drivers, bus and poller; barriers, operation lifetime, cache, diagnostics and explicit adaptive-interval cases. Follow-up: B05.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestPollOnceConcurrent` | Manager integration / timing unit; existing behavioral |
| `TestPollerRace` | Manager integration / timing unit; existing behavioral |
| `TestAdaptiveInterval` | Manager integration / timing unit; existing behavioral |
| `TestManualRefreshWhenScheduledPollingDisabled` | Manager integration / timing unit; existing behavioral |
| `TestReadyClosesAfterInitialBaseline` | Manager integration / timing unit; existing behavioral |
| `TestRefreshReusesInFlightInitialPoll` | Manager integration / timing unit; existing behavioral |
| `TestActivityDoesNotPostponeActivePolls` | Manager integration / timing unit; existing behavioral |

## [internal/resolver/arp_test.go](../internal/resolver/arp_test.go)

Temporary synthetic ARP table and normalized addresses; no real neighbour table is the oracle. Follow-up: B11.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestARPResolverLookup` | Parser / resolver unit; existing behavioral |
| `TestARPResolverNeighbours` | Parser / resolver unit; existing behavioral |

## [internal/store/store_test.go](../internal/store/store_test.go)

Temporary JSON state and fresh reload; independent sections, version upgrades, rejection and rollback. Follow-up: B04.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestLoadMissingFileIsEmpty` | Filesystem integration; existing behavioral |
| `TestSectionsAreIndependent` | Filesystem integration; existing behavioral |
| `TestLoadAdoptsLegacyAutomationFile` | Filesystem integration; existing behavioral |
| `TestLoadRejectsBrokenFile` | Filesystem integration; existing behavioral |
| `TestLoadRejectsUnsupportedStateVersion` | Filesystem integration; existing behavioral |
| `TestLoadUpgradesVersionOneDevices` | Filesystem integration; existing behavioral |
| `TestUpdateKeepsPreviousStateWhenMutateFails` | Filesystem integration; existing behavioral |

## [internal/users/users_test.go](../internal/users/users_test.go)

Temporary store and real registry; grants, generated/hashed/rotated tokens, caps and atomic state updates. Follow-up: B02/B04.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestTokenIsReturnedOnceAndStoredHashed` | State integration / authorization unit; existing behavioral |
| `TestRotateInvalidatesThePreviousToken` | State integration / authorization unit; existing behavioral |
| `TestDeleteEndsAccessImmediately` | State integration / authorization unit; existing behavioral |
| `TestAccessIsExplicitPerDevice` | State integration / authorization unit; existing behavioral |
| `TestForgetDeviceClearsGrants` | State integration / authorization unit; existing behavioral |
| `TestRetainDevicesAndStateUpdateCommitTogether` | State integration / authorization unit; existing behavioral |
| `TestGrantIsIdempotent` | State integration / authorization unit; existing behavioral |
| `TestUsersSurviveAReload` | State integration / authorization unit; existing behavioral |
| `TestInvalidInputIsRefused` | State integration / authorization unit; existing behavioral |
| `TestIdsAreDerivedAndUnique` | State integration / authorization unit; existing behavioral |
| `TestRegistryIsBounded` | State integration / authorization unit; existing behavioral |

## [internal/wol/wol_test.go](../internal/wol/wol_test.go)

Magic packet bytes and invalid MAC admission only; no broadcast sends. Follow-up: B11.

| Exact test name / behavior | Level and status |
| --- | --- |
| `TestMagicPacketFormat` | Packet unit; existing behavioral |
| `TestMagicPacketRejectsInvalidMAC` | Packet unit; existing behavioral |

## [web/tests/account-switch.test.mjs](../web/tests/account-switch.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `saving a token forgets the previous account state before refreshing` | Structural only |
| `forgetting account state clears the cached list, its mirror, and the session` | Structural only |

## [web/tests/accounts-triggers.test.mjs](../web/tests/accounts-triggers.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `permissions come from the server and default to showing everything` | Structural only |
| `the session is reloaded when the token or the tab changes` | Structural only |
| `Settings hides what the account cannot do` | Structural only |
| `automations stay viewable and runnable without the modify permission` | Structural only |
| `the installation-wide pause belongs to the administrator` | Structural only |
| `the empty screen matches what the account may actually do` | Structural only |
| `a new account shows its token exactly once` | Structural only |
| `device access is explicit and says so` | Structural only |
| `the editor offers metric, offline, online and presence triggers` | Structural only |
| `presence is disabled where the host cannot answer it` | Structural only |
| `restore disables rules the target installation cannot run` | Structural only |
| `a draft is only savable once its trigger is complete` | Structural only |
| `the editor exposes bounded action guards and non-blocking timed steps` | Structural only |

## [web/tests/backup-automation.test.mjs](../web/tests/backup-automation.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `backup is one sectioned file and excludes credentials and device cache` | Structural only |
| `restore has one action for every section present in the file` | Structural only |
| `automation API keeps webhook trigger separate from admin rule endpoints` | Structural only |
| `automation backup keeps nested targets independent from device matching` | Structural only |
| `backup validation rejects malformed favourites and scenes before restore` | Validation unit; existing behavioral (transpiled production module) |

## [web/tests/component/slider.test.ts](../web/tests/component/slider.test.ts)

Compiled Slider plus sliderCommit in a small rune fixture; real DOM/keyboard, fake time, explicit unmount and timer drain. Follow-up: B00; broader B08 remains planned.

| Exact test name / behavior | Level and status |
| --- | --- |
| `slider shows keyboard changes immediately and commits only the last settled value` | Chromium component; existing behavioral |
| `slider still commits the scheduled value after its control unmounts` | Chromium component; existing behavioral |

## [web/tests/device-picker.test.mjs](../web/tests/device-picker.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `manual catalog is filtered as Type then Brand then Model` | Structural only |
| `changing an earlier choice clears every dependent choice` | Structural only |
| `manual add resolves the hidden driver only from the selected catalog entry` | Structural only |
| `catalog labels use readable title case at their source` | Structural only |

## [web/tests/header-settings-actions.test.mjs](../web/tests/header-settings-actions.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `header keeps refresh and search while device tools live in Settings` | Structural only |
| `moved tools use full-width Settings rows` | Structural only |
| `device tools follow setup-to-operation order and People is separated last` | Structural only |
| `Settings makes token save and immediate theme behavior explicit` | Structural only |
| `search offers one close action, not two` | Structural only |
| `child dialogs own Escape and keep Settings open` | Structural only |
| `room controls stay browser-local and bound command fan-out` | Structural only |
| `room controls combine targets from multiple selected rooms` | Structural only |
| `diagnostics use latest RAM status and a single-device refresh route` | Structural only |
| `automation delay keeps its seconds suffix clear of the number input` | Structural only |
| `Settings starts on its dialog and exposes an immediate close action` | Structural only |
| `shared dialog focus preserves intentional field autofocus` | Structural only |
| `arrange mode has a visible Done action outside Settings` | Structural only |
| `Scenes require an eligible non-WoL device before opening` | Structural only |
| `inventory WebSocket events reconcile lists and grants without refresh storms` | Structural only |
| `small control labels and weekday order are explicit` | Structural only |
| `pre-token status is neutral and settings tool tint is consistent` | Structural only |
| `refresh keeps the same symbol and rotates it while active` | Structural only |
| `device cards use fixed portrait widths through the smallest viewport` | Structural only |
| `Settings locks background scroll and modal scrollers contain gestures` | Structural only |
| `automation mobile layout and form focus stay inside their bounds` | Structural only |
| `automation editor preserves typed catalog values and supports nested rules` | Structural only |
| `late command responses cannot replace a newer command state` | Structural only |
| `favourite replay respects per-scene brightness behavior and stops after a failed mode command` | Structural only |
| `manual scene replay serializes commands for each device` | Structural only |
| `manual scenes retain a dimmable fan lamp while its motor is off` | Structural only |
| `a fan light dimming does not optimistically start the fan` | Structural only |
| `optimistic scene and direct colour modes stay mutually exclusive` | Structural only |

## [web/tests/offline-recovery.test.mjs](../web/tests/offline-recovery.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `no-device offline screen opens the server recovery page` | Structural only |

## [web/tests/refresh-reconciliation.test.mjs](../web/tests/refresh-reconciliation.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `a device list request records what it already knew before awaiting` | Structural only |
| `a device whose state advanced during the request keeps it` | Structural only |
| `a hardware refresh answers from the read model, not the poll result` | Structural only |

## [web/tests/service-worker.test.mjs](../web/tests/service-worker.test.mjs)

Actual worker JavaScript executes in a VM with isolated cache/network/client fakes. Follow-up: B13.

| Exact test name / behavior | Level and status |
| --- | --- |
| `precache uses only the canonical document URL` | Worker unit; existing behavioral |
| `canonical cached root serves refresh without the network` | Worker unit; existing behavioral |
| `redirected cached root is rejected and refreshed from the network` | Worker unit; existing behavioral |
| `navigation falls back to the network when the cache cannot be opened or read` | Worker unit; existing behavioral |
| `static assets fall back to the network when the cache read rejects` | Worker unit; existing behavioral |
| `cache cleanup errors do not prevent worker activation` | Worker unit; existing behavioral |

## [web/tests/unit/api.test.ts](../web/tests/unit/api.test.ts)

Production API module loaded per case; fresh fetch/storage fakes, real Response and AbortSignal, fake timers. Follow-up: B00; broader B03 remains planned.

| Exact test name / behavior | Level and status |
| --- | --- |
| `sendCommand authenticates and encodes the device path and command body` | TS module unit; existing behavioral |
| `sendCommand preserves the server error and reconciled device state` | TS module unit; existing behavioral |
| `listDevices aborts a stalled request at eight seconds and drains its timer` | TS module unit; existing behavioral |

## [web/tests/unusable-devices.test.mjs](../web/tests/unusable-devices.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `the device screen loads the entries the server could not start` | Structural only |
| `each unusable entry shows its reason and can be repaired or removed` | Structural only |
| `the label fields appear only when editing them would actually fix the entry` | Structural only |
| `a repaired device is refetched into the ordinary device list` | Structural only |
| `repairing an entry disarms a Remove confirmation it left behind` | Structural only |

## [web/tests/zoom-lock.test.mjs](../web/tests/zoom-lock.test.mjs)

Reads production source text; does not mount components or execute store races. Follow-up: B03/B06/B08/B12.

| Exact test name / behavior | Level and status |
| --- | --- |
| `the viewport is fixed at scale 1` | Structural only |
| `touch gestures may only scroll` | Structural only |
| `a desktop trackpad pinch is refused too` | Structural only |
| `iOS Safari pinch gestures are refused before mount` | Structural only |

## Known empty boundaries

`internal/device`, `internal/devices/wol`, and `web/embed.go` have no direct
test files. Reachability helpers and the WoL driver still need B01/B11;
embedding and the shipping binary need B13. Samsung wire coverage remains
partial. The opt-in live TV test was not enabled. No fuzz or benchmark functions
exist in this snapshot; browser application journeys remain planned.
