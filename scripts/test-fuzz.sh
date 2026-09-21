#!/bin/sh
set -eu
# Each parser runs without network or household state. Seeds also run during
# ordinary go test; extended fuzzing is explicitly bounded here and in CI.
for target in \
  internal/store:FuzzDecodeStoredJSON \
  internal/resolver:FuzzMACNormalization \
  internal/devices/wiz:FuzzPilotReply \
  internal/devices/atomberg:FuzzBeaconAndStatePackets \
  internal/automation:FuzzPortableAutomationValidation
do
  go test "./${target%:*}" -run='^$' -fuzz="^${target#*:}$" -fuzztime="${FUZZ_TIME:-5s}" -parallel=2 -timeout=2m
done
