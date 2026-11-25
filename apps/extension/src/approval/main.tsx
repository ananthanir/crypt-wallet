import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppFrame } from '../popup/AppFrame';
import '../popup/styles.css';
import { ApprovalApp } from './ApprovalApp';

export function mountApproval(el: HTMLElement, onEmpty: () => void = () => window.close()) {
  createRoot(el).render(
    <StrictMode>
      <AppFrame>
        <ApprovalApp onEmpty={onEmpty} />
      </AppFrame>
    </StrictMode>,
  );
}

const root = document.getElementById('root');
if (root && document.body.classList.contains('approval')) mountApproval(root);
