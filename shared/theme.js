// Tema Washi Zen. Dipakai desktop (React Native Web) dan app Android.
export default {
  color: {
    washi: '#F5F0E6', // kertas krem, latar utama
    paper: '#FFFCF5', // kartu
    sumi: '#1F1D1B', // tinta hitam, teks
    mist: '#6F6A62', // teks sekunder
    line: '#E3DBCB',
    torii: '#B23A2E', // merah gerbang torii, aksen utama
    ai: '#2B4162', // indigo
    matcha: '#5F7A45', // status berhasil
  },
  space: { s: 8, m: 16, l: 24, xl: 40 },
  radius: { m: 14, l: 22 },
  // Gerak ala Apple: pegas tanpa pantulan berlebih
  motion: {
    spring: { damping: 26, stiffness: 260, mass: 1 }, // Android (Animated.spring)
    ease: 'cubic-bezier(0.32, 0.72, 0, 1)', // desktop (CSS)
    duration: 420,
  },
};
