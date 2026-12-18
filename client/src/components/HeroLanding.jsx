import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Sparkles, Radio, Compass, Users } from 'lucide-react';
import { AnimatedHeadline, MagneticButton, TiltCard } from './MotionPrimitives';

gsap.registerPlugin(ScrollTrigger);

export default function HeroLanding({ reducedMotion, onCreateRoom }) {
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
    <section ref={rootRef} className="glass-panel rounded-3xl p-6 md:p-10 relative overflow-hidden">
      <div className="max-w-3xl">
        <div className="hero-stagger inline-flex items-center gap-2 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-3.5 py-1 text-xs font-semibold text-indigo-200 mb-4">
          <Sparkles className="w-3.5 h-3.5 text-pink-400" />
          <span>Multi-Angle Spatial Replay Universe</span>
        </div>

        <h2 className="text-3xl md:text-5xl font-bold tracking-tight leading-tight text-white">
          <AnimatedHeadline
            text="Every Phone. One Synced Moment."
            reducedMotion={reducedMotion}
          />
        </h2>

        <p className="hero-stagger text-slate-300 text-sm md:text-base mt-4 leading-relaxed max-w-2xl">
          Upload clips from every friend’s camera, align automatically on shared audio or visual flash, navigate angles in 3D space, and watch together in real-time lockstep.
        </p>

        <div className="hero-stagger flex flex-wrap items-center gap-3 mt-6">
          <MagneticButton
            variant="primary"
            reducedMotion={reducedMotion}
            onClick={onCreateRoom}
            className="!px-6 !py-3 text-base"
          >
            Launch Replay Room
          </MagneticButton>
          <span className="text-xs text-slate-300 font-mono">
            Or enter a Room ID in the top bar to join friends
          </span>
        </div>
      </div>

      <div className="pillars-grid grid grid-cols-1 md:grid-cols-3 gap-4 mt-8">
        <TiltCard reducedMotion={reducedMotion} className="feature-pillar p-4">
          <Radio className="w-5 h-5 text-pink-400 mb-2.5" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white m-0">Millisecond Audio &amp; Flash Sync</h3>
          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
            Auto-align on claps, beats, or flash spikes, then fine-tune on 16x zoomed dual waveforms.
          </p>
        </TiltCard>

        <TiltCard reducedMotion={reducedMotion} className="feature-pillar p-4">
          <Compass className="w-5 h-5 text-indigo-400 mb-2.5" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white m-0">3D Spatial Stage &amp; Split Views</h3>
          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
            Orbit 3D camera nodes, jump via Compass Ring or Spatial Tap, or inspect 4 feeds in Grid Mode.
          </p>
        </TiltCard>

        <TiltCard reducedMotion={reducedMotion} className="feature-pillar p-4">
          <Users className="w-5 h-5 text-cyan-400 mb-2.5" aria-hidden="true" />
          <h3 className="text-sm font-bold text-white m-0">Watch Together &amp; Follow Host</h3>
          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
            Host controls playback while viewers roam cameras freely — or lock to Follow Host Cam.
          </p>
        </TiltCard>
      </div>
    </section>
  );
}
