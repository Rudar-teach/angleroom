/**
 * AngleRoom client.
 * offsetMs is added to a clip's own time to get shared room time, so
 * switching A -> B seeks B to: timeA + offsetA/1000 - offsetB/1000.
 * Only the host broadcasts play/pause/seek; everyone keeps their own angle (unless Follow Host Cam is on).
 */
const socket = io();
let roomId = null, angles = [], activeAngleId = null, hostId = null, hostAngleId = null;
let users = [], applyingRemote = false, listenersWired = false;
let manualTargetId = null, manualMarks = { ref: null, tgt: null };
let offsetBaseMs = 0, tuning = false, autoAligning = false;
let renderedSignature = '', switchTimer = null;
let viewMode = 'single', followHostCam = false, spatialTap = true, masterAudioAngleId = '';
let canUndo = false, canRedo = false;
let wfState = { ref: null, tgt: null };
let lastAnalyses = new Map();

const $ = (id) => document.getElementById(id);
const el = {};
[
  'roomBadge', 'hostBadge', 'userNameInput', 'btnCreateRoom', 'btnJoinRoom', 'roomIdInput', 'btnCopyLink',
  'btnClapSlate', 'btnMotionToggle', 'setupPanel', 'roomPanel', 'uploadList', 'angleName', 'angleVideo',
  'btnAddAngle', 'setupActions', 'btnDoneUpload', 'btnBackToUpload', 'status', 'syncHealthBadge',
  'btnAutoAlign', 'btnFlashAlign', 'btnManualAlign', 'btnUndoAlign', 'btnRedoAlign', 'alignChip',
  'anchorBar', 'anchorPills', 'btnModeSingle', 'btnModeSplit', 'btnModeGrid', 'splitSelectWrap',
  'splitAngleSelect', 'masterAudioSelect', 'btnFollowHostCam', 'btnSpatialClick', 'playerWrap',
  'videoViewport', 'switchHud', 'switchHudName', 'mainVideo', 'spatialLeftHotspot', 'spatialRightHotspot',
  'splitPane', 'splitVideo', 'splitPaneLabel', 'gridStage', 'masterAudioEl', 'btnPlayPause', 'seekBar',
  'timeDisplay', 'playbackRateSelect', 'angleThumbnails', 'angleCards', 'btnOrderClockwise',
  'spatialPanel', 'stageFloorplan', 'frustumLayer', 'stagePins', 'radarDeltaLabel',
  'offsetAngleSelect', 'offsetSlider', 'offsetValue', 'btnResetOffset', 'presenceList', 'chatMessages',
  'chatInput', 'btnSendChat', 'manualAlignDialog', 'waveformZoom', 'refAngleName', 'tgtAngleName',
  'refVideo', 'tgtVideo', 'refWaveform', 'tgtWaveform', 'btnRefPlay', 'btnTgtPlay', 'btnRefMark',
  'btnTgtMark', 'refMarked', 'tgtMarked', 'btnCancelAlign', 'btnApplyAlign',
  'clapSlateDialog', 'clapSlateInner', 'slateCountdown', 'btnTriggerSlate', 'btnCloseSlate',
].forEach((id) => { el[id] = $(id); });

const angleById = (id) => angles.find((a) => a.id === id);
const isHost = () => hostId && hostId === socket.id;
const offsetSec = (a) => ((a && a.offsetMs) || 0) / 1000;
const myName = () => el.userNameInput.value.trim() || 'Guest';
function updateStatus(m) { el.status.textContent = m; }
function formatTime(t) {
  if (!t || !isFinite(t)) return '0:00';
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
}

// ---------- Motion preference ----------
const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let reducedMotion = prefersReduced;
function syncMotionUI() {
  document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  if (el.btnMotionToggle) {
    el.btnMotionToggle.setAttribute('aria-pressed', String(reducedMotion));
    el.btnMotionToggle.querySelector('span').textContent = reducedMotion ? '3D Motion: Off' : '3D Motion: On';
  }
}
syncMotionUI();
el.btnMotionToggle?.addEventListener('click', () => {
  reducedMotion = !reducedMotion;
  syncMotionUI();
});

// ---------- Clap Slate ----------
el.btnClapSlate?.addEventListener('click', () => {
  el.slateCountdown.textContent = 'Ready';
  el.clapSlateDialog.showModal();
});
el.btnCloseSlate?.addEventListener('click', () => el.clapSlateDialog.close());
el.btnTriggerSlate?.addEventListener('click', () => {
  AngleStudio.triggerClapSlate(el.slateCountdown, el.clapSlateInner, el.btnTriggerSlate);
});

// ---------- Room lifecycle ----------
el.btnCreateRoom.addEventListener('click', async () => {
  const r = await fetch('/api/rooms', { method: 'POST' });
  openRoom((await r.json()).roomId);
});
el.btnJoinRoom.addEventListener('click', () => {
  const id = el.roomIdInput.value.trim();
  if (id) openRoom(id);
});
el.btnCopyLink.addEventListener('click', async () => {
  const url = location.origin + location.pathname + '?room=' + encodeURIComponent(roomId);
  const label = el.btnCopyLink.querySelector('span');
  try {
    await navigator.clipboard.writeText(url);
    if (label) label.textContent = 'Copied!';
    setTimeout(() => { if (label) label.textContent = 'Copy room link'; }, 1500);
  } catch {
    prompt('Copy this room link:', url);
  }
});

async function openRoom(id) {
  const r = await fetch('/api/rooms/' + encodeURIComponent(id));
  if (!r.ok) return alert('Room not found');
  roomId = id;
  el.roomBadge.textContent = id;
  el.btnCopyLink.style.display = '';
  el.roomPanel.style.display = 'none';
  el.setupPanel.style.display = 'flex';
  socket.emit('join', { roomId: id, userName: myName() });
  const room = await r.json();
  angles = room.angles || [];
  canUndo = !!room.canUndo;
  canRedo = !!room.canRedo;
  hostAngleId = room.hostAngleId || null;
  renderAll();
}

