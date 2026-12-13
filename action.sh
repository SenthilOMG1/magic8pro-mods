#!/system/bin/sh
# "Action" button in the KernelSU / Magisk manager: show what is on
MODDIR=${0%/*}
/system/bin/sh "$MODDIR/bin/mods" status
echo
echo "Choose features on this module's page (WebUI) or: $MODDIR/bin/mods on|off <feature>"
