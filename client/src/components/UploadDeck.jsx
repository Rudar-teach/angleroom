import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { UploadCloud, ChevronRight, X, Film, AlertTriangle, CheckCircle2, PlayCircle } from 'lucide-react';
import { validatePlayableVideo } from '../utils/studioEngine';
import { MagneticButton, TiltCard, CosmicLoader } from './MotionPrimitives';

export default function UploadDeck({
  angles,
  uploading,
  demoLoading,
  reducedMotion,
  onUpload,
  onLoadDemo,
  onDeleteAngle,
  onOpenReplay,
}) {
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [fileCheck, setFileCheck] = useState(null); // { ok, reason?, duration?, width?, height? }
  const [errorMsg, setErrorMsg] = useState('');

  const inspectSelectedFile = async (picked) => {
    setFile(picked || null);
    setFileCheck(null);
    setErrorMsg('');
    if (!picked) return;
    if (!name.trim()) {
      setName(picked.name.replace(/\.[^.]+$/, '').slice(0, 32));
    }
    setChecking(true);
    try {
      const check = await validatePlayableVideo(picked);
      setFileCheck(check);
      if (!check.ok) {
        setErrorMsg(check.reason);
      }
    } finally {
      setChecking(false);
    }
  };

  const submit = async (e) => {
    e?.preventDefault();
    setErrorMsg('');
    if (!name.trim() || !file) {
      setErrorMsg('Enter an angle name and choose a playable video file.');
      return;
    }
    let check = fileCheck;
    if (!check) {
      setChecking(true);
      check = await validatePlayableVideo(file);
      setChecking(false);
      setFileCheck(check);
    }
    if (!check.ok) {
      setErrorMsg(check.reason);
      return;
    }
    const ok = await onUpload(name.trim(), file);
    if (ok) {
      setName('');
      setFile(null);
      setFileCheck(null);
      const input = document.getElementById('angleVideo');
      if (input) input.value = '';
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) inspectSelectedFile(f);
  };

  return (
    <motion.section
      id="setupPanel"
      initial={reducedMotion ? false : { opacity: 0, y: 20, rotateX: 4 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      exit={{ opacity: 0, y: -14 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      style={{ transformPerspective: 1000 }}
      className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col gap-5"
    >
      {/* Guided Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span className="rounded-full bg-pink-500/25 border border-pink-400/60 text-pink-200 px-3 py-1">1. Upload</span>
          <span className="text-slate-400">→</span>
          <span className="rounded-full bg-white/5 border border-white/10 text-slate-300 px-3 py-1">2. Align</span>
          <span className="text-slate-400">→</span>
          <span className="rounded-full bg-white/5 border border-white/10 text-slate-300 px-3 py-1">3. Play</span>
        </div>

        <div className="flex items-center gap-2">
          {(uploading || checking) && (
            <CosmicLoader label={checking ? 'Verifying browser playback…' : 'Uploading clip to room…'} />
          )}
          <MagneticButton
            id="btnLoadDemoInSetup"
            variant="cosmic"
            disabled={demoLoading}
            reducedMotion={reducedMotion}
            onClick={onLoadDemo}
            className="!px-3 !py-1.5 !text-xs"
          >
            <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{demoLoading ? 'Loading Demo…' : 'Load 2-Angle Demo'}</span>
          </MagneticButton>
        </div>
      </div>

      <div>
        <h2 className="text-xl font-bold bg-gradient-to-r from-pink-300 via-indigo-200 to-cyan-300 bg-clip-text text-transparent">
          Upload Camera Angles
        </h2>
        <p className="text-sm text-slate-300 mt-1 max-w-2xl">
          Add one playable video per camera angle. Each clip is checked in your browser before upload so broken or unsupported codecs are caught immediately.
        </p>
      </div>

      {errorMsg && (
        <div
          id="uploadErrorBanner"
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-400/60 bg-rose-950/55 backdrop-blur-md px-4 py-3 text-xs sm:text-sm text-rose-100"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {fileCheck?.ok && (
        <div
          id="uploadVerifiedBanner"
          className="flex items-center gap-2 rounded-xl border border-emerald-400/45 bg-emerald-950/35 backdrop-blur-md px-3.5 py-2 text-xs text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>
            Ready to upload: {fileCheck.width}×{fileCheck.height} · {fileCheck.duration.toFixed(1)}s playable video
          </span>
        </div>
      )}

      <div id="uploadList" aria-live="polite" className="flex flex-wrap gap-2.5">
        {angles.map((a) => (
          <TiltCard
            key={a.id}
            reducedMotion={reducedMotion}
            className="angle-chip inline-flex items-center gap-3 px-3.5 py-2 text-sm"
          >
            <Film className="w-4 h-4 text-pink-400 shrink-0" aria-hidden="true" />
            <span className="font-medium text-slate-100">{a.name}</span>
            <button
              type="button"
              onClick={() => onDeleteAngle(a.id)}
              title="Delete angle from room"
              aria-label={`Remove ${a.name}`}
              className="remove w-5 h-5 rounded-full bg-rose-500/20 text-rose-300 hover:bg-rose-500/40 grid place-items-center cursor-pointer transition"
            >
              <X className="w-3 h-3" />
            </button>
          </TiltCard>
        ))}
      </div>

      <form
        id="angleForm"
        onSubmit={submit}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border p-4 transition grid grid-cols-1 md:grid-cols-[1fr_1.3fr_auto] gap-3 items-end ${
          dragging
            ? 'border-pink-400 bg-pink-500/15 backdrop-blur-md shadow-[0_0_24px_rgba(236,72,153,0.3)]'
            : 'border-white/14 bg-indigo-950/25 backdrop-blur-md'
        }`}
      >
        <div>
          <label htmlFor="angleName" className="block text-xs font-semibold text-slate-300 mb-1.5">
            Angle name
          </label>
          <input
            type="text"
            id="angleName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Front view"
            className="cosmic-input w-full"
          />
        </div>

        <div>
          <label htmlFor="angleVideo" className="block text-xs font-semibold text-slate-300 mb-1.5">
            Video file (or drag &amp; drop here)
          </label>
          <input
            type="file"
            id="angleVideo"
            accept="video/*"
            onChange={(e) => inspectSelectedFile(e.target.files?.[0] || null)}
            className="cosmic-input w-full file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-500/25 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-indigo-200 hover:file:bg-indigo-500/40"
          />
        </div>

        <MagneticButton
          id="btnAddAngle"
          type="submit"
          variant="primary"
          disabled={uploading || checking}
          reducedMotion={reducedMotion}
          className="w-full md:w-auto min-h-[44px] md:min-h-0"
        >
          <UploadCloud className="w-4 h-4" aria-hidden="true" />
          <span>{checking ? 'Checking…' : 'Add angle'}</span>
        </MagneticButton>
      </form>

      {angles.length > 0 && (
        <div id="setupActions" className="flex justify-end">
          <MagneticButton
            id="btnDoneUpload"
            variant="primary"
            reducedMotion={reducedMotion}
            onClick={onOpenReplay}
            className="!px-5 !py-2.5 text-base"
          >
            <span>Next: Align &amp; Play</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </MagneticButton>
        </div>
      )}
    </motion.section>
  );
}
