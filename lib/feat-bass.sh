# feat-bass.sh - Magic Bass for more apps. The stock whitelist
# /odm/etc/audio/hw_sound_effect_config.xml is extended on the device and bind-mounted back.
#   bass_mode=all   every launchable app (games / music / movie / video typed by its category)
#   bass_mode=list  only the apps in $DATA/bass-extra-apps.txt
# $DATA/bass-skip-apps.txt excludes apps in "all" mode. `mods bass refresh` picks up new apps.
BASS_T=/odm/etc/audio/hw_sound_effect_config.xml
BASS_D=$DATA/bass

bass_build() {
  mkdir -p "$BASS_D"
  cp "$BASS_T" "$BASS_D/orig.xml" || return 1     # caller makes sure ours is not mounted
  cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER 2>/dev/null |
    grep / | cut -d/ -f1 | tr -d ' ' | sort -u > "$BASS_D/launchable.txt"
  tool bassxml "$BASS_D/orig.xml" "$BASS_D/hw_sound_effect_config.xml" "${bass_mode:-all}" \
    "$DATA/bass-extra-apps.txt" "$DATA/bass-skip-apps.txt" "$BASS_D/launchable.txt"
}

bass_on() {
  [ -f "$BASS_T" ] || { ok bass "skipped - no $BASS_T"; return; }
  [ "$1" != force ] && mnt "$BASS_T" && { ok bass "already on"; return; }
  umount_all "$BASS_T"
  msg=$(bass_build) || { ok bass "FAILED ($msg)"; return; }
  chmod 644 "$BASS_D/hw_sound_effect_config.xml"
  bind "$BASS_D/hw_sound_effect_config.xml" "$BASS_T" u:object_r:vendor_configs_file:s0 || { ok bass "FAILED (mount)"; return; }
  setprop ctl.restart audioserver; sleep 3
  tool bassrefresh >/dev/null 2>&1
  ok bass "on - $msg"
}

bass_off() { umount_all "$BASS_T"; setprop ctl.restart audioserver; sleep 3; tool bassrefresh >/dev/null 2>&1; }
