import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installApiBase} from './lib/apiBase.ts';

installApiBase();

createRoot(document.getElementById('root')!).render(<App />);