function updateUndoRedoUI() {
  if (el.btnUndoAlign) el.btnUndoAlign.disabled = !canUndo;
  if (el.btnRedoAlign) el.btnRedoAlign.disabled = !canRedo;
}

function updateSyncHealth() {
  if (!el.syncHealthBadge) return;
  if (angles.length < 2) {
    el.syncHealthBadge.textContent = 'Sync Health: —';
    el.syncHealthBadge.className = 'chip';
    return;
  }
  const confs = angles.map((a) => a.confidence).filter((c) => typeof c === 'number');
  if (!confs.length) {
    const anyOffset = angles.some((a) => Math.abs(a.offsetMs || 0) > 0);
    el.syncHealthBadge.textContent = anyOffset ? 'Sync Health: Manual' : 'Sync Health: Unaligned';
    el.syncHealthBadge.className = 'chip';
    return;
  }
  const minConf = Math.min(...confs);
  if (minConf >= 75) {
    el.syncHealthBadge.textContent = `Sync Health: Tight (${minConf}%)`;
    el.syncHealthBadge.className = 'chip ok';
  } else {
    el.syncHealthBadge.textContent = `Sync Health: Check (${minConf}%)`;
    el.syncHealthBadge.className = 'chip warn';
  }
}

socket.on('roomState', (room) => {
  angles = room.angles || angles;
  hostId = room.host;
  hostAngleId = room.hostAngleId || hostAngleId;
  users = room.users || [];
  canUndo = !!room.canUndo;
  canRedo = !!room.canRedo;
  el.chatMessages.replaceChildren();
  (room.chat || []).forEach(appendChat);
  renderAll();
});

socket.on('presence', (p) => {
  users = p.users || [];
  hostId = p.host;
  if (p.hostAngleId !== undefined) hostAngleId = p.hostAngleId;
  renderPresence();
  renderSpatial();
});

socket.on('hostAngleChanged', ({ angleId }) => {
  hostAngleId = angleId;
  renderSpatial();
  if (followHostCam && !isHost() && angleId && angleById(angleId)) {
    switchAngle(angleId, { fromHostFollow: true });
  }
});

socket.on('anglesUpdated', ({ angles: next, canUndo: u, canRedo: rd }) => {
  if (Array.isArray(next)) angles = next;
  if (u !== undefined) canUndo = u;
  if (rd !== undefined) canRedo = rd;
  if (activeAngleId && !angleById(activeAngleId)) activeAngleId = angles[0]?.id || null;
  renderAll();
  syncSecondaryViews(true);
});

socket.on('angleRemoved', ({ angleId, angles: next }) => {
  angles = next || angles.filter((a) => a.id !== angleId);
  if (activeAngleId === angleId) {
    activeAngleId = angles[0]?.id || null;
    if (activeAngleId) loadActiveVideo();
  }
  if (masterAudioAngleId === angleId) setMasterAudioLock('');
  renderAll();
});

socket.on('angleMoved', ({ angleId, x, y, azimuth }) => {
  const a = angleById(angleId);
  if (!a) return;
  a.x = x;
  a.y = y;
  a.azimuth = azimuth;
  renderCards();
  renderSpatial();
});

socket.on('aligned', ({ angleId, offsetMs, confidence, canUndo: u, canRedo: rd }) => {
  const a = angleById(angleId);
  if (!a) return;
  a.offsetMs = offsetMs;
  if (confidence !== undefined) a.confidence = confidence;
  if (u !== undefined) canUndo = u;
  if (rd !== undefined) canRedo = rd;
  if (!autoAligning && !el.alignChip.classList.contains('ok')) {
    el.alignChip.textContent = 'Aligned';
    el.alignChip.className = 'chip ok';
  }
  renderCards();
  updateUndoRedoUI();
  updateSyncHealth();
  if (!tuning) refreshOffsetPanel(true);
  syncSecondaryViews(true);
});

socket.on('chatMessage', appendChat);
el.userNameInput.addEventListener('change', () => {
  if (roomId) socket.emit('updateName', { roomId, userName: myName() });
});

// ---------- Upload ----------
el.btnAddAngle.addEventListener('click', async () => {
  const name = el.angleName.value.trim();
  const file = el.angleVideo.files[0];
  if (!roomId) return alert('Create or join a room first');
  if (!name || !file) return alert('Enter an angle name and choose a video');

  const fd = new FormData();
  fd.append('roomId', roomId);
  fd.append('angleId', name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'angle-' + Date.now());
  fd.append('name', name);
  fd.append('video', file);

  el.btnAddAngle.disabled = true;
  try {
    const r = await fetch('/api/upload', { method: 'POST', body: fd });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      return alert(err.error || 'Upload failed');
    }
    const { angle } = await r.json();
    const i = angles.findIndex((a) => a.id === angle.id);
    if (i >= 0) angles[i] = angle;
    else angles.push(angle);
    el.angleName.value = '';
    el.angleVideo.value = '';
    renderAll();
  } finally {
    el.btnAddAngle.disabled = false;
  }
});

el.btnDoneUpload.addEventListener('click', () => {
  if (!angles.length) return alert('Upload at least one angle first');
  el.setupPanel.style.display = 'none';
  el.roomPanel.style.display = 'flex';
  initReplayRoom();
});

el.btnBackToUpload?.addEventListener('click', () => {
  el.roomPanel.style.display = 'none';
  el.setupPanel.style.display = 'flex';
});

function renderAll() {
  renderUploadList();
  renderCards();
  renderSpatial();
  renderPresence();
  refreshOffsetPanel(true);
  refreshAudioAndSplitSelects();
  updateUndoRedoUI();
  updateSyncHealth();
  if (viewMode === 'grid') buildGridStage();
  updateStatus(angles.length + ' angle' + (angles.length === 1 ? '' : 's') + ' uploaded');
}

