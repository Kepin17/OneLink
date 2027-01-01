// Gambar HP, laptop dan baterai bergaya OneDesk, serta layar pembuka.
import { useEffect, useState } from 'react';
import { color, Icon } from './ui.jsx';
import { link, linkWord } from '../../shared/brand.js';

const outline = { fill: color.card, stroke: color.object, strokeWidth: 3 };

/** HP dan laptop. Layar HP terisi sesuai baterainya; lingkaran di tengah menunjukkan jalurnya (`icon`). */
export function LinkArt({ connected, icon = 'wifi', level }) {
  const h = 59 * Math.max(0.08, Math.min(100, level ?? 60) / 100);
  return (
    <svg viewBox="0 0 270 130" width="270" role="img" aria-label={connected ? 'HP tersambung ke laptop' : 'HP belum tersambung'} style={{ display: 'block', flex: 'none', maxWidth: '100%' }}>
      <rect x="4" y="8" width="58" height="114" rx="14" style={outline} />
      <rect x="25" y="16" width="16" height="4" rx="2" style={{ fill: color.object, opacity: 0.35 }} />
      {connected && <clipPath id="layar"><rect x="11" y="27" width="44" height="88" rx="8" /></clipPath>}
      {connected && <rect clipPath="url(#layar)" x="11" y={115 - h * (88 / 59)} width="44" height={h * (88 / 59)} style={{ fill: color.accent }} />}
      <path d="M74 65h64" style={{ fill: 'none', stroke: color.object, strokeWidth: 3, strokeLinecap: 'round', strokeDasharray: '1 7', opacity: connected ? 1 : 0.4 }} />
      {connected && <circle className="link-pulse" cx="105" cy="65" r="13" style={{ fill: color.accent, opacity: 0.25 }} />}
      <circle cx="105" cy="65" r="13" style={{ fill: connected ? color.accent : color.object }} />
      <svg x="96" y="56" width="18" height="18"><Icon name={connected ? icon : 'close'} size={18} tint="#FFFFFF" /></svg>
      <g transform="translate(20)">
        <rect x="136" y="26" width="98" height="68" rx="9" style={outline} />
        <rect x="144" y="34" width="82" height="52" rx="4" style={{ fill: color.accent, opacity: connected ? 0.22 : 0.08 }} />
        <rect x="151" y="42" width="30" height="5" rx="2.5" style={{ fill: connected ? color.accent : color.object, opacity: connected ? 1 : 0.35 }} />
        <rect x="151" y="52" width="48" height="5" rx="2.5" style={{ fill: color.object, opacity: 0.35 }} />
        <path d="M124 98h122l-5 8a5 5 0 0 1-4 2h-104a5 5 0 0 1-4-2z" style={{ fill: color.object }} />
      </g>
    </svg>
  );
}

/** Baterai dengan isi sesuai persennya; merah saat 15% ke bawah, petir saat mengisi. */
export function BatteryArt({ level = 0, charging }) {
  return (
    <svg viewBox="0 0 140 62" width="140" aria-hidden="true" style={{ display: 'block' }}>
      <rect x="2" y="2" width="126" height="58" rx="15" style={outline} />
      <rect x="8" y="8" width={Math.max(12, 1.14 * level)} height="46" rx="9" style={{ fill: level <= 15 && !charging ? color.bad : color.accent }} />
      <rect x="131" y="21" width="6" height="20" rx="3" style={{ fill: color.object }} />
      {charging && <path d="M68 17l-13 16h9l-2 12 13-16h-9z" style={{ fill: level > 50 ? '#FFFFFF' : color.text }} />}
    </svg>
  );
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Layar pembuka: logonya muncul sebagai huruf O, lalu sisa namanya. Hilang sendiri sekitar 1,2 detik, atau langsung saat diklik. */
export function Splash() {
  const [phase, setPhase] = useState('in'); // in, out, gone
  useEffect(() => {
    const total = reduced() ? 600 : 1300;
    const t1 = setTimeout(() => setPhase('out'), total - 300);
    const t2 = setTimeout(() => setPhase('gone'), total);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  if (phase === 'gone') return null;
  return (
    <div className={`splash${phase === 'out' ? ' splash-out' : ''}`} aria-hidden="true" onClick={() => setPhase('gone')}>
      <svg width="300" viewBox={`0 0 ${linkWord.width} ${linkWord.height}`}>
        <g transform={`translate(${linkWord.o.x} ${linkWord.o.y}) scale(${linkWord.o.scale})`}><path className="splash-logo" d={link} /></g>
        <path className="splash-word" d={linkWord.letters} />
      </svg>
    </div>
  );
}
