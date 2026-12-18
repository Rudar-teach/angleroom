import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, AnimatePresence } from 'framer-motion';

export function MagneticButton({
  children,
  className = '',
  variant = 'neutral',
  active = false,
  disabled = false,
  reducedMotion = false,
  onClick,
  type = 'button',
  ...props
}) {
  const ref = useRef(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 320, damping: 22, mass: 0.5 });
  const sy = useSpring(my, { stiffness: 320, damping: 22, mass: 0.5 });

  const handleMove = (e) => {
    if (disabled || reducedMotion || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.18;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.18;
    mx.set(Math.max(-6, Math.min(6, dx)));
    my.set(Math.max(-5, Math.min(5, dy)));
  };

  const handleLeave = () => {
    mx.set(0);
    my.set(0);
  };

  const variantStyles = {
    primary:
      'bg-gradient-to-b from-fuchsia-500 via-pink-500 to-rose-600 text-white border-white/25 shadow-[0_4px_0_#831843,0_10px_26px_rgba(236,72,153,0.42),inset_0_1px_0_rgba(255,255,255,0.4)] hover:shadow-[0_6px_0_#831843,0_16px_34px_rgba(236,72,153,0.58),inset_0_1px_0_rgba(255,255,255,0.5)]',
    cosmic:
      'bg-gradient-to-b from-indigo-500 to-violet-600 text-white border-white/25 shadow-[0_4px_0_#312e81,0_10px_24px_rgba(99,102,241,0.38),inset_0_1px_0_rgba(255,255,255,0.35)] hover:shadow-[0_6px_0_#312e81,0_14px_30px_rgba(99,102,241,0.52)]',
    neutral:
      'bg-gradient-to-b from-indigo-950/55 to-slate-900/50 backdrop-blur-md text-slate-100 border-white/15 shadow-[0_4px_0_rgba(8,10,28,0.75),0_8px_18px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.18)] hover:border-pink-400/55 hover:shadow-[0_6px_0_rgba(8,10,28,0.75),0_12px_24px_rgba(139,92,246,0.3)]',
    ghost:
      'bg-white/8 backdrop-blur-md text-slate-100 border-white/14 shadow-[0_3px_0_rgba(8,10,28,0.6),inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-white/14 hover:border-white/30',
  };

  const activeRing = active
    ? 'ring-2 ring-pink-400/70 !border-pink-400 !from-pink-500/35 !to-indigo-600/30 shadow-[0_3px_0_#831843,0_0_20px_rgba(236,72,153,0.4)]'
    : '';

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={reducedMotion ? undefined : { x: sx, y: sy }}
      whileHover={disabled || reducedMotion ? undefined : { y: -2, scale: 1.015 }}
      whileTap={disabled || reducedMotion ? undefined : { y: 2.5, scale: 0.975 }}
      transition={{ type: 'spring', stiffness: 450, damping: 26 }}
      className={`relative inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold cursor-pointer select-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-400 disabled:opacity-45 disabled:cursor-not-allowed ${variantStyles[variant] || variantStyles.neutral} ${activeRing} ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}

export function TiltCard({
  children,
  className = '',
  active = false,
  reducedMotion = false,
  onClick,
  asButton = false,
  ...props
}) {
  const ref = useRef(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });

  const handleMove = (e) => {
    if (reducedMotion || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 9,
      ry: (px - 0.5) * 11,
      gx: px * 100,
      gy: py * 100,
    });
  };

  const reset = () => setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });

  const Comp = asButton ? motion.button : motion.div;

  return (
    <Comp
      ref={ref}
      type={asButton ? 'button' : undefined}
      onClick={onClick}
      onPointerMove={handleMove}
      onPointerLeave={reset}
      animate={
        reducedMotion
          ? undefined
          : {
              rotateX: tilt.rx,
              rotateY: tilt.ry,
              y: active ? -1 : 0,
            }
      }
      whileTap={asButton && !reducedMotion ? { scale: 0.98 } : undefined}
      transition={{ type: 'spring', stiffness: 280, damping: 22 }}
      style={{ transformStyle: 'preserve-3d', transformPerspective: 800 }}
      className={`relative overflow-hidden rounded-xl border backdrop-blur-md transition-colors ${
        active
          ? 'active border-pink-400/80 bg-gradient-to-br from-pink-500/22 via-indigo-500/18 to-slate-950/35 shadow-[0_0_24px_rgba(236,72,153,0.32)]'
          : 'border-white/14 bg-indigo-950/28 hover:border-indigo-400/55 hover:bg-indigo-950/38'
      } ${className}`}
      {...props}
    >
      {!reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-35 transition-opacity"
          style={{
            background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.16), transparent 55%)`,
          }}
        />
      )}
      {children}
    </Comp>
  );
}

export function CosmicModal({ open, onClose, title, maxWidth = 'max-w-3xl', id, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          id={id}
          data-open="true"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, rotateX: 8, y: 18 }}
            animate={{ opacity: 1, scale: 1, rotateX: 0, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            style={{ transformPerspective: 1000 }}
            className={`glass-panel w-full ${maxWidth} max-h-[90dvh] overflow-y-auto rounded-2xl p-4 sm:p-5 text-slate-100`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function CosmicLoader({ label = 'Syncing cosmic timeline…' }) {
  return (
    <div className="inline-flex items-center gap-3 rounded-full border border-indigo-400/30 bg-indigo-950/50 px-4 py-2 text-xs font-medium text-indigo-200 backdrop-blur-md">
      <span className="relative flex h-4 w-4 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-pink-400/60" />
        <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-pink-400 to-cyan-300" />
      </span>
      <span>{label}</span>
    </div>
  );
}

export function AnimatedHeadline({ text, className = '', reducedMotion = false }) {
  const words = text.split(' ');
  return (
    <span className={`inline-flex flex-wrap gap-x-[0.28em] ${className}`}>
      {words.map((word, idx) => (
        <motion.span
          key={idx}
          initial={reducedMotion ? false : { opacity: 0, y: 18, rotateX: -25 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ duration: 0.45, delay: reducedMotion ? 0 : idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
          className="inline-block"
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
}