async function deleteAngleFromServer(angleId) {
  if (!roomId) return;
  const r = await fetch('/api/rooms/' + encodeURIComponent(roomId) + '/angles/' + encodeURIComponent(angleId), {
    method: 'DELETE',
  });
  if (r.ok) {
    const data = await r.json();
    angles = data.angles || angles.filter((b) => b.id !== angleId);
    if (activeAngleId === angleId) activeAngleId = angles[0]?.id || null;
    renderAll();
  }
}

function renderUploadList() {
  el.uploadList.replaceChildren();
  angles.forEach((a) => {
    const chip = document.createElement('div');
    chip.className = 'angle-chip';
    const label = document.createElement('span');
    label.textContent = a.name;
    const x = document.createElement('span');
    x.className = 'remove';
    x.textContent = '×';
    x.title = 'Delete angle from room';
    x.setAttribute('role', 'button');
    x.setAttribute('tabindex', '0');
    x.setAttribute('aria-label', 'Remove ' + a.name);
    const removeFn = () => deleteAngleFromServer(a.id);
    x.addEventListener('click', removeFn);
    x.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); removeFn(); } });
    chip.append(label, x);
    el.uploadList.appendChild(chip);
  });
  el.setupActions.style.display = angles.length ? 'flex' : 'none';
}

// ---------- Replay & Spatial Studio ----------
function syncPlayButtonUI(isPlaying) {
  el.btnPlayPause.classList.toggle('playing', isPlaying);
  el.btnPlayPause.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
}

function initReplayRoom() {
  if (!activeAngleId && angles.length) activeAngleId = angles[0].id;
  loadActiveVideo();
  renderAll();
  socket.emit('activeAngle', { roomId, angleId: activeAngleId });
  if (listenersWired) return;
  listenersWired = true;

  const v = el.mainVideo;
  el.btnPlayPause.addEventListener('click', () => (v.paused ? v.play() : v.pause()));
  el.seekBar.addEventListener('input', () => {
    if (v.duration) v.currentTime = (v.duration * Number(el.seekBar.value)) / 100;
  });
  el.playbackRateSelect?.addEventListener('change', () => {
    const rate = Number(el.playbackRateSelect.value) || 1;
    v.playbackRate = rate;
    if (el.splitVideo) el.splitVideo.playbackRate = rate;
    if (el.masterAudioEl) el.masterAudioEl.playbackRate = rate;
    Array.from(el.gridStage.querySelectorAll('video')).forEach((gv) => { gv.playbackRate = rate; });
  });

  v.addEventListener('timeupdate', () => {
    if (v.duration) el.seekBar.value = (v.currentTime / v.duration) * 100;
    updateTimeDisplay();
    syncSecondaryViews(false);
  });
  v.addEventListener('play', () => {
    syncPlayButtonUI(true);
    syncSecondaryPlayState(true);
    emitSync('syncPlay');
  });
  v.addEventListener('pause', () => {
    syncPlayButtonUI(false);
    syncSecondaryPlayState(false);
    emitSync('syncPause');
  });
  v.addEventListener('seeked', () => {
    syncSecondaryViews(true);
    emitSync('syncSeek');
  });

  el.btnAutoAlign.addEventListener('click', runAutoAlign);
  el.btnFlashAlign?.addEventListener('click', runFlashAlign);
  el.btnManualAlign.addEventListener('click', openManualAlign);
  el.btnUndoAlign?.addEventListener('click', () => applyUndoRedo('undo'));
  el.btnRedoAlign?.addEventListener('click', () => applyUndoRedo('redo'));

  el.btnModeSingle?.addEventListener('click', () => setViewMode('single'));
  el.btnModeSplit?.addEventListener('click', () => setViewMode('split'));
  el.btnModeGrid?.addEventListener('click', () => setViewMode('grid'));
  el.splitAngleSelect?.addEventListener('change', () => loadSplitVideo(true));
  el.masterAudioSelect?.addEventListener('change', () => setMasterAudioLock(el.masterAudioSelect.value));

  el.btnFollowHostCam?.addEventListener('click', () => {
    followHostCam = !followHostCam;
    el.btnFollowHostCam.classList.toggle('active', followHostCam);
    el.btnFollowHostCam.setAttribute('aria-pressed', String(followHostCam));
    el.btnFollowHostCam.textContent = followHostCam ? 'Follow Host Cam: On' : 'Follow Host Cam: Off';
    if (followHostCam && !isHost() && hostAngleId && angleById(hostAngleId)) {
      switchAngle(hostAngleId, { fromHostFollow: true });
    }
  });

  el.btnSpatialClick?.addEventListener('click', () => {
    spatialTap = !spatialTap;
    el.btnSpatialClick.classList.toggle('active', spatialTap);
    el.btnSpatialClick.setAttribute('aria-pressed', String(spatialTap));
    el.btnSpatialClick.textContent = spatialTap ? 'Spatial Tap: On' : 'Spatial Tap: Off';
    el.videoViewport.classList.toggle('spatial-tap-off', !spatialTap);
  });

  el.spatialLeftHotspot?.addEventListener('click', () => {
    if (!spatialTap) return;
    const next = AngleStudio.findAdjacentAngle(angles, activeAngleId, 'left');
    if (next) switchAngle(next.id);
  });
  el.spatialRightHotspot?.addEventListener('click', () => {
    if (!spatialTap) return;
    const next = AngleStudio.findAdjacentAngle(angles, activeAngleId, 'right');
    if (next) switchAngle(next.id);
  });

  document.querySelectorAll('.compass-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetAz = Number(btn.dataset.azimuth);
      const match = AngleStudio.findAngleByCompass(angles, targetAz);
      if (match) switchAngle(match.id);
    });
  });

  el.btnOrderClockwise?.addEventListener('click', async () => {
    if (angles.length < 2) return;
    const sorted = [...angles].sort((a, b) => (a.azimuth ?? 0) - (b.azimuth ?? 0));
    const order = sorted.map((a) => a.id);
    const r = await fetch('/api/rooms/' + encodeURIComponent(roomId) + '/angles/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    });
    if (r.ok) {
      angles = (await r.json()).angles;
      renderAll();
      updateStatus('Angles ordered clockwise around the stage');
    }
  });

  el.btnRefPlay.addEventListener('click', () => toggleVideo(el.refVideo));
  el.btnTgtPlay.addEventListener('click', () => toggleVideo(el.tgtVideo));
  el.btnRefMark.addEventListener('click', () => {
    markMoment('ref', el.refVideo, el.refMarked);
    drawManualWaveforms();
  });
  el.btnTgtMark.addEventListener('click', () => {
    markMoment('tgt', el.tgtVideo, el.tgtMarked);
    drawManualWaveforms();
  });
  el.waveformZoom?.addEventListener('change', drawManualWaveforms);
  el.refVideo.addEventListener('timeupdate', drawManualWaveforms);
  el.tgtVideo.addEventListener('timeupdate', drawManualWaveforms);
  el.refVideo.addEventListener('seeked', drawManualWaveforms);
  el.tgtVideo.addEventListener('seeked', drawManualWaveforms);
  wireWaveformClick(el.refWaveform, el.refVideo, 'ref');
  wireWaveformClick(el.tgtWaveform, el.tgtVideo, 'tgt');

  el.btnCancelAlign.addEventListener('click', () => el.manualAlignDialog.close());
  el.btnApplyAlign.addEventListener('click', applyManualAlign);
  el.btnSendChat.addEventListener('click', sendChat);
  el.chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });
  el.offsetAngleSelect.addEventListener('change', () => refreshOffsetPanel(true));
  el.offsetSlider.addEventListener('input', () => {
    tuning = true;
    showOffsetTotal();
  });
  el.offsetSlider.addEventListener('change', async () => {
    await saveOffset(el.offsetAngleSelect.value, offsetBaseMs + Number(el.offsetSlider.value));
    tuning = false;
  });
  el.btnResetOffset.addEventListener('click', async () => {
    offsetBaseMs = 0;
    el.offsetSlider.value = 0;
    showOffsetTotal();
    await saveOffset(el.offsetAngleSelect.value, 0);
  });

  document.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || el.manualAlignDialog.open || el.clapSlateDialog?.open) return;
    if (el.roomPanel.style.display === 'none') return;
    if (e.code === 'Space') {
      e.preventDefault();
      v.paused ? v.play() : v.pause();
    }
    const n = Number(e.key);
    if (n >= 1 && n <= 9 && angles[n - 1]) switchAngle(angles[n - 1].id);
  });
}

