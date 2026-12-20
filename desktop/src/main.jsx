import { createRoot } from 'react-dom/client';
import '@fontsource/shippori-mincho/600.css';
import '@fontsource/zen-kaku-gothic-new/400.css';
import '@fontsource/zen-kaku-gothic-new/700.css';
import './styles.css';
import App from './App.jsx';
import { applyTheme, loadTheme } from './ui.jsx';

applyTheme(loadTheme()); // sebelum render pertama, supaya tidak berkedip terang

createRoot(document.getElementById('root')).render(<App />);
