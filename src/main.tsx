import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { UiLanguageProvider } from './lib/ui-language';
import './styles.css';
import './feed-layout.css';
import './coolapk.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><UiLanguageProvider><App /></UiLanguageProvider></React.StrictMode>,
);