// ---------- View Modes (Single, Split Compare, Grid) & Master Audio Lock ----------
function setViewMode(mode) {
  viewMode = mode;
  el.btnModeSingle?.classList.toggle('active', mode === 'single');
  el.btnModeSplit?.classList.toggle('active', mode === 'split');
  el.btnModeGrid?.classList.toggle('active', mode === 'grid');
  el.btnModeSingle?.setAttribute('aria-pressed', String(mode === 'single'));
  el.btnModeSplit?.setAttribute('aria-pressed', String(mode === 'split'));
  el.btnModeGrid?.setAttribute('aria-pressed', String(mode === 'grid'));

  el.videoViewport.classList.remove('mode-single', 'mode-split', 'mode-grid');
  el.videoViewport.classList.add('mode-' + mode);

  el.splitPane.style.display = mode === 'split' ? 'block' : 'none';
  el.splitSelectWrap.style.display = mode === 'split' ? 'flex' : 'none';
  el.gridStage.style.display = mode === 'grid' ? 'grid' : 'none';

  if (mode === 'split') {
    loadSplitVideo(true);
  } else {
    el.splitVideo.pause();
  }
  if (mode === 'grid') {
    buildGridStage();
  } else {
    el.gridStage.replaceChildren();
  }
}

function refreshAudioAndSplitSelects() {
  if (el.splitAngleSelect) {
    const prev = el.splitAngleSelect.value;
    el.splitAngleSelect.replaceChildren();
    angles.forEach((a) => {
      const o = document.createElement('option');
      o.value = a.id;
      o.textContent = a.name;
      el.splitAngleSelect.appendChild(o);
    });
    if (angleById(prev)) el.splitAngleSelect.value = prev;
    else {
      const alt = angles.find((a) => a.id !== activeAngleId) || angles[0];
      if (alt) el.splitAngleSelect.value = alt.id;
    }
  }
  if (el.masterAudioSelect) {
    const prev = masterAudioAngleId;
    el.masterAudioSelect.replaceChildren();
    const def = document.createElement('option');
    def.value = '';
    def.textContent = 'Active video';
    el.masterAudioSelect.appendChild(def);
    angles.forEach((a) => {
      const o = document.createElement('option');
      o.value = a.id;
      o.textContent = 'Lock: ' + a.name;
      el.masterAudioSelect.appendChild(o);
    });
    el.masterAudioSelect.value = angleById(prev) ? prev : '';
  }
}

function setMasterAudioLock(angleId) {
  masterAudioAngleId = angleId || '';
  const v = el.mainVideo;
  const ma = el.masterAudioEl;
  if (!masterAudioAngleId) {
    v.muted = false;
    ma.pause();
    ma.removeAttribute('src');
    return;
  }
  const locked = angleById(masterAudioAngleId);
  if (!locked) return;
  v.muted = true;
  ma.src = locked.file;
  ma.playbackRate = v.playbackRate || 1;
  ma.onloadedmetadata = () => {
    const target = v.currentTime + offsetSec(angleById(activeAngleId)) - offsetSec(locked);
    ma.currentTime = Math.max(0, Math.min(target, ma.duration || target));
    if (!v.paused) ma.play().catch(() => {});
  };
}

