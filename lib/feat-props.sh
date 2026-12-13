# feat-props.sh - hidden feature switches from props.conf (camera modes, eye tracking, call
# recording...). ro.* props need resetprop (KernelSU / Magisk). The stock value of every prop is
# saved once to $DATA/props.orig so `mods props revert` puts the phone back exactly.
PROPS_ORIG=$DATA/props.orig

resetprop_bin() {
  for r in /data/adb/ksu/bin/resetprop /data/adb/magisk/resetprop /data/adb/ap/bin/resetprop; do
    [ -x "$r" ] && { echo "$r"; return; }
  done
  command -v resetprop
}

props_conf() {  # user copy wins over the module default
  [ -f "$DATA/props.conf" ] && echo "$DATA/props.conf" || echo "$MODDIR/conf/props.conf"
}
props_list() { sed -n 's/^\([a-z][A-Za-z0-9_.]*\)=\([^ #]*\).*/\1 \2/p' "$(props_conf)"; }

props_on() {
  RP=$(resetprop_bin); [ -n "$RP" ] || { ok props "FAILED - no resetprop"; return; }
  n=0; bad=0; [ -f "$PROPS_ORIG" ] || : > "$PROPS_ORIG"
  props_list > "$RUN/props.list"
  while read -r p v; do
    grep -q "^$p " "$PROPS_ORIG" || { o=$(getprop "$p"); echo "$p ${o:-<unset>}" >> "$PROPS_ORIG"; }
    $RP -n "$p" "$v" && [ "$(getprop "$p")" = "$v" ] && n=$((n + 1)) || bad=$((bad + 1))
  done < "$RUN/props.list"
  ok props "$n set, $bad failed (restart the apps listed in props.conf to see them)"
}

props_revert() {
  [ -f "$PROPS_ORIG" ] || { echo "props: nothing saved, nothing to revert"; return; }
  RP=$(resetprop_bin)
  while read -r p o; do
    if [ "$o" = '<unset>' ]; then $RP --delete "$p"; else $RP -n "$p" "$o"; fi
  done < "$PROPS_ORIG"
  rm -f "$PROPS_ORIG"
  echo "props: stock values restored (restart the affected apps)"
}

props_status() {
  on=0; total=0; props_list > "$RUN/props.list"
  while read -r p v; do total=$((total + 1)); [ "$(getprop "$p")" = "$v" ] && on=$((on + 1)); done < "$RUN/props.list"
  echo "$on/$total hidden-feature props set"
}
