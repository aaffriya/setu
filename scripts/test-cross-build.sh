#!/bin/sh
set -eu
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/setu-cross-build.XXXXXX")
trap 'rm -rf "$build_dir"' EXIT HUP INT TERM
for target in amd64 arm64 arm:5 arm:6 arm:7 386 mipsle
do
  arch=${target%:*}
  variant=${target#*:}
  if [ "$arch" = arm ]; then
    CGO_ENABLED=0 GOOS=linux GOARCH=arm GOARM="$variant" go build -trimpath -o "$build_dir/setu-arm$variant" ./cmd/setu
  else
    CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -o "$build_dir/setu-$arch" ./cmd/setu
  fi
  printf 'compiled linux/%s\n' "$target"
done
