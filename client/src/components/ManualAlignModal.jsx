import React, { useEffect, useRef, useState } from 'react';
import { analyzeAudioUrl, drawWaveform, formatTime } from '../utils/studioEngine';
import { CosmicModal, MagneticButton } from './MotionPrimitives';

export default function ManualAlignModal({
  open,
  refAngle,
  tgtAngle,
  reducedMotion,
  onClose,
  onApply,
}) {
  const refVideoRef = useRef(null);
  const tgtVideoRef = useRef(null);
  const refCanvasRef = useRef(null);
  const tgtCanvasRef = useRef(null);
  const wfRef = useRef({ ref: null, tgt: null, refWin: null, tgtWin: null });

  const [zoom, setZoom] = useState(1);
  const [marks, setMarks] = useState({ ref: null, tgt: null });

  const redraw = () => {
    const rv = refVideoRef.current;
    const tv = tgtVideoRef.current;
    wfRef.current.refWin = drawWaveform(
      refCanvasRef.current,
      wfRef.current.ref,
      rv?.currentTime || 0,
      rv?.duration || 0,
      marks.ref,
      zoom
    );
    wfRef.current.tgtWin = drawWaveform(
      tgtCanvasRef.current,
      wfRef.current.tgt,
      tv?.currentTime || 0,
      tv?.duration || 0,
      marks.tgt,
      zoom
    );
  };

  useEffect(() => {
    if (!open || !refAngle || !tgtAngle) return;
    setMarks({ ref: null, tgt: null });
    wfRef.current = { ref: null, tgt: null, refWin: null, tgtWin: null };
    let cancelled = false;
    redraw();

    Promise.all([
      analyzeAudioUrl(refAngle.file).catch(() => null),
      analyzeAudioUrl(tgtAngle.file).catch(() => null),
    ]).then(([rAn, tAn]) => {
      if (cancelled) return;
      wfRef.current.ref = rAn;
      wfRef.current.tgt = tAn;
      redraw();
    });

    return () => {
      cancelled = true;
    };
  }, [open, refAngle?.id, tgtAngle?.id]);

  useEffect(() => {
    if (open) redraw();
  }, [zoom, marks.ref, marks.tgt, open]);

  const handleCanvasClick = (e, which) => {
    const canvas = which === 'ref' ? refCanvasRef.current : tgtCanvasRef.current;
    const video = which === 'ref' ? refVideoRef.current : tgtVideoRef.current;
    if (!canvas || !video) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const win = wfRef.current[which + 'Win'];
    const dur = video.duration || wfRef.current[which]?.durationSec || 0;
    if (!dur) return;
    const t = win ? win.winStart + ratio * win.span : ratio * dur;
    video.currentTime = Math.max(0, Math.min(t, dur));
    redraw();
  };

  const togglePlay = (video) => {
    if (!video) return;
    video.paused ? video.play().catch(() => {}) : video.pause();
  };

  const mark = (which) => {
    const video = which === 'ref' ? refVideoRef.current : tgtVideoRef.current;
    if (!video) return;
    setMarks((prev) => ({ ...prev, [which]: video.currentTime }));
  };

  return (
    <CosmicModal open={open} onClose={onClose} id="manualAlignDialog" title="Manual and Dual-Waveform Alignment">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-lg font-bold text-white m-0">Manual &amp; Dual-Waveform Alignment</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Play or click on either waveform to jump to the same moment, then press <b>Mark this moment</b> on both.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="waveformZoom" className="text-xs text-slate-400">
            Zoom:
          </label>
          <select
            id="waveformZoom"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="cosmic-input !py-1 !px-2 text-xs"
          >
            <option value={1}>1x (Full)</option>
            <option value={4}>4x</option>
            <option value={16}>16x (Fine)</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-slate-300">
            Reference angle: <span id="refAngleName" className="text-pink-300">{refAngle?.name}</span>
          </label>
          <video
            id="refVideo"
            ref={refVideoRef}
            src={refAngle?.file}
            preload="metadata"
            playsInline
            controls
            onTimeUpdate={redraw}
            onSeeked={redraw}
            className="w-full max-h-[26vh] md:max-h-[40vh] object-contain rounded-xl bg-black border border-white/10"
          />
          <canvas
            id="refWaveform"
            ref={refCanvasRef}
            width={360}
            height={68}
            onClick={(e) => handleCanvasClick(e, 'ref')}
            aria-label="Reference audio waveform"
            className="w-full h-[54px] sm:h-[68px] rounded-lg border border-white/10 bg-[#060814] cursor-crosshair"
          />
          <div className="flex items-center gap-2">
            <MagneticButton id="btnRefPlay" reducedMotion={reducedMotion} onClick={() => togglePlay(refVideoRef.current)} className="!py-1.5 !px-3 !text-xs">
              Play / Pause
            </MagneticButton>
            <MagneticButton id="btnRefMark" variant="primary" reducedMotion={reducedMotion} onClick={() => mark('ref')} className="!py-1.5 !px-3 !text-xs">
              Mark this moment
            </MagneticButton>
          </div>
          <div id="refMarked" className="font-mono text-xs text-emerald-400">
            {marks.ref != null ? `Marked: ${formatTime(marks.ref)} (${marks.ref.toFixed(2)}s)` : 'Marked: —'}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-slate-300">
            Target angle: <span id="tgtAngleName" className="text-indigo-300">{tgtAngle?.name}</span>
          </label>
          <video
            id="tgtVideo"
            ref={tgtVideoRef}
            src={tgtAngle?.file}
            preload="metadata"
            playsInline
            controls
            onTimeUpdate={redraw}
            onSeeked={redraw}
            className="w-full max-h-[26vh] md:max-h-[40vh] object-contain rounded-xl bg-black border border-white/10"
          />
          <canvas
            id="tgtWaveform"
            ref={tgtCanvasRef}
            width={360}
            height={68}
            onClick={(e) => handleCanvasClick(e, 'tgt')}
            aria-label="Target audio waveform"
            className="w-full h-[54px] sm:h-[68px] rounded-lg border border-white/10 bg-[#060814] cursor-crosshair"
          />
          <div className="flex items-center gap-2">
            <MagneticButton id="btnTgtPlay" reducedMotion={reducedMotion} onClick={() => togglePlay(tgtVideoRef.current)} className="!py-1.5 !px-3 !text-xs">
              Play / Pause
            </MagneticButton>
            <MagneticButton id="btnTgtMark" variant="primary" reducedMotion={reducedMotion} onClick={() => mark('tgt')} className="!py-1.5 !px-3 !text-xs">
              Mark this moment
            </MagneticButton>
          </div>
          <div id="tgtMarked" className="font-mono text-xs text-emerald-400">
            {marks.tgt != null ? `Marked: ${formatTime(marks.tgt)} (${marks.tgt.toFixed(2)}s)` : 'Marked: —'}
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2.5 mt-4">
        <MagneticButton id="btnCancelAlign" reducedMotion={reducedMotion} onClick={onClose}>
          Cancel
        </MagneticButton>
        <MagneticButton
          id="btnApplyAlign"
          variant="primary"
          disabled={marks.ref == null || marks.tgt == null}
          reducedMotion={reducedMotion}
          onClick={() => onApply((marks.ref - marks.tgt) * 1000)}
        >
          Apply alignment
        </MagneticButton>
      </div>
    </CosmicModal>
  );
}
