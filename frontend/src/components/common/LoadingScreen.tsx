import React, { useEffect } from 'react';

/** Lightweight loading screen — transform/opacity only, smooth on mobile.
 *  Styles live inline in index.html so first paint matches exactly. */
export const LoadingScreen: React.FC<{ onComplete?: () => void }> = ({ onComplete }) => {
  useEffect(() => {
    if (!onComplete) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(onComplete, reduced ? 150 : 900);
    return () => clearTimeout(t);
  }, [onComplete]);

  return (
    <div id="kq-splash" style={{ position: 'fixed' }} role="status" aria-busy="true" aria-label="Loading KaizenQ">
      <div className="kq-splash-stage">
        <img className="kq-logo-final" src="/brand/kaizenq-logo.webp" alt="" />
        <div className="kq-splash-word">Kaizen<b>Q</b></div>
        <div className="kq-bar" aria-hidden="true"><i /></div>
      </div>
    </div>
  );
};

export default LoadingScreen;
