import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import App from './App.tsx'
import { HelmetProvider } from 'react-helmet-async'
import { installChunkRecovery } from './lib/chunkRecovery'

installChunkRecovery();

if (typeof window !== 'undefined') {
  // Wake the Render AI backend during idle time so the first AI Tutor
  // question never waits for a cold start. Fire-and-forget, once.
  const warm = () => {
    fetch('https://lms-platform-qhkw.onrender.com/health', { method: 'GET', keepalive: true }).catch(() => {});
  };
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(warm, { timeout: 4000 });
  else (window as Window).setTimeout(warm, 2500);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </StrictMode>,
)
