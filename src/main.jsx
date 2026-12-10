import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { installPersianDigitDisplay } from './shared/persianDigitDisplay.js';
import { installAdaptiveViewport } from './shared/adaptiveViewport.js';
import './styles/original-v72.css';
import './styles/iranian-turquoise-preview.css';
import './styles/soft-motion.css';
import './styles/page-identity-icons.css';
import './styles/copyright-modal-typography.css';
import './styles/release-notes-modal.css';
import './styles/access-upgrade.css';
import './styles/android-review-fixes.css';

const appRoot = document.getElementById('root');
installAdaptiveViewport();
installPersianDigitDisplay(appRoot);
createRoot(appRoot).render(<App />);
