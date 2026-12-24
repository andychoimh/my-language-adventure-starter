import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './styles.css'
import App from './App.tsx'
import { initProgressSync, isParentWorkspacePath } from './lib/progressSync'

const redirected = sessionStorage.getItem('storybook-spa-path')
if (redirected) {
  sessionStorage.removeItem('storybook-spa-path')
  window.history.replaceState(null, '', redirected)
}

// Parent onboarding and settings are a separate family workspace. They never read or write
// the home readers' progress, so the global progress sync stays off on /setup and /settings.
if (!isParentWorkspacePath(window.location.pathname)) initProgressSync()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
