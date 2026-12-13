#!/bin/sh
# build-zip.sh - make the installable module zip (KernelSU / Magisk) in ./out/
#   ./build-zip.sh                 downloads frida-inject 17.23.2 (arm64) and checks its sha256
#   FRIDA_INJECT=/path ./build-zip.sh   use a local frida-inject binary instead (same check)
# Needs: sh, curl, xz, zip, sha256sum. The Java helper (lib/m8ptool.dex) and the hook bundles
# (hooks/*.js) are committed; rebuild them with tool/build.sh and hooks-src/build.sh.
set -e
cd "$(dirname "$0")"
FRIDA_VER=17.23.2
FRIDA_SHA=800f75334f092f3de7a20382981f099735edc29920283bca71391417a67c0e57
VER=$(sed -n 's/^version=//p' module.prop)
mkdir -p out bin
if [ ! -f bin/frida-inject ]; then
  if [ -n "$FRIDA_INJECT" ]; then cp "$FRIDA_INJECT" bin/frida-inject
  else
    curl -fL -o out/fi.xz "https://github.com/frida/frida/releases/download/$FRIDA_VER/frida-inject-$FRIDA_VER-android-arm64.xz"
    xz -dc out/fi.xz > bin/frida-inject; rm out/fi.xz
  fi
fi
echo "$FRIDA_SHA  bin/frida-inject" | sha256sum -c - || { echo "frida-inject checksum mismatch"; rm -f bin/frida-inject; exit 1; }
chmod 700 bin/frida-inject
Z=out/m8p-mods-$VER.zip; rm -f "$Z"
zip -qr9 "$Z" module.prop customize.sh service.sh boot-completed.sh uninstall.sh action.sh \
  bin lib conf hooks webroot META-INF LICENSE THIRD_PARTY.md
echo "built $Z ($(wc -c < "$Z") bytes)"
