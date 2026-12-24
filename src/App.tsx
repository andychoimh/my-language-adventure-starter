import { Navigate, Route, Routes } from 'react-router-dom'
import { HomePage } from './pages/HomePage'
import { ReaderPage } from './pages/ReaderPage'
import { SetupPage } from './pages/SetupPage'
import { SettingsPage } from './pages/SettingsPage'
import { SettingsGate } from './components/SettingsGate'
import { StoryLinkPage } from './pages/StoryLinkPage'
import { ParentPreviewPage } from './pages/ParentPreviewPage'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { READER_IDS } from './data/readers'

export default function App() {
  const { pathname } = useLocation()
  // Parent pages are in English; the reader and shelf use the story language.
  useEffect(() => {
    document.documentElement.lang = pathname === '/setup' || pathname === '/settings' || pathname === '/parent-preview' || pathname.startsWith('/s/') ? 'en' : 'zh-Hans'
  }, [pathname])
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      {READER_IDS.map((id) => (
        <Route key={id} path={'/' + id} element={<ReaderPage profile={id} />} />
      ))}
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/settings" element={<SettingsGate><SettingsPage /></SettingsGate>} />
      <Route path="/s/:token" element={<StoryLinkPage />} />
      <Route path="/parent-preview" element={<ParentPreviewPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
