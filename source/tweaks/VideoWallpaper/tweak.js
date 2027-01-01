// Drift - Home Screen and Lock Screen video wallpapers for jinsb.
// One AVQueuePlayer + AVPlayerLooper + AVPlayerLayer per slot, inserted once.
// Settings: on/off, video file, volume and pause-when-not-viewing for each slot.

const TWEAK = "Drift";
let enabled = true;

function avReady() {
  if (cls("AVQueuePlayer")) return true;
  const bundle = cls("NSBundle").bundleWithPath_("/System/Library/Frameworks/AVFoundation.framework");
  if (!bundle) return false;
  try { bundle.load(); } catch (e) { log("AVFoundation load failed: " + e); return false; }
  return !!cls("AVQueuePlayer");
}

function viewFor(win) {
  if (!win) return null;
  try {
    const vc = win.rootViewController();
    if (vc) { const v = vc.view(); if (v) return v; }
  } catch (e) {}
  return win;
}

function homeWindow() {
  const wins = views("SBHomeScreenWindow");
  return wins && wins.length ? wins[0] : null;
}

function lockWindow() {
  let wins = views("SBCoverSheetWindow");
  if (!wins || !wins.length) wins = views("CSCoverSheetWindow");
  return wins && wins.length ? wins[0] : null;
}

function winShown(win) {
  if (!win) return false;
  try { if (win.call("isHidden")) return false; } catch (e) {}
  try { if (Number(win.call("alpha")) <= 0.01) return false; } catch (e) {}
  return true;
}

function newSlot(name) {
  return { name: name, player: null, looper: null, item: null, layer: null,
           hostView: null, window: null, file: null, volume: 0,
           disableWhenNotViewing: true, playing: false, lastSize: "" };
}
const homeSlot = newSlot("home");
const lockSlot = newSlot("lock");

function clearSlot(s) {
  if (s.player) {
    try { s.player.pause(); } catch (e) {}
    try { s.player.setRate_(0); } catch (e) {}
  }
  if (s.looper) { try { s.looper.disableLooping(); } catch (e) {} }
  if (s.layer) { try { s.layer.removeFromSuperlayer(); } catch (e) {} }
  s.player = null; s.looper = null; s.item = null; s.layer = null;
  s.hostView = null; s.window = null; s.file = null;
  s.playing = false; s.lastSize = "";
}

function clearAll() { clearSlot(homeSlot); clearSlot(lockSlot); }

function setSlotVolume(s, volume) {
  const vol = Math.max(0, Math.min(100, Number(volume) || 0)) / 100;
  s.volume = vol;
  if (!s.player) return;
  try { s.player.setVolume_(vol); s.player.setMuted_(vol <= 0); } catch (e) {}
}

function buildSlot(s, view, win, file, volume, disableWhenNotViewing) {
  clearSlot(s);
  if (!enabled || !view || !win || !file) return;
  if (!avReady()) { log("AVFoundation is not available in SpringBoard"); return; }
  const path = importVideo(file, s.name);
  if (!path) { log(s.name + ": could not import video " + file + " (put it in On My iPhone > jinsb)"); return; }
  const url = fileURL(path);
  if (!url) { log(s.name + ": could not create file URL " + path); return; }
  try {
    const item = cls("AVPlayerItem").playerItemWithURL_(url);
    const player = cls("AVQueuePlayer").alloc().init();
    player.setPreventsDisplaySleepDuringVideoPlayback_(false);
    player.setAudiovisualBackgroundPlaybackPolicy_(2);
    try { player.setAutomaticallyWaitsToMinimizeStalling_(false); } catch (e) {}
    try { player.setAllowsExternalPlayback_(false); } catch (e) {}
    const looper = cls("AVPlayerLooper").playerLooperWithPlayer_templateItem_(player, item);
    const layer = cls("AVPlayerLayer").alloc().init();
    layer.setName_("Drift" + (s.name === "lock" ? "Lock" : "Home") + "VideoLayer");
    layer.setPlayer_(player);
    layer.setVideoGravity_("AVLayerVideoGravityResizeAspectFill");
    const bounds = view.bounds();
    layer.setFrame_(bounds);
    const l = view.layer();
    l.call("insertSublayer:atIndex:", layer, 0);
    s.player = player; s.looper = looper; s.item = item; s.layer = layer;
    s.hostView = view; s.window = win; s.file = file;
    s.disableWhenNotViewing = !!disableWhenNotViewing;
    s.lastSize = Math.round(Number(bounds[2]) || 0) + "x" + Math.round(Number(bounds[3]) || 0);
    setSlotVolume(s, volume);
    log(s.name + " video ready: " + path + " volume=" + Math.round(s.volume * 100));
  } catch (e) {
    log(s.name + " video setup failed: " + e);
    clearSlot(s);
  }
}

function syncPlayback() {
  if (!enabled) { clearAll(); return; }
  const lockW = lockWindow();
  const lockVisible = winShown(lockW);
  const homeW = homeWindow();
  const homeVisible = winShown(homeW) && !lockVisible;
  const lockOn = !!pref("lockOn");
  const lockFile = String(pref("lockFile") || "").trim();
  const lockVol = Number(pref("lockVolume") || 0);
  const lockDisable = !!pref("lockDisableView");
  const homeOn = !!pref("homeOn");
  const homeFile = String(pref("homeFile") || "").trim();
  const homeVol = Number(pref("homeVolume") || 0);
  const homeDisable = !!pref("homeDisableView");

  // Build home slot once.
  if (homeOn && homeFile && homeW) {
    if (!homeSlot.player || homeSlot.file !== homeFile) buildSlot(homeSlot, viewFor(homeW), homeW, homeFile, homeVol, homeDisable);
    else { homeSlot.window = homeW; homeSlot.disableWhenNotViewing = homeDisable; setSlotVolume(homeSlot, homeVol); }
  } else if (!homeOn || !homeFile) clearSlot(homeSlot);

  // Build lock slot when its window is available.
  if (lockOn && lockFile && lockW) {
    if (!lockSlot.player || lockSlot.file !== lockFile) buildSlot(lockSlot, viewFor(lockW), lockW, lockFile, lockVol, lockDisable);
    else { lockSlot.window = lockW; lockSlot.disableWhenNotViewing = lockDisable; setSlotVolume(lockSlot, lockVol); }
  } else if (!lockOn || !lockFile) clearSlot(lockSlot);

  // Pause/play without touching the layer; only call when the state changes.
  const homeWant = homeVisible || !homeSlot.disableWhenNotViewing;
  const lockWant = lockVisible || !lockSlot.disableWhenNotViewing;
  if (homeSlot.player && homeWant !== homeSlot.playing) {
    if (homeWant) homeSlot.player.play(); else homeSlot.player.pause();
    homeSlot.playing = homeWant;
  }
  if (lockSlot.player && lockWant !== lockSlot.playing) {
    if (lockWant) lockSlot.player.play(); else lockSlot.player.pause();
    lockSlot.playing = lockWant;
  }
}

clearAll();
syncPlayback();
every(0.5, syncPlayback);
onPrefs(() => syncPlayback());
onSwitch(on => { enabled = !!on; if (enabled) syncPlayback(); else clearAll(); });
