import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App';
import { registerServiceWorker } from './pwa/registerServiceWorker';
import './styles/index.css';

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
