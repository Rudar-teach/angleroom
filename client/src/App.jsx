import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { AnimatePresence, motion } from 'framer-motion';
import { Video, Plus, Link2, Zap, Sparkles, UserCheck, Shield } from 'lucide-react';
import HeroLanding from './components/HeroLanding';
import CosmicCanvas from './components/CosmicCanvas';
import ConsentBanner from './components/ConsentBanner';
import { SkeletonLoader } from './components/SkeletonLoader';
import { MagneticButton } from './components/MotionPrimitives';
import { usePerformanceMode } from './hooks/usePerformanceMode';
import { apiFetch, getCsrfToken } from './utils/apiClient';
import { analyzeAudioUrl, computeAzimuth, detectVisualFlash } from './utils/studioEngine';

const UploadDeck = lazy(() => import('./components/UploadDeck'));
const ReplayStudio = lazy(() => import('./components/ReplayStudio'));
const ManualAlignModal = lazy(() => import('./components/ManualAlignModal'));
const ClapSlateModal = lazy(() => import('./components/ClapSlateModal'));
const LegalModal = lazy(() => import('./components/LegalModal'));
const AuthModal = lazy(() => import('./components/AuthModal'));

export default function App() {
  const perf = usePerformanceMode();
  const socketRef = useRef(null);
  const autoAligningRef = useRef(false);
  const lastAnalysesRef = useRef(new Map());
  const inFlightRef = useRef({ create: false, join: false, undo: false });

  const [socket, setSocket] = useState(null);
  const [user, setUser] = useState(null);
  const [userName, setUserName] = useState('');
  const [roomInput, setRoomInput] = useState('');
  const [roomId, setRoomId] = useState(null);
  const [view, setView] = useState('landing');
  const [copied, setCopied] = useState(false);

  const [angles, setAngles] = useState([]);
  const [activeAngleId, setActiveAngleId] = useState(null);
  const [hostId, setHostId] = useState(null);
  const [hostAngleId, setHostAngleId] = useState(null);
  const [users, setUsers] = useState([]);
  const [chat, setChat] = useState([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const [alignChip, setAlignChip] = useState({ label: 'Not aligned', ok: false });
  const [statusText, setStatusText] = useState('Waiting for angles…');
  const [anchors, setAnchors] = useState([]);
  const [autoAligning, setAutoAligning] = useState(false);
  const [flashAligning, setFlashAligning] = useState(false);

  const [manualOpen, setManualOpen] = useState(false);
  const [clapOpen, setClapOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [legalState, setLegalState] = useState({ open: false, tab: 'privacy' });

  const [consentChoice, setConsentChoice] = useState(() => {
    try {
      return localStorage.getItem('angleroom_consent') || '';
    } catch {
      return '';
    }
  });

  const myName = () => userName.trim() || user?.name || 'Guest';
  const isHost = Boolean(hostId && socket && hostId === socket.id);

  // Parallel startup: CSRF bootstrap + current auth session + Socket.io
  useEffect(() => {
    Promise.all([
      getCsrfToken().catch(() => null),
      fetch('/api/auth/me', { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : { user: null }))
        .catch(() => ({ user: null })),
    ]).then(([, authData]) => {
      if (authData?.user) {
        setUser(authData.user);
        setUserName((prev) => prev || authData.user.name);
      }
    });

    const s = io();
    socketRef.current = s;
    setSocket(s);

    s.on('roomState', (room) => {
      if (room.angles) setAngles(room.angles);
      setHostId(room.host);
      if (room.hostAngleId !== undefined) setHostAngleId(room.hostAngleId);
      setUsers(room.users || []);
      setChat(room.chat || []);
      setCanUndo(Boolean(room.canUndo));
      setCanRedo(Boolean(room.canRedo));
    });

    s.on('presence', (p) => {
      setUsers(p.users || []);
      setHostId(p.host);
      if (p.hostAngleId !== undefined) setHostAngleId(p.hostAngleId);
    });

    s.on('hostAngleChanged', ({ angleId }) => setHostAngleId(angleId));

    s.on('anglesUpdated', ({ angles: next, canUndo: u, canRedo: rd }) => {
      if (Array.isArray(next)) {
        setAngles(next);
        setActiveAngleId((prev) => (prev && next.some((a) => a.id === prev) ? prev : next[0]?.id || null));
      }
      if (u !== undefined) setCanUndo(u);
      if (rd !== undefined) setCanRedo(rd);
    });

    s.on('angleRemoved', ({ angleId, angles: next }) => {
      setAngles(next || []);
      setActiveAngleId((prev) => (prev === angleId ? next?.[0]?.id || null : prev));
    });

    s.on('angleMoved', ({ angleId, x, y, azimuth }) => {
      setAngles((prev) => prev.map((a) => (a.id === angleId ? { ...a, x, y, azimuth } : a)));
    });

    s.on('aligned', ({ angleId, offsetMs, confidence, alignSource, precisionMs, canUndo: u, canRedo: rd }) => {
      setAngles((prev) =>
        prev.map((a) =>
          a.id === angleId
            ? {
                ...a,
                offsetMs,
                ...(confidence !== undefined ? { confidence } : {}),
                ...(alignSource !== undefined ? { alignSource } : {}),
                ...(precisionMs !== undefined ? { precisionMs } : {}),
              }
            : a
        )
      );
      if (u !== undefined) setCanUndo(u);
      if (rd !== undefined) setCanRedo(rd);
      if (!autoAligningRef.current) {
        setAlignChip((prev) => (prev.ok ? prev : { label: 'Aligned', ok: true }));
      }
    });

    s.on('chatMessage', (msg) => setChat((prev) => [...prev, msg]));

    return () => s.disconnect();
  }, []);

  // Performance telemetry strictly gated behind user opt-in consent ('all')
  useEffect(() => {
    if (consentChoice !== 'all' || typeof PerformanceObserver === 'undefined') return;
    const obs = new PerformanceObserver(() => {});
    try {
      obs.observe({ entryTypes: ['navigation', 'paint'] });
    } catch {}
    return () => obs.disconnect();
  }, [consentChoice]);

  const chooseConsent = (choice) => {
    setConsentChoice(choice);
    try {
      localStorage.setItem('angleroom_consent', choice);
    } catch {}
  };

  const openRoom = useCallback(
    async (id, customName) => {
      if (inFlightRef.current.join) return;
      inFlightRef.current.join = true;
      try {
        const r = await apiFetch('/api/rooms/' + encodeURIComponent(id));
        if (!r.ok) {
          alert('Room not found');
          return;
        }
        const room = await r.json();
        setRoomId(id);
        setRoomInput(id);
        setAngles(room.angles || []);
        setActiveAngleId(room.angles?.[0]?.id || null);
        setCanUndo(Boolean(room.canUndo));
        setCanRedo(Boolean(room.canRedo));
        setHostAngleId(room.hostAngleId || null);
        setStatusText(
          (room.angles?.length || 0) + ' angle' + (room.angles?.length === 1 ? '' : 's') + ' uploaded'
        );
        setView('setup');
        socketRef.current?.emit('join', { roomId: id, userName: customName ?? myName() });
      } finally {
        inFlightRef.current.join = false;
      }
    },
    [userName, user]
  );

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('room');
    if (param) {
      setRoomInput(param);
      openRoom(param);
    }
  }, []);

  const handleCreateRoom = async () => {
    if (inFlightRef.current.create) return;
    inFlightRef.current.create = true;
    try {
      const r = await apiFetch('/api/rooms', { method: 'POST' });
      const data = await r.json();
      await openRoom(data.roomId);
      return data.roomId;
    } finally {
      inFlightRef.current.create = false;
    }
  };

  const handleLoadDemo = async (existingRoomId) => {
    if (demoLoading) return;
    setDemoLoading(true);
    try {
      let targetRoomId = existingRoomId || roomId;
      if (!targetRoomId) {
        const r = await apiFetch('/api/rooms', { method: 'POST' });
        const d = await r.json();
        targetRoomId = d.roomId;
        await openRoom(targetRoomId);
      }
      const res = await apiFetch('/api/rooms/' + encodeURIComponent(targetRoomId) + '/demo', { method: 'POST' });
      if (!res.ok) {
        alert('Could not load demo clips');
        return;
      }
      const data = await res.json();
      const loadedAngles = data.angles || [];
      setAngles(loadedAngles);
      const firstId = loadedAngles[0]?.id || null;
      setActiveAngleId(firstId);
      setAlignChip({ label: 'Not aligned', ok: false });
      setStatusText('Demo loaded (2 angles) — click Auto-align, then Play & Switch!');
      setView('replay');
      socketRef.current?.emit('activeAngle', { roomId: targetRoomId, angleId: firstId });
    } finally {
      setDemoLoading(false);
    }
  };

  const handleCopyLink = async () => {
    const url = window.location.origin + window.location.pathname + '?room=' + encodeURIComponent(roomId);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Copy this room link:', url);
    }
  };

  const handleUpload = async (name, file) => {
    if (!roomId) {
      alert('Create or join a room first');
      return false;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('roomId', roomId);
      fd.append(
        'angleId',
        name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'angle-' + Date.now()
      );
      fd.append('name', name);
      fd.append('video', file);
      const r = await apiFetch('/api/upload', { method: 'POST', body: fd, timeoutMs: 120000 });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        alert(err.error || 'Upload failed');
        return false;
      }
      const { angle } = await r.json();
      setAngles((prev) => {
        const idx = prev.findIndex((a) => a.id === angle.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = angle;
          return copy;
        }
        return [...prev, angle];
      });
      setStatusText((angles.length + 1) + ' angles uploaded');
      return true;
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteAngle = async (angleId) => {
    if (!roomId) return;
    const r = await apiFetch(
      '/api/rooms/' + encodeURIComponent(roomId) + '/angles/' + encodeURIComponent(angleId),
      { method: 'DELETE' }
    );
    if (r.ok) {
      const data = await r.json();
      setAngles(data.angles || []);
      setActiveAngleId((prev) => (prev === angleId ? data.angles?.[0]?.id || null : prev));
    }
  };

  const handleOpenReplay = () => {
    if (!angles.length) return alert('Upload at least one angle first');
    const firstId = activeAngleId || angles[0].id;
    setActiveAngleId(firstId);
    setView('replay');
    socketRef.current?.emit('activeAngle', { roomId, angleId: firstId });
    setStatusText(angles.length + ' angle' + (angles.length === 1 ? '' : 's') + ' uploaded');
  };

  const handleSelectAngle = useCallback(
    (id, opts = {}) => {
      const to = angles.find((a) => a.id === id);
      if (!to) return;
      setActiveAngleId(id);
      socketRef.current?.emit('activeAngle', { roomId, angleId: id });
      const prefix = opts.fromHostFollow ? 'Following host: ' : 'Now watching ';
      setStatusText(prefix + to.name);
    },
    [angles, roomId]
  );

  const saveBatchOffsets = async (updates) => {
    const r = await apiFetch('/api/rooms/' + encodeURIComponent(roomId) + '/alignment/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates }),
    });
    if (r.ok) {
      const data = await r.json();
      if (data.angles) setAngles(data.angles);
      setCanUndo(Boolean(data.canUndo));
      setCanRedo(Boolean(data.canRedo));
    }
  };

  const handleAutoAlign = async () => {
    if (angles.length < 2) return alert('Upload at least two angles to align');
    autoAligningRef.current = true;
    setAutoAligning(true);
    setAlignChip({ label: 'Aligning…', ok: false });
    try {
      lastAnalysesRef.current.clear();
      const ref = angles[0];
      const refAnalysis = await analyzeAudioUrl(ref.file);
      if (!refAnalysis) throw new Error('No clear onset in the reference clip');
      lastAnalysesRef.current.set(ref.id, refAnalysis);

      const updates = [{
        angleId: ref.id,
        offsetMs: 0,
        confidence: refAnalysis.confidence,
        alignSource: 'audio',
        precisionMs: refAnalysis.precisionMs,
      }];
      const failed = [];
      for (const a of angles.slice(1)) {
        const analysis = await analyzeAudioUrl(a.file).catch(() => null);
        if (!analysis) {
          failed.push(a.name);
          continue;
        }
        lastAnalysesRef.current.set(a.id, analysis);
        updates.push({
          angleId: a.id,
          offsetMs: refAnalysis.onsetMs - analysis.onsetMs,
          confidence: Math.min(refAnalysis.confidence, analysis.confidence),
          alignSource: 'audio',
          precisionMs: Math.max(refAnalysis.precisionMs || 6, analysis.precisionMs || 6),
        });
      }
      await saveBatchOffsets(updates);
      setAnchors((refAnalysis.anchors || []).map((anc, i) => ({ ...anc, selected: i === 0 })));
      setAlignChip({ label: failed.length ? 'Partly aligned' : 'Aligned (audio)', ok: true });
      setStatusText(
        failed.length
          ? 'Could not confidently align: ' + failed.join(', ') + ' — try Flash align or Manual'
          : 'Auto-aligned on shared audio onset'
      );
    } catch (err) {
      setAlignChip({ label: 'Alignment failed', ok: false });
      alert('Auto-alignment failed: ' + err.message + '. Try Flash align or Manual alignment.');
    } finally {
      autoAligningRef.current = false;
      setAutoAligning(false);
    }
  };

  const handleSelectAnchor = async (idx) => {
    const ref = angles[0];
    const anc = anchors[idx];
    if (!ref || !anc) return;
    setAnchors((prev) => prev.map((a, i) => ({ ...a, selected: i === idx })));
    const updates = [{ angleId: ref.id, offsetMs: 0, confidence: anc.confidence }];
    for (const a of angles.slice(1)) {
      const tgtAn = lastAnalysesRef.current.get(a.id);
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
    setStatusText(`Aligned using sync anchor Peak #${idx + 1}`);
  };

  const handleFlashAlign = async () => {
    if (angles.length < 2) return alert('Upload at least two angles to align');
    setFlashAligning(true);
    try {
      const ref = angles[0];
      const refHit = await detectVisualFlash(ref.file);
      if (!refHit) throw new Error('No sharp brightness flash found in reference clip');
      const updates = [{
        angleId: ref.id,
        offsetMs: 0,
        confidence: refHit.confidence,
        alignSource: 'flash',
        precisionMs: refHit.precisionMs || 20,
      }];
      const failed = [];
      for (const a of angles.slice(1)) {
        const hit = await detectVisualFlash(a.file).catch(() => null);
        if (!hit) {
          failed.push(a.name);
          continue;
        }
        updates.push({
          angleId: a.id,
          offsetMs: refHit.onsetMs - hit.onsetMs,
          confidence: Math.min(refHit.confidence, hit.confidence),
          alignSource: 'flash',
          precisionMs: Math.max(refHit.precisionMs || 20, hit.precisionMs || 20),
        });
      }
      await saveBatchOffsets(updates);
      setAlignChip({ label: failed.length ? 'Partly aligned' : 'Aligned (flash)', ok: true });
      setStatusText(
        failed.length ? 'Flash not found in: ' + failed.join(', ') : 'Aligned via visual brightness flash'
      );
    } catch (err) {
      alert('Flash alignment failed: ' + err.message);
    } finally {
      setFlashAligning(false);
    }
  };

  const handleUndoRedo = async (kind) => {
    if (!roomId || inFlightRef.current.undo) return;
    inFlightRef.current.undo = true;
    try {
      const r = await apiFetch('/api/rooms/' + encodeURIComponent(roomId) + '/alignment/' + kind, {
        method: 'POST',
      });
      if (r.ok) {
        const data = await r.json();
        if (data.angles) setAngles(data.angles);
        setCanUndo(Boolean(data.canUndo));
        setCanRedo(Boolean(data.canRedo));
        setStatusText(kind === 'undo' ? 'Reverted last alignment change' : 'Reapplied alignment change');
      }
    } finally {
      inFlightRef.current.undo = false;
    }
  };

  const handleSaveOffset = async (angleId, offsetMs, confidence, alignSource) => {
    if (!roomId || !angleId) return;
    const r = await apiFetch(
      '/api/rooms/' + encodeURIComponent(roomId) + '/angles/' + encodeURIComponent(angleId) + '/offset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offsetMs, confidence, ...(alignSource !== undefined ? { alignSource } : {}) }),
      }
    );
    if (r.ok) {
      const data = await r.json();
      setCanUndo(Boolean(data.canUndo));
      setCanRedo(Boolean(data.canRedo));
    }
    socketRef.current?.emit('offsetTune', { roomId, angleId, offsetMs });
  };

  const handleMoveAngle = async (angleId, x, y) => {
    const roundedX = Math.round(x * 10) / 10;
    const roundedY = Math.round(y * 10) / 10;
    const az = computeAzimuth(roundedX, roundedY);
    setAngles((prev) => prev.map((a) => (a.id === angleId ? { ...a, x: roundedX, y: roundedY, azimuth: az } : a)));
    await apiFetch(
      '/api/rooms/' + encodeURIComponent(roomId) + '/angles/' + encodeURIComponent(angleId) + '/position',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x: roundedX, y: roundedY }),
      }
    );
  };

  const handleReorderClockwise = async () => {
    if (angles.length < 2) return;
    const order = [...angles].sort((a, b) => (a.azimuth ?? 0) - (b.azimuth ?? 0)).map((a) => a.id);
    const r = await apiFetch('/api/rooms/' + encodeURIComponent(roomId) + '/angles/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    });
    if (r.ok) {
      const data = await r.json();
      setAngles(data.angles);
      setStatusText('Angles ordered clockwise around the stage');
    }
  };

  const refAngle = angles[0];
  const tgtAngle =
    (activeAngleId && activeAngleId !== refAngle?.id && angles.find((a) => a.id === activeAngleId)) ||
    angles[1];

  return (
    <>
      <CosmicCanvas
        starCount={perf.starCount}
        dustCount={perf.dustCount}
        reducedMotion={perf.reducedMotion}
        enable3DFloaters={perf.enable3DFloaters}
      />

      <div className="relative z-10 max-w-7xl mx-auto px-3 sm:px-5 py-4 flex flex-col gap-4 min-h-screen">
        {/* Top Cosmic Glass Navigation Bar */}
        <header className="glass-panel rounded-2xl px-3.5 sm:px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 grid place-items-center text-white shadow-[0_4px_0_#4c1d95,0_0_20px_rgba(236,72,153,0.45)] shrink-0" aria-hidden="true">
                <Video className="w-5 h-5" />
              </div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight flex items-center gap-2 flex-wrap m-0">
                <span className="bg-gradient-to-r from-white via-indigo-100 to-pink-200 bg-clip-text text-transparent">
                  AngleRoom
                </span>
                <span
                  id="roomBadge"
                  className="font-mono text-xs font-medium text-slate-200 bg-white/5 border border-white/15 px-2.5 py-0.5 rounded-full"
                >
                  {roomId || '—'}
                </span>
                {isHost && (
                  <span
                    id="hostBadge"
                    className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.3)]"
                  >
                    Host
                  </span>
                )}
              </h1>
            </div>
          </div>

          <div id="headerControls" className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
            <input
              type="text"
              id="userNameInput"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              onBlur={() => {
                if (roomId) socketRef.current?.emit('updateName', { roomId, userName: myName() });
              }}
              placeholder="Your name"
              aria-label="Your name"
              className="cosmic-input w-full sm:w-28 min-h-[44px] sm:min-h-0"
            />
            <MagneticButton id="btnCreateRoom" variant="primary" reducedMotion={perf.reducedMotion} onClick={handleCreateRoom} className="w-full sm:w-auto min-h-[44px] sm:min-h-0 !px-3">
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>New Room</span>
            </MagneticButton>
            <input
              type="text"
              id="roomIdInput"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value)}
              placeholder="Room ID"
              aria-label="Room ID"
              className="cosmic-input w-full sm:w-24 min-h-[44px] sm:min-h-0"
            />
            <MagneticButton
              id="btnJoinRoom"
              reducedMotion={perf.reducedMotion}
              onClick={() => {
                if (roomInput.trim()) openRoom(roomInput.trim());
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 !px-3"
            >
              Join
            </MagneticButton>
            {roomId && (
              <MagneticButton id="btnCopyLink" reducedMotion={perf.reducedMotion} onClick={handleCopyLink} className="w-full sm:w-auto min-h-[44px] sm:min-h-0 !px-3">
                <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{copied ? 'Copied!' : 'Copy link'}</span>
              </MagneticButton>
            )}
            <MagneticButton id="btnClapSlate" reducedMotion={perf.reducedMotion} onClick={() => setClapOpen(true)} className="w-full sm:w-auto min-h-[44px] sm:min-h-0 !px-3">
              <Zap className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span>Clap Slate</span>
            </MagneticButton>
            <MagneticButton
              id="btnMotionToggle"
              variant="ghost"
              reducedMotion={perf.reducedMotion}
              aria-pressed={perf.reducedMotion}
              onClick={perf.toggleReducedMotion}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 !px-3"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-300 shrink-0" aria-hidden="true" />
              <span>{perf.reducedMotion ? '3D Motion: Off' : '3D Motion: On'}</span>
            </MagneticButton>
            <MagneticButton id="btnAccountPrivacy" variant="ghost" reducedMotion={perf.reducedMotion} onClick={() => setAuthOpen(true)} className="w-full sm:w-auto min-h-[44px] sm:min-h-0 !px-3">
              <UserCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
              <span>{user ? user.name : 'Account'}</span>
            </MagneticButton>
          </div>
        </header>

        <main id="mainContent" className="flex-1 flex flex-col gap-4">
          <AnimatePresence mode="wait">
            {view === 'landing' && (
              <motion.div key="landing" exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.22 }}>
                <HeroLanding
                  reducedMotion={perf.reducedMotion}
                  demoLoading={demoLoading}
                  onCreateRoom={handleCreateRoom}
                  onTryDemo={() => handleLoadDemo(null)}
                />
              </motion.div>
            )}

            {view === 'setup' && (
              <Suspense fallback={<SkeletonLoader label="Loading upload studio…" />}>
                <UploadDeck
                  key="setup"
                  angles={angles}
                  uploading={uploading}
                  demoLoading={demoLoading}
                  reducedMotion={perf.reducedMotion}
                  onUpload={handleUpload}
                  onLoadDemo={() => handleLoadDemo(roomId)}
                  onDeleteAngle={handleDeleteAngle}
                  onOpenReplay={handleOpenReplay}
                />
              </Suspense>
            )}

            {view === 'replay' && (
              <Suspense fallback={<SkeletonLoader label="Loading 3D multi-angle replay room…" />}>
                <ReplayStudio
                  key="replay"
                  roomId={roomId}
                  socket={socket}
                  angles={angles}
                  activeAngleId={activeAngleId}
                  hostId={hostId}
                  hostAngleId={hostAngleId}
                  users={users}
                  chat={chat}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  alignChip={alignChip}
                  statusText={statusText}
                  anchors={anchors}
                  reducedMotion={perf.reducedMotion}
                  isHost={isHost}
                  autoAligning={autoAligning}
                  flashAligning={flashAligning}
                  onBackToUpload={() => setView('setup')}
                  onSelectAngle={handleSelectAngle}
                  onAutoAlign={handleAutoAlign}
                  onFlashAlign={handleFlashAlign}
                  onOpenManual={() => {
                    if (angles.length < 2) return alert('Upload at least two angles');
                    setManualOpen(true);
                  }}
                  onUndo={() => handleUndoRedo('undo')}
                  onRedo={() => handleUndoRedo('redo')}
                  onSelectAnchor={handleSelectAnchor}
                  onSaveOffset={handleSaveOffset}
                  onMoveAngle={handleMoveAngle}
                  onReorderClockwise={handleReorderClockwise}
                  onTransferHost={(toSocketId) => socketRef.current?.emit('transferHost', { roomId, toSocketId })}
                  onSendChat={(text) => socketRef.current?.emit('chatMessage', { roomId, user: myName(), text })}
                />
              </Suspense>
            )}
          </AnimatePresence>
        </main>

        {/* Seamless Cosmic Footer */}
        <footer className="border-t border-white/10 px-2 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200 cosmic-text-shadow">
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>AngleRoom · 24h auto-retention · Local filesystem storage · Zero ad trackers</span>
          </div>
          <nav aria-label="Legal and privacy links" className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setLegalState({ open: true, tab: 'privacy' })} className="underline hover:text-white cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => setLegalState({ open: true, tab: 'terms' })} className="underline hover:text-white cursor-pointer">
              Terms of Service
            </button>
            <button type="button" onClick={() => setLegalState({ open: true, tab: 'retention' })} className="underline hover:text-white cursor-pointer">
              Data, Retention &amp; DMCA
            </button>
            <button type="button" onClick={() => setConsentChoice('')} className="underline hover:text-white cursor-pointer">
              Cookie Settings
            </button>
          </nav>
        </footer>
      </div>

      <Suspense fallback={null}>
        {manualOpen && (
          <ManualAlignModal
            open={manualOpen}
            refAngle={refAngle}
            tgtAngle={tgtAngle}
            reducedMotion={perf.reducedMotion}
            onClose={() => setManualOpen(false)}
            onApply={async (offsetMs) => {
              if (!tgtAngle) return;
              await handleSaveOffset(tgtAngle.id, offsetMs, null, 'manual');
              socketRef.current?.emit('alignManual', { roomId, angleId: tgtAngle.id, offsetMs });
              setAlignChip({ label: 'Aligned (manual)', ok: true });
              setManualOpen(false);
              setStatusText('Manually aligned ' + tgtAngle.name + ' (offset ' + Math.round(offsetMs) + ' ms)');
            }}
          />
        )}

        {clapOpen && (
          <ClapSlateModal open={clapOpen} reducedMotion={perf.reducedMotion} onClose={() => setClapOpen(false)} />
        )}

        {legalState.open && (
          <LegalModal
            open={legalState.open}
            tab={legalState.tab}
            reducedMotion={perf.reducedMotion}
            onSelectTab={(tab) => setLegalState({ open: true, tab })}
            onClose={() => setLegalState((s) => ({ ...s, open: false }))}
          />
        )}

        {authOpen && (
          <AuthModal
            open={authOpen}
            user={user}
            reducedMotion={perf.reducedMotion}
            onClose={() => setAuthOpen(false)}
            onAuthChange={(u) => {
              setUser(u);
              if (u && !userName.trim()) setUserName(u.name);
            }}
            onOpenLegal={(tab) => setLegalState({ open: true, tab })}
          />
        )}
      </Suspense>

      <ConsentBanner
        open={!consentChoice}
        reducedMotion={perf.reducedMotion}
        onChoose={chooseConsent}
        onOpenPolicy={() => setLegalState({ open: true, tab: 'privacy' })}
      />
    </>
  );
}
