import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { UploadCloud, ChevronRight, X, Film } from 'lucide-react';
import { MagneticButton, TiltCard, CosmicLoader } from './MotionPrimitives';

export default function UploadDeck({
  angles,
  uploading,
  reducedMotion,
  onUpload,
  onDeleteAngle,
  onOpenReplay,
}) {
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);

  const submit = async (e) => {
    e?.preventDefault();
    if (!name.trim() || !file) return alert('Enter an angle name and choose a video');
    const ok = await onUpload(name.trim(), file);
    if (ok) {
      setName('');
      setFile(null);
      const input = document.getElementById('angleVideo');
      if (input) input.value = '';
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) {
      setFile(f);
      if (!name.trim()) {
        setName(f.name.replace(/\.[^.]+$/, '').slice(0, 32));
      }
    }
  };

  return (
    <motion.section
      id="setupPanel"
      initial={reducedMotion ? false : { opacity: 0, y: 20, rotateX: 4 }}
      animate={{ opacity: 1, y: 0, rotateX: 0 }}
      exit={{ opacity: 0, y: -14 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      style={{ transformPerspective: 1000 }}
      className="glass-panel rounded-2xl p-6 flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold bg-gradient-to-r from-pink-300 via-indigo-200 to-cyan-300 bg-clip-text text-transparent">
            Upload Camera Angles
          </h2>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Add one video clip per camera angle. Clips sharing a clap, beat, whistle, or flash auto-align in milliseconds — or refine manually on dual waveforms.
          </p>
        </div>
        {uploading && <CosmicLoader label="Uploading clip to room…" />}
      </div>

      <div id="uploadList" aria-live="polite" className="flex flex-wrap gap-2.5">
        {angles.map((a) => (
          <TiltCard
            key={a.id}
            reducedMotion={reducedMotion}
            className="angle-chip inline-flex items-center gap-3 px-3.5 py-2 text-sm"
          >
            <Film className="w-4 h-4 text-pink-400 shrink-0" />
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
          <label htmlFor="angleName" className="block text-xs font-semibold text-slate-400 mb-1.5">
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
          <label htmlFor="angleVideo" className="block text-xs font-semibold text-slate-400 mb-1.5">
            Video file (or drag &amp; drop here)
          </label>
          <input
            type="file"
            id="angleVideo"
            accept="video/*"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="cosmic-input w-full file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-500/25 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-indigo-200 hover:file:bg-indigo-500/40"
          />
        </div>

        <MagneticButton
          id="btnAddAngle"
          type="submit"
          variant="primary"
          disabled={uploading}
          reducedMotion={reducedMotion}
          className="w-full md:w-auto"
        >
          <UploadCloud className="w-4 h-4" />
          <span>Add angle</span>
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
            <span>Done — open room</span>
            <ChevronRight className="w-4 h-4" />
          </MagneticButton>
        </div>
      )}
    </motion.section>
  );
}
