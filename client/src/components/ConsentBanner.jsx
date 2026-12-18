import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { MagneticButton } from './MotionPrimitives';

export default function ConsentBanner({ open, reducedMotion, onChoose, onOpenPolicy }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          id="cookieConsentBanner"
          role="region"
          aria-label="Cookie and storage consent"
          initial={reducedMotion ? false : { opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          className="fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-4xl glass-panel rounded-2xl p-4 border border-indigo-400/35"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                <strong className="text-white">Privacy &amp; Essential Cookies:</strong> AngleRoom uses strictly necessary cookies for CSRF protection and login sessions. Local performance telemetry stays disabled unless you opt in. Zero third-party ad trackers are used.{' '}
                <button
                  type="button"
                  onClick={onOpenPolicy}
                  className="underline text-pink-300 hover:text-pink-200 cursor-pointer"
                >
                  Read Privacy Policy
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <MagneticButton
                id="btnConsentEssential"
                reducedMotion={reducedMotion}
                onClick={() => onChoose('essential')}
                className="!px-3.5 !py-2 !text-xs"
              >
                Essential Only
              </MagneticButton>
              <MagneticButton
                id="btnConsentAll"
                variant="primary"
                reducedMotion={reducedMotion}
                onClick={() => onChoose('all')}
                className="!px-3.5 !py-2 !text-xs"
              >
                Accept Diagnostics
              </MagneticButton>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
