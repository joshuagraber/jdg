#!/bin/sh
set -eu

cd "$(dirname "$0")/../public/fonts/yantramanav"
# Keep the ranges in sync with the Latin faces in app/styles/tailwind.css.
for weight in regular medium bold; do
	uv run --no-project --with 'fonttools[woff]==4.69.1' pyftsubset "$weight.woff2" \
		--flavor=woff2 --unicodes=U+0000-03FF,U+2010-25CB --layout-features='*' \
		--output-file="$weight-latin.woff2"
done
