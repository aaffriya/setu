#!/bin/sh
set -eu
# Standard Go coverage profile: location, statement count, execution count.
# Use raw counts rather than averaging package percentages or rounded output.
awk -v floor="${GO_COVERAGE_FLOOR:-78}" '
  NR == 1 { if ($0 !~ /^mode: (set|count|atomic)$/) exit 2; next }
  NF == 3 { total += $2; if ($3 > 0) covered += $2 }
  END {
    if (!total) { print "No coverage statements found"; exit 2 }
    percent = 100 * covered / total
    printf "Go statements: %.2f%% (%d/%d), floor %.2f%%\n", percent, covered, total, floor
    if (percent < floor) exit 1
  }
' "${1:-coverage.out}"
