import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  Play,
  Pause,
  Plus,
  Activity,
  Zap,
  Crosshair,
  Undo2,
  Redo2,
  Send,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  azimuthLabel,
  findAdjacentAngle,
  findAngleByCompass,
  formatTime,
} from '../utils/studioEngine';
import { MagneticButton, TiltCard } from './MotionPrimitives';
import StageOrbital3D from './StageOrbital3D';

gsap.registerPlugin(ScrollTrigger);

export default function ReplayStudio({
  roomId,
  socket,
  angles,
  activeAngleId,
  hostId,
  hostAngleId,
  users,
  chat,
  canUndo,
  canRedo,
  alignChip,
  statusText,
  anchors,
  reducedMotion,
  isHost,
  onBackToUpload,
  onSelectAngle,
  onAutoAlign,
  onFlashAlign,
  onOpenManual,
  onUndo,
  onRedo,
  onSelectAnchor,
  onSaveOffset,
  onMoveAngle,
  onReorderClockwise,
  onTransferHost,
  onSendChat,
  autoAligning,
  flashAligning,
}) {
  const rootRef = useRef(null);
  const mainVideoRef = useRef(null);
  const splitVideoRef = useRef(null);
  const masterAudioRef = useRef(null);
  const offsetSliderRef = useRef(null);
  const gridRefs = useRef({});
  const chatEndRef = useRef(null);
  const applyingRemoteRef = useRef(false);
  const switchTimerRef = useRef(null);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [viewMode, setViewMode] = useState('single'); // 'single' | 'split' | 'grid'
  const [splitAngleId, setSplitAngleId] = useState('');
  const [masterAudioAngleId, setMasterAudioAngleId] = useState('');
  const [followHostCam, setFollowHostCam] = useState(false);
  const [spatialTap, setSpatialTap] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [switchingLabel, setSwitchingLabel] = useState('');
  const [isSwitching, setIsSwitching] = useState(false);

  const [offsetAngleId, setOffsetAngleId] = useState('');
  const [offsetDelta, setOffsetDelta] = useState(0);
  const [offsetBaseMs, setOffsetBaseMs] = useState(0);
  const [tuning, setTuning] = useState(false);
  const [chatText, setChatText] = useState('');

  const angleById = (id) => angles.find((a) => a.id === id);
  const offsetSec = (a) => ((a && a.offsetMs) || 0) / 1000;
  const activeAngle = angleById(activeAngleId);

  useEffect(() => {
    if (reducedMotion || !rootRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.studio-reveal', {
        opacity: 0,
        y: 22,
        duration: 0.55,
        stagger: 0.08,
        ease: 'power3.out',
      });
    }, rootRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  useEffect(() => {
    if (!angles.length) return;
    if (!angleById(offsetAngleId)) {
      const first = angles[0];
      setOffsetAngleId(first.id);
      setOffsetBaseMs(first.offsetMs || 0);
      setOffsetDelta(0);
    } else if (!tuning) {
      const cur = angleById(offsetAngleId);
      setOffsetBaseMs(cur?.offsetMs || 0);
      setOffsetDelta(0);
    }

    if (!angleById(splitAngleId)) {
      const alt = angles.find((a) => a.id !== activeAngleId) || angles[0];
      setSplitAngleId(alt.id);
    }
    if (masterAudioAngleId && !angleById(masterAudioAngleId)) {
      setMasterAudioAngleId('');
    }
  }, [angles, activeAngleId]);

  useEffect(() => {
    if (!tuning && offsetAngleId) {
      const a = angleById(offsetAngleId);
      setOffsetBaseMs(a ? a.offsetMs || 0 : 0);
      setOffsetDelta(0);
    }
  }, [offsetAngleId, angles]);

  useEffect(() => {
    const el = offsetSliderRef.current;
    if (!el) return;
    const onNativeChange = async () => {
      await onSaveOffset(offsetAngleId, offsetBaseMs + Number(el.value));
      setTuning(false);
    };
    el.addEventListener('change', onNativeChange);
    return () => el.removeEventListener('change', onNativeChange);
  }, [offsetAngleId, offsetBaseMs, onSaveOffset]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [chat.length, reducedMotion]);

  const prevAngleRef = useRef(null);
  useEffect(() => {
    const v = mainVideoRef.current;
    const to = angleById(activeAngleId);
    if (!v || !to) return;

    const prevId = prevAngleRef.current;
    const from = prevId ? angleById(prevId) : null;
    const wasPlaying = !v.paused;
    const targetTime = from && prevId !== activeAngleId ? v.currentTime + offsetSec(from) - offsetSec(to) : null;
    prevAngleRef.current = activeAngleId;

    if (from && prevId !== activeAngleId) {
      if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
      setSwitchingLabel(to.name);
      setIsSwitching(true);
      switchTimerRef.current = setTimeout(() => setIsSwitching(false), reducedMotion ? 20 : 520);
    }

    applyingRemoteRef.current = true;
    const guard = setTimeout(() => {
      applyingRemoteRef.current = false;
    }, 1200);
    const finishGuard = () => {
      clearTimeout(guard);
      setTimeout(() => {
        applyingRemoteRef.current = false;
      }, 120);
    };

    v.muted = Boolean(masterAudioAngleId);
    v.src = to.file;
    v.playbackRate = playbackRate;
    v.onloadedmetadata = () => {
      setDuration(v.duration || 0);
      if (targetTime != null) {
        const clamped = Math.max(0, Math.min(targetTime, v.duration || targetTime));
        v.addEventListener('seeked', finishGuard, { once: true });
        v.currentTime = clamped;
      } else {
        finishGuard();
      }
      if (wasPlaying) v.play().catch(() => {});
    };
  }, [activeAngleId]);

  useEffect(() => {
    const v = mainVideoRef.current;
    const ma = masterAudioRef.current;
    if (!v || !ma) return;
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
    ma.playbackRate = playbackRate;
    ma.onloadedmetadata = () => {
      const target = v.currentTime + offsetSec(activeAngle) - offsetSec(locked);
      ma.currentTime = Math.max(0, Math.min(target, ma.duration || target));
      if (!v.paused) ma.play().catch(() => {});
    };
  }, [masterAudioAngleId]);

  useEffect(() => {
    if (mainVideoRef.current) mainVideoRef.current.playbackRate = playbackRate;
    if (splitVideoRef.current) splitVideoRef.current.playbackRate = playbackRate;
    if (masterAudioRef.current) masterAudioRef.current.playbackRate = playbackRate;
    Object.values(gridRefs.current).forEach((gv) => {
      if (gv) gv.playbackRate = playbackRate;
    });
  }, [playbackRate]);

  const syncElementToMain = (elem, targetAngle, forceSeek) => {
    const main = mainVideoRef.current;
    if (!elem || !main || !targetAngle || !activeAngle || elem.readyState < 1) return;
    const desired = main.currentTime + offsetSec(activeAngle) - offsetSec(targetAngle);
    const clamped = Math.max(0, Math.min(desired, elem.duration || desired));
    if (forceSeek || Math.abs(elem.currentTime - clamped) > 0.25) {
      elem.currentTime = clamped;
    }
  };

  const syncSecondaryViews = (forceSeek = false) => {
    if (viewMode === 'split') {
      syncElementToMain(splitVideoRef.current, angleById(splitAngleId), forceSeek);
    }
    if (viewMode === 'grid') {
      angles.slice(0, 4).forEach((a) => {
        syncElementToMain(gridRefs.current[a.id], a, forceSeek);
      });
    }
    if (masterAudioAngleId) {
      syncElementToMain(masterAudioRef.current, angleById(masterAudioAngleId), forceSeek);
    }
  };

  const syncSecondaryPlayState = (playing) => {
    if (viewMode === 'split' && splitVideoRef.current) {
      playing ? splitVideoRef.current.play().catch(() => {}) : splitVideoRef.current.pause();
    }
    if (viewMode === 'grid') {
      Object.values(gridRefs.current).forEach((gv) => {
        if (gv) playing ? gv.play().catch(() => {}) : gv.pause();
      });
    }
    if (masterAudioAngleId && masterAudioRef.current) {
      playing ? masterAudioRef.current.play().catch(() => {}) : masterAudioRef.current.pause();
    }
  };

  useEffect(() => {
    if (!socket) return;
    const handleRemote = (kind) => ({ angleId, currentTime: remoteTime }) => {
      const v = mainVideoRef.current;
      if (!v || !angles.length || !activeAngleId) return;
      const mine = remoteTime + offsetSec(angleById(angleId)) - offsetSec(angleById(activeAngleId));
      applyingRemoteRef.current = true;
      if (Math.abs(v.currentTime - mine) > 0.35 || kind === 'seek') {
        v.currentTime = Math.max(0, Math.min(mine, v.duration || mine));
      }
      if (kind === 'play') v.play().catch(() => {});
      if (kind === 'pause') v.pause();
      setTimeout(() => {
        applyingRemoteRef.current = false;
      }, 350);
    };

    const onPlay = handleRemote('play');
    const onPause = handleRemote('pause');
    const onSeek = handleRemote('seek');
    const onHostCam = ({ angleId }) => {
      if (followHostCam && !isHost && angleId && angleById(angleId)) {
        onSelectAngle(angleId, { fromHostFollow: true });
      }
    };

    socket.on('remotePlay', onPlay);
    socket.on('remotePause', onPause);
    socket.on('remoteSeek', onSeek);
    socket.on('hostAngleChanged', onHostCam);
    return () => {
      socket.off('remotePlay', onPlay);
      socket.off('remotePause', onPause);
      socket.off('remoteSeek', onSeek);
      socket.off('hostAngleChanged', onHostCam);
    };
  }, [socket, angles, activeAngleId, followHostCam, isHost]);

  useEffect(() => {
    const onKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      if (document.querySelector('[role="dialog"][data-open="true"]')) return;
      const v = mainVideoRef.current;
      if (!v) return;
      if (e.code === 'Space') {
        e.preventDefault();
        v.paused ? v.play().catch(() => {}) : v.pause();
      }
      const n = Number(e.key);
      if (n >= 1 && n <= 9 && angles[n - 1]) {
        onSelectAngle(angles[n - 1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [angles, onSelectAngle]);

  const emitSync = (type) => {
    if (applyingRemoteRef.current || !isHost || !roomId || !mainVideoRef.current) return;
    socket.emit(type, {
      roomId,
      angleId: activeAngleId,
      currentTime: mainVideoRef.current.currentTime,
    });
  };

  // Honest Sync Health: distinguishes detection signal strength from offset precision
  const syncHealth = (() => {
    if (angles.length < 2) {
      return { label: 'Sync: Add ≥2 angles', cls: 'bg-white/5 border-white/15 text-slate-300' };
    }
    const sources = new Set(angles.map((a) => a.alignSource).filter(Boolean));
    const confs = angles.map((a) => a.confidence).filter((c) => typeof c === 'number');
    const precs = angles.map((a) => a.precisionMs).filter((p) => typeof p === 'number');
    const maxPrec = precs.length ? Math.max(...precs) : null;

    if (!confs.length) {
      const any = angles.some((a) => Math.abs(a.offsetMs || 0) > 0);
      return {
        label: any ? 'Manual Sync (User-Marked)' : 'Step 2: Click Auto-align',
        cls: any ? 'bg-indigo-500/15 border-indigo-400/50 text-indigo-200' : 'bg-amber-500/15 border-amber-400/50 text-amber-200',
      };
    }

    const minSignal = Math.min(...confs);
    const methodLabel = sources.has('flash') ? 'Flash' : 'Audio';
    const precText = maxPrec ? ` · ±${maxPrec} ms res` : '';
    if (minSignal >= 75) {
      return {
        label: `${methodLabel} Signal ${minSignal}%${precText}`,
        cls: 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200',
      };
    }
    return {
      label: `Weak ${methodLabel} Signal (${minSignal}%)${precText} — verify manually`,
      cls: 'bg-amber-500/15 border-amber-400/50 text-amber-200',
    };
  })();

  const activeIdx = Math.max(0, angles.findIndex((a) => a.id === activeAngleId));
  const splitAngle = angleById(splitAngleId);
  const alignedDone = alignChip.ok;

  return (
    <motion.section
      id="roomPanel"
      ref={rootRef}
      initial={reducedMotion ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="glass-panel rounded-2xl p-4 md:p-5 flex flex-col gap-4"
    >
      {/* Guided Stepper + Primary Action Bar */}
      <div className="studio-reveal flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold mr-1">
            <span className="rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 px-2.5 py-0.5">1. Upload ✓</span>
            <span className="text-slate-400">→</span>
            <span className={`rounded-full border px-2.5 py-0.5 ${alignedDone ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200' : 'bg-pink-500/25 border-pink-400/60 text-pink-200'}`}>
              2. Align {alignedDone ? '✓' : ''}
            </span>
            <span className="text-slate-400">→</span>
            <span className={`rounded-full border px-2.5 py-0.5 ${alignedDone ? 'bg-pink-500/25 border-pink-400/60 text-pink-200' : 'bg-white/5 border-white/10 text-slate-300'}`}>
              3. Play
            </span>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-indigo-950/35 backdrop-blur-md px-3 py-1.5 text-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            <span id="status" className="text-slate-100">{statusText}</span>
          </div>

          <span id="syncHealthBadge" className={`rounded-full border px-3 py-1 text-xs font-semibold ${syncHealth.cls}`}>
            {syncHealth.label}
          </span>
        </div>

        {/* Core Controls First; Advanced Controls behind toggle */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <MagneticButton id="btnBackToUpload" reducedMotion={reducedMotion} onClick={onBackToUpload} className="min-h-[42px] sm:min-h-0 !px-2.5 !py-1.5 !text-xs">
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Add angle</span>
          </MagneticButton>
          <MagneticButton
            id="btnAutoAlign"
            variant="primary"
            disabled={autoAligning}
            reducedMotion={reducedMotion}
            onClick={onAutoAlign}
            className="min-h-[42px] sm:min-h-0 !px-3 !py-1.5 !text-xs"
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>{autoAligning ? 'Detecting…' : 'Auto-align'}</span>
          </MagneticButton>
          <MagneticButton id="btnManualAlign" reducedMotion={reducedMotion} onClick={onOpenManual} className="min-h-[42px] sm:min-h-0 !px-2.5 !py-1.5 !text-xs">
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span>Manual align</span>
          </MagneticButton>
          <MagneticButton
            id="btnToggleAdvanced"
            active={showAdvanced}
            aria-expanded={showAdvanced}
            reducedMotion={reducedMotion}
            onClick={() => setShowAdvanced((v) => !v)}
            className="min-h-[42px] sm:min-h-0 !px-2.5 !py-1.5 !text-xs"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{showAdvanced ? 'Hide Advanced' : 'Advanced'}</span>
          </MagneticButton>
          <span
            id="alignChip"
            className={`col-span-2 sm:col-span-1 text-center rounded-full border px-3 py-1.5 sm:py-1 text-xs font-semibold ${
              alignChip.ok
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            {alignChip.label}
          </span>
        </div>
      </div>

      {/* Advanced Alignment Tools (hidden until toggled) */}
      {showAdvanced && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/12 bg-indigo-950/30 backdrop-blur-md px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <MagneticButton
              id="btnFlashAlign"
              disabled={flashAligning}
              reducedMotion={reducedMotion}
              onClick={onFlashAlign}
              className="!px-2.5 !py-1.5 !text-xs"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{flashAligning ? 'Scanning…' : 'Flash align (±20ms)'}</span>
            </MagneticButton>
            <MagneticButton id="btnUndoAlign" disabled={!canUndo} reducedMotion={reducedMotion} onClick={onUndo} className="!px-2.5 !py-1.5 !text-xs">
              <Undo2 className="w-3.5 h-3.5 shrink-0" />
              <span>Undo</span>
            </MagneticButton>
            <MagneticButton id="btnRedoAlign" disabled={!canRedo} reducedMotion={reducedMotion} onClick={onRedo} className="!px-2.5 !py-1.5 !text-xs">
              <Redo2 className="w-3.5 h-3.5 shrink-0" />
              <span>Redo</span>
            </MagneticButton>
          </div>

          {anchors.length > 1 && (
            <div id="anchorBar" className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-300">Sync anchors:</span>
              <div id="anchorPills" className="flex flex-wrap gap-1.5">
                {anchors.map((anc, idx) => (
                  <MagneticButton
                    key={idx}
                    active={anc.selected}
                    reducedMotion={reducedMotion}
                    onClick={() => onSelectAnchor(idx)}
                    className="!px-2.5 !py-1 !text-xs"
                  >
                    Peak #{idx + 1} @ {formatTime(anc.onsetMs / 1000)} ({anc.confidence}%)
                  </MagneticButton>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Stage Grid */}
      <div className="studio-reveal grid grid-cols-1 lg:grid-cols-[1fr_310px] gap-4 items-start">
        {/* Left Player Column */}
        <div className="flex flex-col gap-2.5 min-w-0">
          {showAdvanced && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
              <div className="grid grid-cols-3 sm:flex gap-1.5 w-full sm:w-auto" role="group" aria-label="Player layout mode">
                <MagneticButton id="btnModeSingle" active={viewMode === 'single'} reducedMotion={reducedMotion} onClick={() => setViewMode('single')} className="min-h-[40px] sm:min-h-0 !px-2 !py-1 !text-xs">
                  Single
                </MagneticButton>
                <MagneticButton id="btnModeSplit" active={viewMode === 'split'} reducedMotion={reducedMotion} onClick={() => setViewMode('split')} className="min-h-[40px] sm:min-h-0 !px-2 !py-1 !text-xs">
                  Split
                </MagneticButton>
                <MagneticButton id="btnModeGrid" active={viewMode === 'grid'} reducedMotion={reducedMotion} onClick={() => setViewMode('grid')} className="min-h-[40px] sm:min-h-0 !px-2 !py-1 !text-xs">
                  Grid
                </MagneticButton>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {viewMode === 'split' && (
                  <div className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                    <label htmlFor="splitAngleSelect">Compare:</label>
                    <select
                      id="splitAngleSelect"
                      value={splitAngleId}
                      onChange={(e) => setSplitAngleId(e.target.value)}
                      className="cosmic-input !py-1.5 !px-2 text-xs min-h-[38px] sm:min-h-0"
                    >
                      {angles.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                  <label htmlFor="masterAudioSelect">Audio Lock:</label>
                  <select
                    id="masterAudioSelect"
                    value={masterAudioAngleId}
                    onChange={(e) => setMasterAudioAngleId(e.target.value)}
                    className="cosmic-input !py-1.5 !px-2 text-xs min-h-[38px] sm:min-h-0"
                  >
                    <option value="">Active video</option>
                    {angles.map((a) => (
                      <option key={a.id} value={a.id}>Lock: {a.name}</option>
                    ))}
                  </select>
                </div>

                <MagneticButton
                  id="btnFollowHostCam"
                  active={followHostCam}
                  reducedMotion={reducedMotion}
                  onClick={() => {
                    const next = !followHostCam;
                    setFollowHostCam(next);
                    if (next && !isHost && hostAngleId && angleById(hostAngleId)) {
                      onSelectAngle(hostAngleId, { fromHostFollow: true });
                    }
                  }}
                  className="!px-2.5 !py-1 !text-xs"
                >
                  {followHostCam ? 'Follow Host Cam: On' : 'Follow Host Cam: Off'}
                </MagneticButton>

                <MagneticButton
                  id="btnSpatialClick"
                  active={spatialTap}
                  reducedMotion={reducedMotion}
                  onClick={() => setSpatialTap((v) => !v)}
                  className="!px-2.5 !py-1 !text-xs"
                >
                  {spatialTap ? 'Spatial Tap: On' : 'Spatial Tap: Off'}
                </MagneticButton>
              </div>
            </div>
          )}

          <div id="playerWrap" className="glass-inset rounded-2xl overflow-hidden border border-white/15 shadow-[0_24px_60px_rgba(2,4,16,0.55)]">
            <div
              id="videoViewport"
              className={`relative bg-black/50 ${
                viewMode === 'split' ? 'grid grid-cols-1 md:grid-cols-2 gap-1 bg-indigo-950/20' : ''
              }`}
            >
              {/* Primary Pane */}
              <div className={`relative min-w-0 bg-black ${viewMode === 'grid' ? 'hidden' : 'block'}`}>
                <video
                  id="mainVideo"
                  ref={mainVideoRef}
                  preload="metadata"
                  playsInline
                  onTimeUpdate={() => {
                    const v = mainVideoRef.current;
                    if (!v) return;
                    setCurrentTime(v.currentTime || 0);
                    setDuration(v.duration || 0);
                    syncSecondaryViews(false);
                  }}
                  onPlay={() => {
                    setIsPlaying(true);
                    syncSecondaryPlayState(true);
                    emitSync('syncPlay');
                  }}
                  onPause={() => {
                    setIsPlaying(false);
                    syncSecondaryPlayState(false);
                    emitSync('syncPause');
                  }}
                  onSeeked={() => {
                    syncSecondaryViews(true);
                    emitSync('syncSeek');
                  }}
                  className={`w-full max-h-[65vh] block bg-black object-contain transition-all duration-200 ${
                    isSwitching && !reducedMotion ? 'opacity-60 scale-[0.985]' : 'opacity-100 scale-100'
                  }`}
                />

                {spatialTap && viewMode === 'single' && (
                  <>
                    <button
                      type="button"
                      id="spatialLeftHotspot"
                      aria-label="Switch to camera on the left"
                      onClick={() => {
                        const next = findAdjacentAngle(angles, activeAngleId, 'left');
                        if (next) onSelectAngle(next.id);
                      }}
                      className="absolute inset-y-0 left-0 w-[18%] bg-transparent hover:bg-gradient-to-r hover:from-slate-950/70 hover:to-transparent text-white/55 sm:text-transparent hover:text-white text-xs font-bold flex items-center justify-start pl-2 sm:justify-center sm:pl-0 cursor-pointer transition z-10"
                    >
                      <span className="sm:hidden">◀</span>
                      <span className="hidden sm:inline">◀ Left Cam</span>
                    </button>
                    <button
                      type="button"
                      id="spatialRightHotspot"
                      aria-label="Switch to camera on the right"
                      onClick={() => {
                        const next = findAdjacentAngle(angles, activeAngleId, 'right');
                        if (next) onSelectAngle(next.id);
                      }}
                      className="absolute inset-y-0 right-0 w-[18%] bg-transparent hover:bg-gradient-to-l hover:from-slate-950/70 hover:to-transparent text-white/55 sm:text-transparent hover:text-white text-xs font-bold flex items-center justify-end pr-2 sm:justify-center sm:pr-0 cursor-pointer transition z-10"
                    >
                      <span className="sm:hidden">▶</span>
                      <span className="hidden sm:inline">Right Cam ▶</span>
                    </button>
                  </>
                )}

                <AnimatePresence>
                  {isSwitching && (
                    <motion.div
                      id="switchHud"
                      initial={{ opacity: 0, x: -10, scale: 0.94 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0 }}
                      className="absolute top-3.5 left-3.5 rounded-xl border border-pink-400/60 bg-slate-950/85 px-3 py-1.5 backdrop-blur-md pointer-events-none z-20"
                    >
                      <div className="font-mono text-[10px] tracking-widest text-pink-400">SWITCHING CAMERA</div>
                      <div id="switchHudName" className="font-display text-sm font-bold text-white">
                        {switchingLabel}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Split Pane */}
              {viewMode === 'split' && (
                <div id="splitPane" className="relative min-w-0 bg-black">
                  <video
                    id="splitVideo"
                    ref={splitVideoRef}
                    src={splitAngle?.file}
                    muted
                    preload="metadata"
                    playsInline
                    onLoadedMetadata={() => syncSecondaryViews(true)}
                    className="w-full h-full max-h-[34vh] md:max-h-[65vh] object-contain block bg-black"
                  />
                  <span id="splitPaneLabel" className="absolute bottom-2 left-2 rounded-md border border-white/20 bg-slate-950/80 px-2 py-0.5 text-xs font-semibold text-white">
                    {splitAngle?.name || 'Compare'}
                  </span>
                </div>
              )}

              {/* Grid Mode */}
              {viewMode === 'grid' && (
                <div id="gridStage" className="grid grid-cols-2 gap-1.5 p-1.5 bg-indigo-950/25 backdrop-blur-md">
                  {angles.slice(0, 4).map((a, i) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectAngle(a.id)}
                      className={`grid-tile relative aspect-video rounded-xl overflow-hidden border-2 cursor-pointer transition ${
                        a.id === activeAngleId
                          ? 'border-pink-400 shadow-[0_0_16px_rgba(236,72,153,0.45)]'
                          : 'border-white/10 hover:border-indigo-400/50'
                      }`}
                    >
                      <video
                        ref={(elRef) => {
                          gridRefs.current[a.id] = elRef;
                        }}
                        src={a.file}
                        muted
                        preload="metadata"
                        playsInline
                        onLoadedMetadata={() => syncSecondaryViews(true)}
                        className="w-full h-full object-cover block"
                      />
                      <span className="absolute bottom-2 left-2 rounded-md border border-white/20 bg-slate-950/80 px-2 py-0.5 text-xs font-semibold text-white">
                        {i + 1}. {a.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <audio id="masterAudioEl" ref={masterAudioRef} preload="metadata" className="hidden" />

            {/* Transport Controls */}
            <div className="bg-indigo-950/30 backdrop-blur-md border-t border-white/12 px-3.5 py-3 flex flex-col gap-2.5">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                <MagneticButton
                  id="btnPlayPause"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  reducedMotion={reducedMotion}
                  onClick={() => {
                    const v = mainVideoRef.current;
                    if (!v) return;
                    v.paused ? v.play().catch(() => {}) : v.pause();
                  }}
                  className="!min-w-[44px] !min-h-[40px] !px-3"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </MagneticButton>

                <input
                  type="range"
                  id="seekBar"
                  min="0"
                  max="100"
                  step="0.1"
                  value={duration ? (currentTime / duration) * 100 : 0}
                  aria-label="Seek timeline"
                  onChange={(e) => {
                    const v = mainVideoRef.current;
                    if (v && v.duration) {
                      v.currentTime = (v.duration * Number(e.target.value)) / 100;
                    }
                  }}
                  className="order-3 sm:order-none w-full sm:flex-1 h-2 cursor-pointer"
                />

                <span id="timeDisplay" className="font-mono text-xs text-slate-300 min-w-[92px] text-right ml-auto sm:ml-0 whitespace-nowrap">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>

                {showAdvanced && (
                  <select
                    id="playbackRateSelect"
                    value={playbackRate}
                    aria-label="Playback speed"
                    onChange={(e) => setPlaybackRate(Number(e.target.value))}
                    className="cosmic-input !py-1 !px-2 text-xs"
                  >
                    <option value={0.5}>0.5x</option>
                    <option value={1}>1.0x</option>
                    <option value={1.5}>1.5x</option>
                    <option value={2}>2.0x</option>
                  </select>
                )}
              </div>

              {/* 3D Curved Thumbnail Carousel */}
              <div id="angleThumbnails" className="carousel-3d flex gap-2 overflow-x-auto py-1.5 px-1" role="group" aria-label="Quick 3D camera switcher">
                {angles.map((a, i) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onSelectAngle(a.id)}
                    aria-label={`Switch to ${a.name}`}
                    aria-pressed={a.id === activeAngleId}
                    style={{ '--rel': i - activeIdx }}
                    className={`angle-thumb-btn flex-none w-20 h-11 rounded-lg overflow-hidden border-2 bg-black cursor-pointer ${
                      a.id === activeAngleId
                        ? 'active border-pink-400 opacity-100 shadow-[0_0_16px_rgba(236,72,153,0.5)]'
                        : 'border-white/15 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <video src={`${a.file}#t=0.1`} muted preload="metadata" aria-hidden="true" className="w-full h-full object-cover pointer-events-none" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Console Column */}
        <aside id="angleList" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-3 items-start">
          {/* Angle Cards (always visible!) */}
          <div className={`glass-panel rounded-2xl p-3.5 flex flex-col gap-2.5 ${!showAdvanced ? 'md:col-span-2 lg:col-span-1' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-200 m-0">
                Switch angle <span className="text-xs text-slate-300 font-normal">(keys 1–9 · Space play)</span>
              </h3>
              {showAdvanced && (
                <MagneticButton id="btnOrderClockwise" reducedMotion={reducedMotion} onClick={onReorderClockwise} className="!px-2.5 !py-1 !text-xs">
                  Clockwise
                </MagneticButton>
              )}
            </div>

            <div id="angleCards" className="flex flex-col gap-2">
              {angles.map((a, i) => {
                const az = showAdvanced && typeof a.azimuth === 'number' ? ` · ${azimuthLabel(a.azimuth)} ${a.azimuth}°` : '';
                const srcLabel = a.alignSource === 'flash' ? 'Flash' : a.alignSource === 'audio' ? 'Audio' : '';
                const sig = a.confidence != null ? ` · ${srcLabel ? srcLabel + ' ' : ''}${Math.round(a.confidence)}%` : '';
                const prec = a.precisionMs ? ` · ±${a.precisionMs}ms` : '';
                return (
                  <TiltCard
                    key={a.id}
                    asButton
                    active={a.id === activeAngleId}
                    reducedMotion={reducedMotion}
                    onClick={() => onSelectAngle(a.id)}
                    aria-pressed={a.id === activeAngleId}
                    className="angle-card w-full text-left flex items-center gap-2.5 p-2.5 cursor-pointer"
                  >
                    <div className="w-13 h-8 rounded-md overflow-hidden bg-black border border-white/15 shrink-0">
                      <video src={`${a.file}#t=0.1`} muted preload="metadata" aria-hidden="true" className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="name text-sm font-semibold text-slate-100 truncate">
                        {i + 1}. {a.name}
                      </div>
                      <div className="offset font-mono text-[11px] text-slate-300 mt-0.5 truncate">
                        offset {Math.round(a.offsetMs || 0)} ms{sig}{prec}{az}
                      </div>
                    </div>
                  </TiltCard>
                );
              })}
            </div>
          </div>

          {/* Advanced Stage & Offset Console (hidden behind toggle for clean first run) */}
          {showAdvanced && (
            <>
              <StageOrbital3D
                angles={angles}
                activeAngleId={activeAngleId}
                hostAngleId={hostAngleId}
                reducedMotion={reducedMotion}
                onSelectAngle={onSelectAngle}
                onMoveAngle={onMoveAngle}
                onCompassJump={(az) => {
                  const match = findAngleByCompass(angles, az);
                  if (match) onSelectAngle(match.id);
                }}
              />

              <div className="glass-panel rounded-2xl p-3.5 flex flex-col gap-2.5 md:col-span-2 lg:col-span-1">
                <h3 className="text-sm font-semibold text-slate-200 m-0">Offset fine-tuning</h3>
                <label htmlFor="offsetAngleSelect" className="text-xs font-semibold text-slate-300">
                  Angle
                </label>
                <select
                  id="offsetAngleSelect"
                  value={offsetAngleId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setOffsetAngleId(nextId);
                    const a = angleById(nextId);
                    setOffsetBaseMs(a ? a.offsetMs || 0 : 0);
                    setOffsetDelta(0);
                  }}
                  className="cosmic-input w-full"
                >
                  {angles.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>

                <input
                  ref={offsetSliderRef}
                  type="range"
                  id="offsetSlider"
                  min="-2000"
                  max="2000"
                  step="10"
                  value={offsetDelta}
                  aria-label="Offset in milliseconds"
                  onChange={(e) => {
                    setTuning(true);
                    setOffsetDelta(Number(e.target.value));
                  }}
                  onMouseUp={async () => {
                    if (!tuning) return;
                    await onSaveOffset(offsetAngleId, offsetBaseMs + offsetDelta);
                    setTuning(false);
                  }}
                  onTouchEnd={async () => {
                    if (!tuning) return;
                    await onSaveOffset(offsetAngleId, offsetBaseMs + offsetDelta);
                    setTuning(false);
                  }}
                  onKeyUp={async () => {
                    if (!tuning) return;
                    await onSaveOffset(offsetAngleId, offsetBaseMs + offsetDelta);
                    setTuning(false);
                  }}
                  className="w-full cursor-pointer"
                />

                <div className="flex items-center justify-between">
                  <span id="offsetValue" className="font-mono text-xs text-slate-200">
                    {Math.round(offsetBaseMs + offsetDelta)} ms
                  </span>
                  <MagneticButton
                    id="btnResetOffset"
                    reducedMotion={reducedMotion}
                    onClick={async () => {
                      setOffsetBaseMs(0);
                      setOffsetDelta(0);
                      await onSaveOffset(offsetAngleId, 0);
                    }}
                    className="!px-2.5 !py-1 !text-xs"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </MagneticButton>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Social Deck: Presence + Chat */}
      <div className="studio-reveal grid grid-cols-1 md:grid-cols-[310px_1fr] gap-4 items-start">
        <div className="glass-panel rounded-2xl p-3.5">
          <h3 className="text-sm font-semibold text-slate-200 mb-2.5">Who&apos;s here</h3>
          <div id="presenceList" className="flex flex-col gap-2 text-sm">
            {users.map((u) => {
              const watching = angleById(u.activeAngleId);
              return (
                <div
                  key={u.id}
                  className="presence-user flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-indigo-950/28 backdrop-blur-md px-3 py-2"
                >
                  <span className="text-slate-100 truncate">
                    {u.name}
                    {u.id === hostId ? ' (host)' : ''}
                    {u.id === socket?.id ? ' — you' : ''}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="watching font-mono text-xs text-slate-300">
                      {watching ? watching.name : ''}
                    </span>
                    {isHost && u.id !== socket?.id && (
                      <MagneticButton
                        reducedMotion={reducedMotion}
                        onClick={() => onTransferHost(u.id)}
                        className="!px-2 !py-1 !text-[11px]"
                      >
                        Make host
                      </MagneticButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-3.5">
          <h3 className="text-sm font-semibold text-slate-200 mb-2.5">Room chat</h3>
          <div
            id="chatMessages"
            aria-live="polite"
            className="h-44 overflow-y-auto flex flex-col gap-1.5 mb-2.5 p-2.5 rounded-xl border border-white/12 bg-indigo-950/25 backdrop-blur-md text-sm"
          >
            {chat.map((m, idx) => (
              <div key={idx} className="chat-msg leading-snug">
                <span className="who text-pink-400 font-semibold">{m.user}: </span>
                <span className="text-slate-200">{m.text}</span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatText.trim()) return;
              onSendChat(chatText.trim());
              setChatText('');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              id="chatInput"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Message the room…"
              aria-label="Message the room"
              className="cosmic-input flex-1"
            />
            <MagneticButton id="btnSendChat" type="submit" variant="primary" reducedMotion={reducedMotion}>
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </MagneticButton>
          </form>
        </div>
      </div>
    </motion.section>
  );
}
