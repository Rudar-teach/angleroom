import React, { useState } from 'react';
import { CosmicModal, MagneticButton } from './MotionPrimitives';

export default function ClapSlateModal({ open, reducedMotion, onClose }) {
  const [status, setStatus] = useState('Ready');
  const [flashing, setFlashing] = useState(false);
  const [running, setRunning] = useState(false);

  const trigger = async () => {
    setRunning(true);
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = Ctx ? new Ctx() : null;
    try {
      for (const count of ['3', '2', '1']) {
        setStatus(count);
        if (ctx) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.frequency.value = 520;
          g.gain.setValueAtTime(0.18, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
          osc.connect(g).connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.1);
        }
        await new Promise((r) => setTimeout(r, 700));
      }

      setStatus('CLAP!');
      setFlashing(true);
      if (ctx) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = 1000;
        g.gain.setValueAtTime(0.7, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
        osc.connect(g).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.17);
      }
      await new Promise((r) => setTimeout(r, 320));
      setFlashing(false);
      setStatus('Synced!');
    } finally {
      if (ctx) await ctx.close().catch(() => {});
      setRunning(false);
    }
  };

  return (
    <CosmicModal open={open} onClose={onClose} id="clapSlateDialog" title="Audio and Visual Clap Slate" maxWidth="max-w-md">
      <div
        id="clapSlateInner"
        className={`rounded-xl p-5 text-center transition-colors duration-75 ${
          flashing ? 'bg-white text-black' : 'text-slate-100'
        }`}
      >
        <h3 className="text-lg font-bold m-0">Audio + Visual Clap Slate</h3>
        <p className={`text-xs mt-1.5 ${flashing ? 'text-slate-800' : 'text-slate-400'}`}>
          Hold this screen in view of all phones before recording to emit a bright sync flash and sharp 1 kHz chirp.
        </p>
        <div
          id="slateCountdown"
          className={`font-display text-4xl font-bold my-5 ${flashing ? 'text-black' : 'text-pink-400'}`}
        >
          {status}
        </div>
        <div className="flex justify-center gap-3">
          <MagneticButton
            id="btnTriggerSlate"
            variant="primary"
            disabled={running}
            reducedMotion={reducedMotion}
            onClick={trigger}
          >
            Start 3-2-1 Sync Flash
          </MagneticButton>
          <MagneticButton id="btnCloseSlate" reducedMotion={reducedMotion} onClick={onClose}>
            Close
          </MagneticButton>
        </div>
      </div>
    </CosmicModal>
  );
}
