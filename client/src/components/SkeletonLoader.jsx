import React from 'react';

export function SkeletonLoader({ label = 'Loading studio module…' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="glass-panel rounded-2xl p-6 flex flex-col gap-4 animate-pulse"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="h-6 w-48 rounded-lg bg-slate-700/60" />
        <div className="h-8 w-32 rounded-xl bg-slate-700/50" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_310px] gap-4">
        <div className="h-72 rounded-2xl bg-slate-800/70 border border-white/5" />
        <div className="flex flex-col gap-3">
          <div className="h-28 rounded-xl bg-slate-800/65" />
          <div className="h-40 rounded-xl bg-slate-800/65" />
        </div>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
