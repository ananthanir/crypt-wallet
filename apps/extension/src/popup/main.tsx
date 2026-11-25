import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { isExpandedView } from '../shared/expanded';
import './styles.css';

// Opened as a browser tab ("expanded view") instead of the toolbar popup.
if (isExpandedView()) document.body.classList.add('expanded');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
