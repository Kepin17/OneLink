// Gambar garis dan splash screen oneLink, senada dengan app HP: tinta tipis, satu titik merah.
import { useEffect, useState } from 'react';

/**
 * HP dan laptop digambar dengan garis. Tersambung: garis utuh dengan titik merah berdenyut dan nama jalurnya.
 * Belum: garis putus-putus yang terputus di tengah.
 */
export function LinkArt({ connected, route }) {
  const ink = 'var(--c-sumi)';
  const line = 'var(--c-line)';
  const red = 'var(--c-torii)';
  const mist = 'var(--c-mist)';
  return (
    <svg viewBox="0 0 440 150" width="100%" role="img" aria-label={connected ? `HP tersambung ke laptop lewat ${route}` : 'HP belum tersambung'}
      style={{ display: 'block', maxWidth: 480 }}>
      {/* HP */}
      <rect x="18" y="22" width="52" height="92" rx="10" style={{ fill: 'var(--c-paper)', stroke: ink, strokeWidth: 1.6 }} />
      <line x1="38" y1="31" x2="50" y2="31" style={{ stroke: ink, strokeWidth: 1.6, strokeLinecap: 'round' }} />
      <line x1="30" y1="46" x2="48" y2="46" style={{ stroke: connected ? red : line, strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <line x1="30" y1="55" x2="58" y2="55" style={{ stroke: line, strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <line x1="30" y1="64" x2="52" y2="64" style={{ stroke: line, strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <text x="44" y="138" textAnchor="middle" style={{ fill: mist, font: '700 10px "Zen Kaku Gothic New", sans-serif', letterSpacing: 1.6 }}>HP</text>

      {/* Laptop */}
      <rect x="282" y="26" width="132" height="84" rx="6" style={{ fill: 'var(--c-paper)', stroke: ink, strokeWidth: 1.6 }} />
      <line x1="296" y1="42" x2="322" y2="42" style={{ stroke: connected ? red : line, strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <line x1="296" y1="54" x2="372" y2="54" style={{ stroke: line, strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <line x1="296" y1="64" x2="350" y2="64" style={{ stroke: line, strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <rect x="264" y="112" width="168" height="5" rx="2.5" style={{ fill: ink }} />
      <text x="348" y="138" textAnchor="middle" style={{ fill: mist, font: '700 10px "Zen Kaku Gothic New", sans-serif', letterSpacing: 1.6 }}>LAPTOP</text>

      {/* Sambungan */}
      {connected ? (
        <>
          <line x1="80" y1="68" x2="272" y2="68" style={{ stroke: ink, strokeWidth: 1.2 }} />
          <circle className="link-pulse" cx="176" cy="68" r="12" style={{ fill: red, opacity: 0.18 }} />
          <circle cx="176" cy="68" r="5.5" style={{ fill: red }} />
          {route ? <text x="176" y="50" textAnchor="middle" style={{ fill: mist, font: '400 12px "Shippori Mincho", serif', letterSpacing: 1 }}>{route}</text> : null}
        </>
      ) : (
        <>
          <line x1="80" y1="68" x2="160" y2="68" style={{ stroke: mist, strokeWidth: 1.2, strokeDasharray: '6 6' }} />
          <line x1="192" y1="68" x2="272" y2="68" style={{ stroke: mist, strokeWidth: 1.2, strokeDasharray: '6 6' }} />
        </>
      )}
    </svg>
  );
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Splash saat app dibuka: Enso tergambar, titik merah menutup celahnya, lalu nama dan semboyan.
 * Hilang sendiri sekitar 1,7 detik (0,7 detik jika "kurangi gerakan" aktif), atau langsung saat diklik.
 */
export function Splash() {
  const [phase, setPhase] = useState('in'); // in -> out -> gone
  useEffect(() => {
    const total = reduced() ? 700 : 1700;
    const t1 = setTimeout(() => setPhase('out'), total - 400);
    const t2 = setTimeout(() => setPhase('gone'), total);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  if (phase === 'gone') return null;
  return (
    <div className={`splash${phase === 'out' ? ' splash-out' : ''}`} data-pattern="1" aria-hidden="true" onClick={() => setPhase('gone')}>
      <svg className="splash-mark" width="112" height="112" viewBox="20 20 60 60">
        <path className="splash-enso" pathLength="100" d="M59.74 25.9 A26 26 0 1 1 40.26 25.9" />
        <circle className="splash-dot" cx="50" cy="24" r="5" />
      </svg>
      <div className="splash-word">oneLink</div>
      <div className="splash-rule" />
      <div className="splash-sub"><span>縁</span>HP dan laptop, satu ikatan</div>
    </div>
  );
}
