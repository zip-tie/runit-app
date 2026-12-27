import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@ui/styles/theme.css'
import '@ui/layout/Layout.css'
import '@ui/styles/status.css' // after Layout.css: the status colours must win over the plain button styles
import '@ui/styles/error.css'
import './App.css'
import { initRuntimeBundle } from '@backend'
import { App } from './App'
import { AppPrefsProvider } from './appSettings/AppPrefs'
import { RestApiProvider } from './remote/RestApi'
import { library } from './library/libraryStore'

// The user's own packages before the first screen, so that no project meets a device type it does not know.
void initRuntimeBundle().catch(() => undefined).then(() => library.start()).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppPrefsProvider>
        <RestApiProvider>
          <App />
        </RestApiProvider>
      </AppPrefsProvider>
    </StrictMode>,
  )
})
