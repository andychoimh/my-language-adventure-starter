export type SpeakStatus = 'idle' | 'playing' | 'unavailable'

function pickMandarinVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const ranked = [
    (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase() === 'zh-sg',
    (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase() === 'zh-cn',
    (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase().startsWith('zh-cn'),
    (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase().startsWith('zh'),
    (voice: SpeechSynthesisVoice) => /chinese|mandarin|普通话|中文/i.test(voice.name),
  ]
  for (const match of ranked) {
    const found = voices.find(match)
    if (found) return found
  }
  return undefined
}

export function speakMandarin(
  text: string,
  onStatus: (status: SpeakStatus, detail?: string) => void,
): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    onStatus('unavailable', 'This browser cannot play speech. Read the pinyin aloud together.')
    return
  }

  const speakNow = () => {
    const voices = window.speechSynthesis.getVoices()
    const voice = pickMandarinVoice(voices)
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = voice?.lang || 'zh-CN'
    utterance.rate = 0.86
    utterance.pitch = 1
    if (voice) utterance.voice = voice
    utterance.onstart = () => onStatus('playing')
    utterance.onend = () => onStatus('idle')
    utterance.onerror = () => {
      onStatus('unavailable', 'The Mandarin voice did not start. Read the pinyin aloud together.')
    }
    if (!voice && voices.length > 0) {
      onStatus('playing', 'No Mandarin voice was found. The browser will try its best.')
    } else {
      onStatus('playing')
    }
    window.speechSynthesis.speak(utterance)
  }

  const voices = window.speechSynthesis.getVoices()
  if (voices.length === 0) {
    const handle = () => {
      window.speechSynthesis.removeEventListener('voiceschanged', handle)
      speakNow()
    }
    window.speechSynthesis.addEventListener('voiceschanged', handle)
    window.setTimeout(() => {
      window.speechSynthesis.removeEventListener('voiceschanged', handle)
      speakNow()
    }, 400)
    return
  }
  speakNow()
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel()
  }
}
