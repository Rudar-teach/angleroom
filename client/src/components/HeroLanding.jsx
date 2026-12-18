import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Sparkles, Radio, Compass, Users, PlayCircle } from 'lucide-react';
import { AnimatedHeadline, MagneticButton, TiltCard } from './MotionPrimitives';

gsap.registerPlugin(ScrollTrigger);

export default function HeroLanding({ reducedMotion, demoLoading, onCreateRoom, onTryDemo }) {
  const rootRef = useRef(null);

  useEffect(() => {
    if (reducedMotion || !rootRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.hero-stagger', {
        opacity: 0,
        y: 26,
        duration: 0.7,
        stagger: 0.1,
        ease: 'power3.out',
      });
      gsap.from('.feature-pillar', {
        opacity: 0,
        y: 30,
        scale: 0.96,
        duration: 0.65,
        stagger: 0.12,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: '.pillars-grid',
          start: 'top 90%',
        },
      });
    }, rootRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  return (
    <section ref={rootRef} className="relative py-6 md:py-12 px-1 sm:px-2 overflow-visible">
      <div className="max-w-3xl relative z-10">
        <div className="hero-stagger inline-flex items-center gap-2 rounded-full border border-indigo-400/40 bg-indigo-500/15 backdrop-blur-md px-3.5 py-1 text-xs font-semibold text-indigo-100 mb-5 shadow-[0_0_24px_rgba(99,102,241,0.28)]">
          <Sparkles className="w-3.5 h-3.5 text-pink-400" aria-hidden="true" />
          <span>1. Upload → 2. Align → 3. Play Together</span>
        </div>

        <h2 className="cosmic-text-shadow text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight leading-[1.08] text-white">
          <AnimatedHeadline
            text="Every Phone. One Synced Moment."
            reducedMotion={reducedMotion}
          />
        </h2>

        <p className="cosmic-text-shadow text-slate-200 text-sm sm:text-base md:text-lg mt-5 leading-relaxed max-w-2xl">
          Upload clips from every friend’s camera, align automatically on shared audio or visual flash, and switch angles without losing the beat.
        </p>

        <div className="hero-stagger flex flex-wrap items-center gap-3 mt-7">
          <MagneticButton
            variant="primary"
            reducedMotion={reducedMotion}
            onClick={onCreateRoom}
            className="!px-6 !py-3 text-base"
          >
            Launch Replay Room
          </MagneticButton>
          <MagneticButton
            id="btnTryDemo"
            variant="cosmic"
            disabled={demoLoading}
            reducedMotion={reducedMotion}
            onClick={onTryDemo}
            className="!px-5 !py-3 text-base"
          >
            <PlayCircle className="w-4 h-4" aria-hidden="true" />
            <span>{demoLoading ? 'Loading Demo…' : 'Try 2-Angle Demo'}</span>
          </MagneticButton>
        </div>
      </div>

      <div className="pillars-grid grid grid-cols-1 md:grid-cols-3 gap-4 mt-10">
        <TiltCard reducedMotion={reducedMotion} className="feature-pillar p-5">
          <Radio className="w-5 h-5 text-pink-400 mb-2.5" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white m-0">Millisecond Audio &amp; Flash Sync</h3>
          <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
            Auto-align on claps, beats, or flash spikes, then fine-tune on 16x zoomed dual waveforms.
          </p>
        </TiltCard>

        <TiltCard reducedMotion={reducedMotion} className="feature-pillar p-5">
          <Compass className="w-5 h-5 text-indigo-300 mb-2.5" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white m-0">3D Spatial Stage &amp; Split Views</h3>
          <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
            Orbit 3D camera nodes, jump via Compass Ring or Spatial Tap, or inspect 4 feeds in Grid Mode.
          </p>
        </TiltCard>

        <TiltCard reducedMotion={reducedMotion} className="feature-pillar p-5">
          <Users className="w-5 h-5 text-cyan-300 mb-2.5" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white m-0">Watch Together &amp; Follow Host</h3>
          <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
            Host controls playback while viewers roam cameras freely — or lock to Follow Host Cam.
          </p>
        </TiltCard>
      </div>
    </section>
  );
}
