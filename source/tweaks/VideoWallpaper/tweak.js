// VideoWallpaper - simple Home Screen-only looping video wallpaper for jinsb.
// The video is copied from jinsb's Documents folder to a SpringBoard-readable
// cache path by importVideo(), then AVQueuePlayer + AVPlayerLooper + AVPlayerLayer
// are created inside SpringBoard. No app/Lock Screen video, no UI, no extra hooks.

const TWEAK = "VideoWallpaper";
const LAYER_NAME = "DriftVideoWallpaper";
const REMOTE_DIR = "/var/mobile/Library/Caches/Drift/";
let layer = null, player = null, looper = null, item = null;
let hostView = null, hostLayer = null, boundPlayer = null, lastW = 0, lastH = 0;
let currentFile = null, loadedPath = null;
let enabled = true;

function avReady() {
  if (cls("AVQueuePlayer")) return true;
  const bundle = cls("NSBundle").bundleWithPath_("/System/Library/Frameworks/AVFoundation.framework");
  if (!bundle) return false;
  try { bundle.load(); } catch (e) { log("AVFoundation load failed: " + e); return false; }
  try {
    const audioBundle = cls("NSBundle").bundleWithPath_("/System/Library/Frameworks/AVFAudio.framework");
    if (audioBundle) audioBundle.load();
  } catch (e) {}
  return !!cls("AVQueuePlayer");
}

function homeView() {
  const wins = views("SBHomeScreenWindow");
  if (!wins || !wins.length) return null;
  const win = wins[0];
  const vc = win.rootViewController();
  if (vc) {
    const v = vc.view();
    if (v) return v;
  }
  return win;
}

function removeLayerOnly() {
  if (layer) { try { layer.removeFromSuperlayer(); } catch (e) {} }
  layer = null; hostLayer = null; hostView = null; lastW = 0; lastH = 0;
}

function stopVideo() {
  if (player) { try { player.pause(); } catch (e) {} }
  if (looper) { try { looper.disableLooping(); } catch (e) {} }
  removeLayerOnly();
  player = null; looper = null; item = null; boundPlayer = null;
}

function bindNotifications(player, win) {
  try {
    if (boundPlayer) return;
    const nc = cls("NSNotificationCenter").defaultCenter();
    nc.call("addObserver:selector:name:object:", player, "pause", "UIWindowDidResignKeyNotification", win);
    nc.call("addObserver:selector:name:object:", player, "pause", "UIWindowDidBecomeHiddenNotification", win);
    nc.call("addObserver:selector:name:object:", player, "play", "UIWindowDidBecomeKeyNotification", win);
    nc.call("addObserver:selector:name:object:", player, "play", "UIWindowDidBecomeVisibleNotification", win);
    nc.call("addObserver:selector:name:object:", player, "pause", "SBCoverSheetWillPresentNotification", null);
    nc.call("addObserver:selector:name:object:", player, "play", "SBCoverSheetDidDismissNotification", null);
    boundPlayer = player;
  } catch (e) { log("notification bind failed: " + e); }
}

function setup() {
  if (!enabled) { stopVideo(); currentFile = null; loadedPath = null; return; }
  const file = String(pref("file") || "").trim();
  if (!file) { stopVideo(); currentFile = null; loadedPath = null; return; }
  if (file === currentFile && layer && hostView) {
    try { if (hostView.window()) return; } catch (e) {}
  }
  stopVideo();
  currentFile = file; loadedPath = null;
  if (!avReady()) { log("AVFoundation is not available in SpringBoard"); return; }
  try { mixAudio(); } catch (e) {}
  const path = importVideo(file);
  if (!path) { log("could not import video: " + file + " (put it in On My iPhone > jinsb)"); return; }
  loadedPath = path;
  const view = homeView();
  if (!view) { log("Home Screen view was not found"); return; }
  try {
    const url = fileURL(path);
    if (!url) { log("could not create file URL: " + path); return; }
    item = cls("AVPlayerItem").playerItemWithURL_(url);
    player = cls("AVQueuePlayer").alloc().init();
    player.setMuted_(true);
    player.setPreventsDisplaySleepDuringVideoPlayback_(false);
    player.setAudiovisualBackgroundPlaybackPolicy_(2);
    try { player.setAutomaticallyWaitsToMinimizeStalling_(false); } catch (e) {}
    try { player.setAllowsExternalPlayback_(false); } catch (e) {}
    looper = cls("AVPlayerLooper").playerLooperWithPlayer_templateItem_(player, item);
    layer = cls("AVPlayerLayer").alloc().init();
    layer.setName_(LAYER_NAME);
    layer.setPlayer_(player);
    layer.setVideoGravity_("AVLayerVideoGravityResizeAspectFill");
    const bounds = view.bounds();
    layer.setFrame_(bounds); lastW = Number(bounds[2] || 0); lastH = Number(bounds[3] || 0);
    const l = view.layer();
    l.call("insertSublayer:atIndex:", layer, 0);
    hostView = view; hostLayer = l;
    const win = views("SBHomeScreenWindow")[0] || null;
    bindNotifications(player, win);
    if (!pref("paused")) player.play(); else player.pause();
    log("video wallpaper playing: " + path);
  } catch (e) {
    log("video setup failed: " + e);
    stopVideo();
  }
}

function keepAlive() {
  if (!enabled) return;
  if (layer && hostView) {
    // Compare the actual remote view pointers; JS proxy identity is not stable.
    let changed = false;
    try {
      const view = homeView();
      changed = !!view && !view.call("isEqual:", hostView);
      if (changed) {
        layer.removeFromSuperlayer();
        const l = view.layer();
        l.call("insertSublayer:atIndex:", layer, 0);
        hostLayer = l; hostView = view; lastW = 0; lastH = 0;
      }
    } catch (e) {}
    try {
      const b = hostView.bounds();
      const w = Number(b[2] || 0), h = Number(b[3] || 0);
      if (w > 0 && h > 0 && (Math.abs(w - lastW) > 0.5 || Math.abs(h - lastH) > 0.5)) {
        layer.setFrame_(b); lastW = w; lastH = h;
      }
    } catch (e) {}
    if (player && !pref("paused")) {
      try { if (player.timeControlStatus() === 0) player.play(); } catch (e) {}
    }
    return;
  }
  if (currentFile) setup();
}

setup();
onPrefs(() => { const fileChanged = String(pref("file") || "").trim() !== currentFile;
  if (pref("paused")) { if (player) player.pause(); }
  else if (fileChanged || !layer) setup();
  else if (player) player.play();
});
onSwitch(on => { enabled = !!on; if (enabled) setup(); else stopVideo(); });
every(2, keepAlive);