function loadSplitVideo(forceSeek) {
  if (viewMode !== 'split') return;
  const targetId = el.splitAngleSelect.value || angles.find((a) => a.id !== activeAngleId)?.id;
  const targetAngle = angleById(targetId);
  if (!targetAngle) return;
  el.splitPaneLabel.textContent = targetAngle.name;
  if (el.splitVideo.dataset.angleId !== targetAngle.id) {
    el.splitVideo.dataset.angleId = targetAngle.id;
    el.splitVideo.src = targetAngle.file;
    el.splitVideo.onloadedmetadata = () => syncSecondaryViews(true);
  } else if (forceSeek) {
    syncSecondaryViews(true);
  }
}

function buildGridStage() {
  el.gridStage.replaceChildren();
  angles.slice(0, 4).forEach((a, i) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'grid-tile' + (a.id === activeAngleId ? ' active' : '');
    tile.dataset.angleId = a.id;
    const vid = document.createElement('video');
    vid.src = a.file;
    vid.muted = true;
    vid.preload = 'metadata';
    vid.playsInline = true;
    vid.onloadedmetadata = () => syncSecondaryViews(true);
    const lbl = document.createElement('span');
    lbl.className = 'pane-badge';
    lbl.textContent = `${i + 1}. ${a.name}`;
    tile.append(vid, lbl);
    tile.addEventListener('click', () => switchAngle(a.id));
    el.gridStage.appendChild(tile);
  });
}

function syncElementToMain(elem, targetAngle, forceSeek) {
  if (!elem || !targetAngle || elem.readyState < 1) return;
  const active = angleById(activeAngleId);
  if (!active) return;
  const desired = el.mainVideo.currentTime + offsetSec(active) - offsetSec(targetAngle);
  const clamped = Math.max(0, Math.min(desired, elem.duration || desired));
  if (forceSeek || Math.abs(elem.currentTime - clamped) > 0.25) {
    elem.currentTime = clamped;
  }
}

function syncSecondaryViews(forceSeek) {
  if (viewMode === 'split') {
    const sa = angleById(el.splitAngleSelect?.value);
    syncElementToMain(el.splitVideo, sa, forceSeek);
  }
  if (viewMode === 'grid') {
    Array.from(el.gridStage.querySelectorAll('.grid-tile')).forEach((tile) => {
      tile.classList.toggle('active', tile.dataset.angleId === activeAngleId);
      const ga = angleById(tile.dataset.angleId);
      syncElementToMain(tile.querySelector('video'), ga, forceSeek);
    });
  }
  if (masterAudioAngleId) {
    syncElementToMain(el.masterAudioEl, angleById(masterAudioAngleId), forceSeek);
  }
}

function syncSecondaryPlayState(playing) {
  if (viewMode === 'split') {
    playing ? el.splitVideo.play().catch(() => {}) : el.splitVideo.pause();
  }
  if (viewMode === 'grid') {
    Array.from(el.gridStage.querySelectorAll('video')).forEach((gv) => {
      playing ? gv.play().catch(() => {}) : gv.pause();
    });
  }
  if (masterAudioAngleId) {
    playing ? el.masterAudioEl.play().catch(() => {}) : el.masterAudioEl.pause();
  }
}

// ---------- Core Switching & Cards ----------
function triggerSwitchVisual(angleName) {
  if (!el.playerWrap) return;
  if (switchTimer) clearTimeout(switchTimer);
  if (el.switchHudName) el.switchHudName.textContent = angleName;
  el.playerWrap.classList.add('is-switching');
  switchTimer = setTimeout(() => {
    el.playerWrap.classList.remove('is-switching');
  }, reducedMotion ? 10 : 520);
}

function loadActiveVideo(targetTime, wasPlaying) {
  const a = angleById(activeAngleId);
  if (!a) return;
  const v = el.mainVideo;
  applyingRemote = true;
  let guardTimer = setTimeout(() => { applyingRemote = false; }, 1200);
  const finishGuard = () => {
    clearTimeout(guardTimer);
    setTimeout(() => { applyingRemote = false; }, 120);
  };

  v.muted = Boolean(masterAudioAngleId);
  v.src = a.file;
  v.playbackRate = Number(el.playbackRateSelect?.value) || 1;
  v.onloadedmetadata = () => {
    if (targetTime != null) {
      const clamped = Math.max(0, Math.min(targetTime, v.duration || targetTime));
      v.addEventListener('seeked', finishGuard, { once: true });
      v.currentTime = clamped;
    } else {
      finishGuard();
    }
    updateTimeDisplay();
    if (wasPlaying) v.play().catch(() => {});
  };
}

function updateTimeDisplay() {
  el.timeDisplay.textContent = formatTime(el.mainVideo.currentTime) + ' / ' + formatTime(el.mainVideo.duration);
}

function switchAngle(id, opts = {}) {
  if (id === activeAngleId) return;
  const from = angleById(activeAngleId);
  const to = angleById(id);
  if (!to) return;
  const v = el.mainVideo;
  const wasPlaying = !v.paused;
  const target = v.currentTime + offsetSec(from) - offsetSec(to);
  activeAngleId = id;
  triggerSwitchVisual(to.name);
  loadActiveVideo(target, wasPlaying);
  renderCards();
  renderSpatial();
  if (viewMode === 'grid') syncSecondaryViews(true);
  socket.emit('activeAngle', { roomId, angleId: id });
  const prefix = opts.fromHostFollow ? 'Following host: ' : 'Now watching ';
  updateStatus(prefix + to.name + (target < 0 ? ' (that moment is before this clip starts)' : ''));
}

function thumbVideo(a, cls) {
  const v = document.createElement('video');
  v.src = a.file + '#t=0.1';
  v.muted = true;
  v.preload = 'metadata';
  v.className = cls;
  v.setAttribute('aria-hidden', 'true');
  return v;
}

