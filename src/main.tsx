import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { startSession } from './session.ts';
import './styles.css';

startSession();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
