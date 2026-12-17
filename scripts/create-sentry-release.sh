#!/bin/sh
set -eu
npx --no-install sentry-cli releases new "$RELEASE_VERSION"
npx --no-install sentry-cli releases set-commits "$RELEASE_VERSION" --local
