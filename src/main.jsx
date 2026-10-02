import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Self-hosted variable fonts (no Google Fonts network request - the
// files ship inside the npm package itself). Each of these already sets
// font-display: swap internally, which tells the browser to show text
// in a fallback font immediately and swap to the real one once it's
// downloaded, instead of leaving text invisible while fonts load.
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
// Geist Pixel - a single static weight (400/normal only), not a variable
// font, so this imports just that one weight's CSS rather than the bare
// package (which the two variable fonts above do instead).
import '@fontsource/geist-pixel/400.css'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