function formatOffsetText(a) {
  const az = typeof a.azimuth === 'number' ? ` · ${AngleStudio.azimuthLabel(a.azimuth)} ${a.azimuth}°` : '';
  return 'offset ' + Math.round(a.offsetMs || 0) + ' ms' + (a.confidence != null ? ' · ' + Math.round(a.confidence) + '% conf' : '') + az;
}

function updateCarouselDepth() {
  const activeIdx = Math.max(0, angles.findIndex((a) => a.id === activeAngleId));
  Array.from(el.angleThumbnails.children).forEach((btn, i) => {
    btn.style.setProperty('--rel', String(i - activeIdx));
  });
}

function renderCards() {
  const sig = angles.map((a) => `${a.id}:${a.file}`).join('|');
  if (sig === renderedSignature && el.angleCards.children.length === angles.length) {
    Array.from(el.angleCards.children).forEach((card, i) => {
      const a = angles[i];
      if (!a) return;
      card.classList.toggle('active', a.id === activeAngleId);
      card.setAttribute('aria-pressed', String(a.id === activeAngleId));
      const off = card.querySelector('.offset');
      if (off) off.textContent = formatOffsetText(a);
    });
    Array.from(el.angleThumbnails.children).forEach((btn, i) => {
      const a = angles[i];
      if (!a) return;
      btn.classList.toggle('active', a.id === activeAngleId);
      btn.setAttribute('aria-pressed', String(a.id === activeAngleId));
    });
    updateCarouselDepth();
    return;
  }

  renderedSignature = sig;
  el.angleCards.replaceChildren();
  el.angleThumbnails.replaceChildren();

  angles.forEach((a, i) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'angle-card' + (a.id === activeAngleId ? ' active' : '');
    card.setAttribute('aria-pressed', String(a.id === activeAngleId));
    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    thumb.appendChild(thumbVideo(a, ''));
    const info = document.createElement('div');
    info.className = 'info';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = (i + 1) + '. ' + a.name;
    const off = document.createElement('div');
    off.className = 'offset';
    off.textContent = formatOffsetText(a);
    info.append(name, off);
    card.append(thumb, info);
    card.addEventListener('click', () => switchAngle(a.id));
    el.angleCards.appendChild(card);

    const thumbBtn = document.createElement('button');
    thumbBtn.type = 'button';
    thumbBtn.className = 'angle-thumb-btn' + (a.id === activeAngleId ? ' active' : '');
    thumbBtn.setAttribute('aria-label', 'Switch to ' + a.name);
    thumbBtn.setAttribute('aria-pressed', String(a.id === activeAngleId));
    thumbBtn.appendChild(thumbVideo(a, 'angle-thumb'));
    thumbBtn.addEventListener('click', () => switchAngle(a.id));
    el.angleThumbnails.appendChild(thumbBtn);
  });
  updateCarouselDepth();
}

function renderSpatial() {
  if (!el.stageFloorplan) return;
  AngleStudio.renderStageFloorplan({
    floorplanEl: el.stageFloorplan,
    frustumSvg: el.frustumLayer,
    pinsEl: el.stagePins,
    angles,
    activeAngleId,
    hostAngleId,
    onSelect: (id) => switchAngle(id),
    onMove: async (id, x, y) => {
      const a = angleById(id);
      if (!a) return;
      a.x = Math.round(x * 10) / 10;
      a.y = Math.round(y * 10) / 10;
      a.azimuth = AngleStudio.computeAzimuth(a.x, a.y);
      renderCards();
      renderSpatial();
      await fetch('/api/rooms/' + encodeURIComponent(roomId) + '/angles/' + encodeURIComponent(id) + '/position', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x: a.x, y: a.y }),
      });
    },
  });
  if (el.radarDeltaLabel) {
    const mine = angleById(activeAngleId);
    const hostA = angleById(hostAngleId);
    if (mine && hostA && mine.id !== hostA.id) {
      el.radarDeltaLabel.textContent = `You: ${AngleStudio.azimuthLabel(mine.azimuth)} · Host: ${AngleStudio.azimuthLabel(hostA.azimuth)}`;
    } else if (mine) {
      el.radarDeltaLabel.textContent = `Active: ${AngleStudio.azimuthLabel(mine.azimuth)} (${mine.azimuth ?? 180}°)`;
    } else {
      el.radarDeltaLabel.textContent = 'Drag pins';
    }
  }
}

// ---------- Presence, chat, offset tuning ----------
function renderPresence() {
  el.hostBadge.style.display = isHost() ? '' : 'none';
  el.presenceList.replaceChildren();
  users.forEach((u) => {
    const row = document.createElement('div');
    row.className = 'presence-user';
    const who = document.createElement('span');
    who.textContent = u.name + (u.id === hostId ? ' (host)' : '') + (u.id === socket.id ? ' — you' : '');
    const watching = document.createElement('span');
    watching.className = 'watching';
    const a = angleById(u.activeAngleId);
    watching.textContent = a ? a.name : '';
    row.append(who, watching);
    if (isHost() && u.id !== socket.id) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm';
      b.textContent = 'Make host';
      b.addEventListener('click', () => socket.emit('transferHost', { roomId, toSocketId: u.id }));
      row.appendChild(b);
    }
    el.presenceList.appendChild(row);
  });
}

function appendChat(m) {
  const row = document.createElement('div');
  row.className = 'chat-msg';
  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = m.user + ': ';
  row.append(who, document.createTextNode(m.text));
  el.chatMessages.appendChild(row);
  el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
}

function sendChat() {
  const text = el.chatInput.value.trim();
  if (!text || !roomId) return;
  socket.emit('chatMessage', { roomId, user: myName(), text });
  el.chatInput.value = '';
}

