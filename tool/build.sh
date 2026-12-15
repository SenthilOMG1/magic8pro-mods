#!/bin/sh
# Build M8pTool.java -> ../lib/m8ptool.dex
set -e
here=$(cd "$(dirname "$0")" && pwd)
sdk="$HOME/android-sdk"
jar="$sdk/platforms/android-36/android.jar"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/cls" "$tmp/dex" "$here/../lib"
javac --release 11 -Xlint:-options -cp "$jar" -d "$tmp/cls" "$here/M8pTool.java" "$here/GlutScan.java"
java -cp "$sdk/build-tools/36.0.0/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 30 \
  --lib "$jar" --output "$tmp/dex" $(find "$tmp/cls" -name '*.class')
cp "$tmp/dex/classes.dex" "$here/../lib/m8ptool.dex"
echo "built $here/../lib/m8ptool.dex"
