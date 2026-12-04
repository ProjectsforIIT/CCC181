import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App'
import { captureCallback } from './features/auth/callback-link'
import { createAppSupabase } from './lib/supabase'
import './style.css'

const callback = captureCallback(window.location, window.history)

const client = createAppSupabase()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App client={client} callback={callback} />
    </BrowserRouter>
  </StrictMode>,
)
