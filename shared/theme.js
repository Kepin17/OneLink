// Tema OneDesk: warna yang sama dengan tema laptop OneDesk, terang dan gelap.
// Dipakai desktop (React Native Web, lewat variabel CSS --c-*) dan app Android.
const light = {
  window: '#EEF0F4', // latar jendela
  card: '#FFFFFF', // kartu
  text: '#1D1E20',
  muted: '#5F6166', // teks sekunder
  line: 'rgba(0, 0, 0, 0.085)',
  tile: 'rgba(0, 0, 0, 0.055)', // isian lembut di dalam kartu: jalur pilihan, kotak isian, kursor di atas tombol
  accent: '#2468D6', // isian aksen
  link: '#1F5DC2', // aksen untuk teks dan ikon
  wash: '#E4ECFA', // kartu utama dan lingkaran ikon
  onAccent: '#FFFFFF',
  thumb: '#FFFFFF', // pilihan aktif di jalur pilihan
  object: '#5F646E', // garis gambar HP, laptop dan baterai
  good: '#0F766E',
  bad: '#B3372D',
  caution: '#B97A10',
  violet: '#8B4FC0',
};
const dark = {
  window: '#1B1C1F',
  card: '#292A2E',
  text: '#ECECEE',
  muted: '#A0A2A8',
  line: 'rgba(255, 255, 255, 0.085)',
  tile: 'rgba(255, 255, 255, 0.075)',
  accent: '#3B73D1',
  link: '#8AB0F0',
  wash: '#2D3C56',
  onAccent: '#FFFFFF',
  thumb: 'rgba(255, 255, 255, 0.17)',
  object: '#A9ACB4',
  good: '#5CC2B6',
  bad: '#F08A82',
  caution: '#E5B567',
  violet: '#C9A0E8',
};
export default {
  light,
  dark,
  space: { s: 8, m: 14, l: 20, xl: 32 },
  radius: { m: 14, l: 20 },
  // Gerak: pegas tanpa pantulan berlebih
  motion: {
    spring: { damping: 26, stiffness: 260, mass: 1 }, // Android (Animated.spring)
    ease: 'cubic-bezier(0.32, 0.72, 0, 1)', // desktop (CSS)
    duration: 320,
  },
};
