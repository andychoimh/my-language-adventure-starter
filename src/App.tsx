import { Navigate, Route, Routes } from 'react-router-dom'
import { HomePage } from './pages/HomePage'
import { LandingPage } from './pages/LandingPage'
import { IS_SHOWCASE } from './lib/siteMode'
import { ReaderPage } from './pages/ReaderPage'
import { SetupPage } from './pages/SetupPage'
import { SettingsPage } from './pages/SettingsPage'
import { SettingsGate } from './components/SettingsGate'
import { StoryLinkPage } from './pages/StoryLinkPage'
import { ParentPreviewPage } from './pages/ParentPreviewPage'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { READER_IDS } from './data/readers'
import { scrollPageToTop } from './lib/scrollPageToTop'
import { AnalyticsConsent } from './components/AnalyticsConsent'
import { PrivacyPage } from './pages/PrivacyPage'

export default function App() {
  const { pathname, hash } = useLocation()
  // Parent pages are in English; the reader and shelf use the story language.
  useEffect(() => {
    if (hash) {
      const id = decodeURIComponent(hash.slice(1))
      const jump = () => document.getElementById(id)?.scrollIntoView({ behavior: 'auto', block: 'start' })
      jump()
      const t1 = window.setTimeout(jump, 80)
      const t2 = window.setTimeout(jump, 320)
      return () => {
        window.clearTimeout(t1)
        window.clearTimeout(t2)
      }
    }
    scrollPageToTop()
  }, [pathname, hash])

  useEffect(() => {
    document.documentElement.lang = (IS_SHOWCASE && pathname === '/') || pathname === '/privacy' || pathname === '/setup' || pathname === '/settings' || pathname === '/parent-preview' || pathname.startsWith('/s/') ? 'en' : 'zh-Hans'
  }, [pathname])
  return (
    <>
    <Routes>
      <Route path="/" element={IS_SHOWCASE ? <LandingPage /> : <HomePage />} />
      {IS_SHOWCASE ? <Route path="/demo" element={<HomePage variant="demo" />} /> : null}
      {READER_IDS.map((id) => (
        <Route key={id} path={'/' + id} element={<ReaderPage profile={id} />} />
      ))}
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/settings" element={<SettingsGate><SettingsPage /></SettingsGate>} />
      <Route path="/s/:token" element={<StoryLinkPage />} />
      {IS_SHOWCASE ? <Route path="/privacy" element={<PrivacyPage />} /> : null}
      <Route path="/parent-preview" element={<ParentPreviewPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
      {IS_SHOWCASE ? <AnalyticsConsent /> : null}
    </>
  )
}
