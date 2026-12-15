#!/bin/sh
# patch-bridge.sh [node_modules dir] - fix frida-java-bridge 7.x for Honor/Android 16 ART.
# Wrapping an ARRAY class (e.g. the Class[] from iface.class.getInterfaces(), which every
# Java.registerClass({implements: [...]}) does) calls ensureClassInitialized() = JNI
# GetFieldID(arrayClass, "x", "Z"); this ART's FindInstanceField dereferences null for array
# classes -> SIGSEGV in the hooked app. Arrays never need initialising, so skip them. Idempotent.
set -e
NM=${1:-$(dirname "$0")/node_modules}
F=$NM/frida-java-bridge/lib/class-factory.js
[ -f "$F" ] || { echo "patch-bridge: $F not found"; exit 1; }
grep -q "m8p: skip array classes" "$F" && { echo "patch-bridge: already patched"; exit 0; }
grep -q "^      ensureClassInitialized(env, classHandle);$" "$F" || { echo "patch-bridge: pattern not found - check the bridge version"; exit 1; }
sed -i 's|^      ensureClassInitialized(env, classHandle);$|      if (!name.startsWith("[")) ensureClassInitialized(env, classHandle);   // m8p: skip array classes (ART null deref)|' "$F"
echo "patch-bridge: patched $F"
