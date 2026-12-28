import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/assets/styles/globals.css'
import { receiveInstall } from '@/features/workshop'
import App from './App.tsx'

receiveInstall()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