function refreshOffsetPanel(reset) {
  const keep = el.offsetAngleSelect.value;
  el.offsetAngleSelect.replaceChildren();
  angles.forEach((a) => {
    const o = document.createElement('option');
    o.value = a.id;
    o.textContent = a.name;
    el.offsetAngleSelect.appendChild(o);
  });
  if (angleById(keep)) el.offsetAngleSelect.value = keep;
  if (reset) {
    const a = angleById(el.offsetAngleSelect.value);
    offsetBaseMs = a ? (a.offsetMs || 0) : 0;
    el.offsetSlider.value = 0;
  }
  showOffsetTotal();
}

function showOffsetTotal() {
  el.offsetValue.textContent = Math.round(offsetBaseMs + Number(el.offsetSlider.value)) + ' ms';
}

async function saveOffset(angleId, offsetMs, confidence, skipHistory = false) {
  const a = angleById(angleId);
  if (!a) return;
  a.offsetMs = offsetMs;
  if (confidence !== undefined) a.confidence = confidence;
  const r = await fetch('/api/rooms/' + encodeURIComponent(roomId) + '/angles/' + encodeURIComponent(angleId) + '/offset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ offsetMs, confidence, skipHistory }),
  });
  if (r.ok) {
    const data = await r.json();
    canUndo = !!data.canUndo;
    canRedo = !!data.canRedo;
    updateUndoRedoUI();
  }
  socket.emit('offsetTune', { roomId, angleId, offsetMs });
  renderCards();
  updateSyncHealth();
}

async function saveBatchOffsets(updates) {
  const r = await fetch('/api/rooms/' + encodeURIComponent(roomId) + '/alignment/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updates }),
  });
  if (r.ok) {
    const data = await r.json();
    angles = data.angles || angles;
    canUndo = !!data.canUndo;
    canRedo = !!data.canRedo;
    renderCards();
    updateUndoRedoUI();
    updateSyncHealth();
    refreshOffsetPanel(true);
    syncSecondaryViews(true);
  }
}

async function applyUndoRedo(kind) {
  if (!roomId) return;
  const r = await fetch('/api/rooms/' + encodeURIComponent(roomId) + '/alignment/' + kind, { method: 'POST' });
  if (!r.ok) return;
  const data = await r.json();
  angles = data.angles || angles;
  canUndo = !!data.canUndo;
  canRedo = !!data.canRedo;
  renderCards();
  updateUndoRedoUI();
  updateSyncHealth();
  refreshOffsetPanel(true);
  syncSecondaryViews(true);
  updateStatus(kind === 'undo' ? 'Reverted last alignment change' : 'Reapplied alignment change');
}

// ---------- Watch together: host leads ----------
function emitSync(type) {
  if (applyingRemote || !isHost() || !roomId) return;
  socket.emit(type, { roomId, angleId: activeAngleId, currentTime: el.mainVideo.currentTime });
}

function handleRemote(kind) {
  return ({ angleId, currentTime }) => {
    if (!angles.length || !activeAngleId) return;
    const v = el.mainVideo;
    const mine = currentTime + offsetSec(angleById(angleId)) - offsetSec(angleById(activeAngleId));
    applyingRemote = true;
    if (Math.abs(v.currentTime - mine) > 0.35 || kind === 'seek') {
      v.currentTime = Math.max(0, Math.min(mine, v.duration || mine));
    }
    if (kind === 'play') v.play().catch(() => {});
    if (kind === 'pause') v.pause();
    setTimeout(() => { applyingRemote = false; }, 350);
  };
}
socket.on('remotePlay', handleRemote('play'));
socket.on('remotePause', handleRemote('pause'));
socket.on('remoteSeek', handleRemote('seek'));

// ---------- Auto & Flash Alignment + Anchor Suggestions ----------
async function runAutoAlign() {
  if (angles.length < 2) return alert('Upload at least two angles to align');
  autoAligning = true;
  el.btnAutoAlign.disabled = true;
  el.alignChip.textContent = 'Aligning…';
  el.alignChip.className = 'chip';
  const label = el.btnAutoAlign.querySelector('span');
  if (label) label.textContent = 'Detecting onsets…';
  try {
    lastAnalyses.clear();
    const ref = angles[0];
    const refAnalysis = await AngleStudio.analyzeAudioUrl(ref.file);
    if (!refAnalysis) throw new Error('No clear onset in the reference clip');
    lastAnalyses.set(ref.id, refAnalysis);

    const updates = [{ angleId: ref.id, offsetMs: 0, confidence: refAnalysis.confidence }];
    const failed = [];
    for (const a of angles.slice(1)) {
      const analysis = await AngleStudio.analyzeAudioUrl(a.file).catch(() => null);
      if (!analysis) { failed.push(a.name); continue; }
      lastAnalyses.set(a.id, analysis);
      updates.push({
        angleId: a.id,
        offsetMs: refAnalysis.onsetMs - analysis.onsetMs,
        confidence: Math.min(refAnalysis.confidence, analysis.confidence),
      });
    }
    await saveBatchOffsets(updates);
    renderAnchorSuggestions(ref, refAnalysis);
    el.alignChip.textContent = failed.length ? 'Partly aligned' : 'Aligned (audio)';
    el.alignChip.className = 'chip ok';
    updateStatus(failed.length ? 'Could not confidently align: ' + failed.join(', ') + ' — try Flash align or Manual' : 'Auto-aligned on shared audio onset');
  } catch (err) {
    console.error(err);
    el.alignChip.textContent = 'Alignment failed';
    alert('Auto-alignment failed: ' + err.message + '. Try Flash align or Manual alignment.');
  } finally {
    autoAligning = false;
    el.btnAutoAlign.disabled = false;
    if (label) label.textContent = 'Auto-align on audio';
  }
}

