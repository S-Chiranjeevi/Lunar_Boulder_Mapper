import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App';
import { registerServiceWorker } from './pwa/registerServiceWorker';
import type { BeforeInstallPromptEvent } from './app/components/PwaInstallPrompt';
import './styles/index.css';

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.__moonsafeDeferredInstallPrompt = event as BeforeInstallPromptEvent;
});

registerServiceWorker();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('MoonSafe could not find the root element.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
