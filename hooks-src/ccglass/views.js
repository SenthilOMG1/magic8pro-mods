// Locating the stock control-centre views and reading their geometry.
// No reflection: only Java.use wrappers, plain method calls and field .value reads.
import Java from "frida-java-bridge";

const PKG = 'com.android.systemui';
export const SCROLL_CLASS = 'com.android.systemui.controllercenter.HnControlCenterScrollView';

let ViewGroup, View;
function classes() {
  if (!ViewGroup) {
    ViewGroup = Java.use('android.view.ViewGroup');
    View = Java.use('android.view.View');
  }
}

// The column container that holds the scroll view, the CC header and the QS status bar.
export function containerOf(sv) {
  classes();
  return Java.cast(sv.getParent(), ViewGroup);
}

export function findById(container, name) {
  classes();
  const id = container.getResources().getIdentifier(name, 'id', PKG);
  if (id === 0) return null;
  const v = container.findViewById(id);
  return v === null ? null : Java.cast(v, View);
}

export function header(container) { return findById(container, 'plugin_frame_header'); }

// Views that must stay above the glass (status bar row and its prompt overlay).
export function statusViews(container) {
  return ['qs_header_status_bar', 'qs_status_bar_prompt']
    .map(n => findById(container, n)).filter(v => v !== null);
}

export function density(view) {
  return view.getResources().getDisplayMetrics().density.value;
}

export function isNight(view) {
  return (view.getResources().getConfiguration().uiMode.value & 0x30) === 0x20;
}

export function isPortrait(container) {
  return container.getHeight() >= container.getWidth();
}