function renderAnchorSuggestions(ref, refAnalysis) {
  if (!el.anchorBar || !el.anchorPills) return;
  const anchors = refAnalysis?.anchors || [];
  if (anchors.length < 2) {
    el.anchorBar.style.display = 'none';
    return;
  }
  el.anchorPills.replaceChildren();
  anchors.forEach((anc, idx) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'btn btn-3d btn-sm' + (idx === 0 ? ' active' : '');
    pill.textContent = `Peak #${idx + 1} @ ${formatTime(anc.onsetMs / 1000)} (${anc.confidence}%)`;
    pill.addEventListener('click', async () => {
      Array.from(el.anchorPills.children).forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      const updates = [{ angleId: ref.id, offsetMs: 0, confidence: anc.confidence }];
      for (const a of angles.slice(1)) {
        const tgtAn = lastAnalyses.get(a.id);
        const tgtPeak = tgtAn?.anchors?.[idx] || tgtAn?.anchors?.[0] || tgtAn;
        if (tgtPeak) {
          updates.push({
            angleId: a.id,
            offsetMs: anc.onsetMs - tgtPeak.onsetMs,
            confidence: Math.min(anc.confidence, tgtPeak.confidence || anc.confidence),
          });
        }
      }
      await saveBatchOffsets(updates);
      updateStatus(`Aligned using sync anchor Peak #${idx + 1}`);
    });
    el.anchorPills.appendChild(pill);
  });
  el.anchorBar.style.display = 'flex';
}

async function runFlashAlign() {
  if (angles.length < 2) return alert('Upload at least two angles to align');
  el.btnFlashAlign.disabled = true;
  const label = el.btnFlashAlign.querySelector('span');
  if (label) label.textContent = 'Scanning frames…';
  try {
    const ref = angles[0];
    const refHit = await AngleStudio.detectVisualFlash(ref.file);
    if (!refHit) throw new Error('No sharp brightness flash found in reference clip');
    const updates = [{ angleId: ref.id, offsetMs: 0, confidence: refHit.confidence }];
    const failed = [];
    for (const a of angles.slice(1)) {
      const hit = await AngleStudio.detectVisualFlash(a.file).catch(() => null);
      if (!hit) { failed.push(a.name); continue; }
      updates.push({
        angleId: a.id,
        offsetMs: refHit.onsetMs - hit.onsetMs,
        confidence: Math.min(refHit.confidence, hit.confidence),
      });
    }
    await saveBatchOffsets(updates);
    el.alignChip.textContent = failed.length ? 'Partly aligned' : 'Aligned (flash)';
    el.alignChip.className = 'chip ok';
    updateStatus(failed.length ? 'Flash not found in: ' + failed.join(', ') : 'Aligned via visual brightness flash');
  } catch (err) {
    alert('Flash alignment failed: ' + err.message);
  } finally {
    el.btnFlashAlign.disabled = false;
    if (label) label.textContent = 'Flash align';
  }
}

// ---------- Manual & Dual-Waveform Alignment ----------
function drawManualWaveforms() {
  const zoom = Number(el.waveformZoom?.value) || 1;
  wfState.refWin = AngleStudio.drawWaveform(
    el.refWaveform, wfState.ref, el.refVideo.currentTime, el.refVideo.duration, manualMarks.ref, zoom
  );
  wfState.tgtWin = AngleStudio.drawWaveform(
    el.tgtWaveform, wfState.tgt, el.tgtVideo.currentTime, el.tgtVideo.duration, manualMarks.tgt, zoom
  );
}

function wireWaveformClick(canvas, video, which) {
  if (!canvas) return;
  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const win = wfState[which + 'Win'];
    const dur = video.duration || (wfState[which] && wfState[which].durationSec) || 0;
    if (!dur) return;
    const t = win ? win.winStart + ratio * win.span : ratio * dur;
    video.currentTime = Math.max(0, Math.min(t, dur));
    drawManualWaveforms();
  });
}

async function openManualAlign() {
  const ref = angles[0];
  if (!ref || angles.length < 2) return alert('Upload at least two angles');
  const tgt = (activeAngleId !== ref.id && angleById(activeAngleId)) || angles[1];
  manualTargetId = tgt.id;
  manualMarks = { ref: null, tgt: null };
  wfState = { ref: null, tgt: null };
  el.refAngleName.textContent = ref.name;
  el.tgtAngleName.textContent = tgt.name;
  el.refVideo.src = ref.file;
  el.tgtVideo.src = tgt.file;
  el.refMarked.textContent = 'Marked: —';
  el.tgtMarked.textContent = 'Marked: —';
  el.btnApplyAlign.disabled = true;
  el.manualAlignDialog.showModal();
  drawManualWaveforms();

  const [rAn, tAn] = await Promise.all([
    AngleStudio.analyzeAudioUrl(ref.file).catch(() => null),
    AngleStudio.analyzeAudioUrl(tgt.file).catch(() => null),
  ]);
  wfState.ref = rAn;
  wfState.tgt = tAn;
  drawManualWaveforms();
}

function toggleVideo(v) { v.paused ? v.play() : v.pause(); }
function markMoment(which, v, label) {
  manualMarks[which] = v.currentTime;
  label.textContent = 'Marked: ' + formatTime(v.currentTime) + ' (' + v.currentTime.toFixed(2) + 's)';
  el.btnApplyAlign.disabled = !(manualMarks.ref != null && manualMarks.tgt != null);
}

async function applyManualAlign() {
  const tgt = angleById(manualTargetId);
  if (!tgt) return;
  const offsetMs = (manualMarks.ref - manualMarks.tgt) * 1000;
  await saveOffset(tgt.id, offsetMs, null);
  socket.emit('alignManual', { roomId, angleId: tgt.id, offsetMs });
  el.alignChip.textContent = 'Aligned (manual)';
  el.alignChip.className = 'chip ok';
  el.manualAlignDialog.close();
  refreshOffsetPanel(true);
  updateStatus('Manually aligned ' + tgt.name + ' (offset ' + Math.round(offsetMs) + ' ms)');
}

const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) {
  el.roomIdInput.value = roomParam;
  openRoom(roomParam);
}
