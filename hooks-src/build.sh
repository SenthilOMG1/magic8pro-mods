#!/bin/sh
# hooks-src/build.sh - rebuild the Frida hook bundles in ../hooks from these sources.
# Needs node + npm. frida-compile bundles frida-java-bridge into each script.
#   cd hooks-src && npm install && ./build.sh
# frontcam.js, camcaps.js and arrics.js in ../hooks are plain (no bridge) and used as-is.
set -e
cd "$(dirname "$0")"
FC="node node_modules/frida-compile/dist/cli.js"
./patch-bridge.sh   # Android 16 ART crash fix for Java.registerClass (see the script)
$FC ccglass/main.js -o ../hooks/ccglass.js
$FC apps/main.js    -o ../hooks/yoyo-spoof.js
$FC apps/chips.js   -o ../hooks/yoyo-chips.js
$FC apps/glog.js    -o ../hooks/glog.js
$FC apps/hbcn.js    -o ../hooks/hbcn.js
$FC apps/arrilut.js -o ../hooks/arrilut.js
$FC apps/bprisk.js  -o ../hooks/bprisk.js
ls -l ../hooks
