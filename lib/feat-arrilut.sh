# feat-arrilut.sh - Gallery LogC3 LUTs as ARRI CINEMA looks, previewed live in the viewfinder.
# Source: the LUTs the Gallery video editor offers for LOG C3 clips (stored by com.hihonor.aimage.agent).
#   m8ptool glut   reads a copy of the agent's DB -> 33^3 LUTs + thumbnails + names
#   $GLUT_RUN      LUTs where cameraserver may read them (vendor_configs_file label)
#   $GLUT_LIST     i<TAB>english<TAB>chinese, read by looks_on (catalog), stage (hooks)
# With arrilut on, the ARRI looks list is LogC3 + the ARRI looks + these LUTs + an "Add LUT" tile
# (GLUTADD, opens the Gallery LUT import page); the old Magic 8 Pro movie looks are never listed. The watcher re-runs `mods glut` when
# the agent DB changes, and the camera (arrilut.js) refreshes its strip on debug.arrilut.gen.
# Needs: arri (cameraserver: ids + painter), lut (looks catalog). Recording stays clean LogC3.
GLUT_DB=/data/data/com.hihonor.aimage.agent/databases/materialDataBase.db
GLUT_RUN=$RUN/vc/glut
GLUT_LIST=$DATA/glut.list

glut_make() {  # tpl_copy_dir -> refresh LUTs, thumbs in tpl_copy_dir/GLUTi, $GLUT_LIST
  _t=$DATA/glut-db
  rm -rf "$_t"; mkdir -p "$_t" "$GLUT_RUN"
  : > "$GLUT_LIST"
  [ -f "$GLUT_DB" ] || return 0                                   # Gallery agent never used: no LUTs
  cp "$GLUT_DB" "$_t/"; cp "$GLUT_DB-wal" "$GLUT_DB-shm" "$_t/" 2>/dev/null   # never open the live DB
  rm -rf "$1"/GLUT*
  _src=$1/LOGC3/masterLut/thumbnail.jpg
  tool glut "$_t/materialDataBase.db" "$GLUT_RUN" "$_src" "$1" > "$GLUT_LIST.new" 2>"$DATA/glut.err" &&
    mv "$GLUT_LIST.new" "$GLUT_LIST" || rm -f "$GLUT_LIST.new"
  rm -rf "$_t"
  chmod 755 "$RUN/vc" "$GLUT_RUN"; chmod 644 "$GLUT_RUN"/*.lut 2>/dev/null
  chcon -R u:object_r:vendor_configs_file:s0 "$RUN/vc"
  glut_db_stamp > "$DATA/glut.stamp"
  return 0
}

glut_count() { [ -s "$GLUT_LIST" ] && on arrilut && wc -l < "$GLUT_LIST" | tr -d ' ' || echo 0; }
GLUT_SLOTS=32   # ids 21001..21032 (+ 21099 for the Add tile) are always advertised: imports need no reload

glut_items() {  # first_rank -> <item> lines for masterDescription.xml
  _r=$1
  while IFS="$(printf '\t')" read -r _i _en _zh; do
    echo "    <item><title>GLUT$_i</title><sdrValue>$((21000 + _i))</sdrValue><hdrValue>$((11000 + _i))</hdrValue><rank>$_r</rank></item>"
    _r=$((_r + 1))
  done < "$GLUT_LIST"
  echo "    <item><title>GLUTADD</title><sdrValue>21099</sdrValue><hdrValue>11099</hdrValue><rank>$_r</rank></item>"
}

glut_props() {  # names for arrilut.js: debug.arrilut.n, debug.arrilut.<i> = english<TAB>chinese
  _n=0
  if on arrilut && [ -s "$GLUT_LIST" ]; then
    while IFS="$(printf '\t')" read -r _i _en _zh; do
      setprop "debug.arrilut.$_i" "$_en$(printf '\t')$_zh" 2>/dev/null || setprop "debug.arrilut.$_i" "$_en"
      _n=$_i
    done < "$GLUT_LIST"
  fi
  setprop debug.arrilut.n $_n
  setprop debug.arrilut.only "$(on arrilut && echo 1 || echo 0)"   # painter: unknown/old look ids -> plain LogC3
  # content hash: changes only when the LUTs really change -> camera strip + painter reload then
  setprop debug.arrilut.gen "$(cat "$GLUT_LIST" "$GLUT_RUN"/*.lut 2>/dev/null | cksum | cut -d' ' -f1)"
}

GLUT_FILES=/data/media/0/Android/data/com.hihonor.aimage.agent/files/materials/ai_lut_matchs
glut_db_stamp() { ls -R "$GLUT_FILES" 2>/dev/null | cksum | cut -d' ' -f1; }   # LUT folder listing: the DB itself churns

glut_refresh() {  # after a Gallery import: LUTs, thumbs, catalog, names - no remount, no camera restart
  on arrilut && on lut || { echo "glut: needs arrilut + lut on"; return 1; }
  C=$LUTS/luttemplete
  [ -d "$C" ] || { echo "glut: no looks catalog yet (mods apply)"; return 1; }
  glut_make "$C"
  catalog_write "$C"
  chmod -R a+rX "$C"
  glut_props
  glut_db_stamp > "$DATA/glut.stamp"
  echo "glut: $(glut_count) Gallery LUTs"
}
