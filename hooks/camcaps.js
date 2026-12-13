// camcaps.js - hidden stock-camera modes: capability tags the Magic 8 Pro HAL implements but does
// not advertise. Concatenated in front of arrics.js (cameraserver hook), which adds each tag to the
// BACK camera static characteristics only when absent. Edit, then `mods apply` + `mods camreload`.
// [tag, type, values]   tag ids from `dumpsys media.camera` vendor tag table
const EXTRA_CAPS = [
  // REMOVED: portraitMovieModeSupported (0x807c00a5) - camera app has no scene id for PortraitMovieMode -> NPE crash on tap
  [0x807c010f, "i32", [1]],   // aiMovieModeSupported        -> AI Movie (needs msc.camera.aimovie_enable)
  [0x807c010e, "u8",  [1]],   // smartZoomSupported          -> Smart Zoom (needs msc.camera.smartzoom_enable)
  [0x807a00ed, "u8",  [1]],   // videoTrackModeSupported     -> Video Track mode (HAL: AutoTrack)
  [0x807c0136, "u8",  [3]],   // starTimeLapseSupported      -> Star time-lapse (1) + Earth-rotation time-lapse (2)
];
