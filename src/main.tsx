import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { guardPageZoom } from './lib/page-gestures';
import { UiLanguageProvider } from './lib/ui-language';
import './styles.css';
import './feed-layout.css';
import './coolapk.css';
import './components/Glass.css';

const removePageGuard = guardPageZoom(document);
if (import.meta.hot) import.meta.hot.dispose(removePageGuard);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><UiLanguageProvider><App /></UiLanguageProvider></React.StrictMode>,
);
