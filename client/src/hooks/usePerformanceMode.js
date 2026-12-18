import { useEffect, useState } from 'react';

export function usePerformanceMode() {
  const getSystemReduced = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const getLowPerf = () => {
    if (typeof navigator === 'undefined') return false;
    const cores = navigator.hardwareConcurrency || 8;
    const mem = navigator.deviceMemory || 8;
    return cores <= 2 || mem <= 2;
  };

  const [reducedMotion, setReducedMotion] = useState(getSystemReduced);
  const [lowPerf] = useState(getLowPerf);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);

  return {
    reducedMotion,
    lowPerf,
    toggleReducedMotion: () => setReducedMotion((v) => !v),
    starCount: reducedMotion ? 450 : lowPerf ? 900 : 2200,
    dustCount: reducedMotion ? 80 : lowPerf ? 180 : 420,
    enable3DFloaters: !reducedMotion && !lowPerf,
  };
}
