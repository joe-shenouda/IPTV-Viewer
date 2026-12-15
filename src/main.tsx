import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

// Browsers reject play() with NotAllowedError when a stream starts without a user gesture, and
// with AbortError when a source is swapped mid-play(). Selecting a channel is always a click, so
// these are benign: swallow the unhandled rejections instead of logging them as uncaught errors.
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason as { name?: string; message?: string } | undefined
  const name = reason?.name
  const message = String(reason?.message ?? '')
  if (name === 'NotAllowedError' || (name === 'AbortError' && message.includes('play()'))) {
    event.preventDefault()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
