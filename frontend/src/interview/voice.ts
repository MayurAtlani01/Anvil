/** Speaking and listening with what Chrome has built in. */
import type { Interviewer } from '@/services/api/liveInterview';

const VOICE: Record<Interviewer, { pitch: number; rate: number; index: number }> = {
  people: { pitch: 1.15, rate: 1, index: 0 },
  tech: { pitch: 0.85, rate: 1.02, index: 1 },
  manager: { pitch: 1, rate: 0.95, index: 2 },
};

function pickVoice(index: number): SpeechSynthesisVoice | undefined {
  const english = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  const indian = english.filter((v) => /IN$/i.test(v.lang));
  const pool = indian.length ? indian : english;
  return pool[index % Math.max(1, pool.length)];
}

/** Resolves when the text was spoken, or at once if this computer cannot speak. */
export function speak(text: string, who: Interviewer, signal: AbortSignal): Promise<void> {
  if (!text || !('speechSynthesis' in window) || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    const { pitch, rate, index } = VOICE[who];
    Object.assign(utterance, { pitch, rate, lang: 'en-IN' });
    const voice = pickVoice(index);
    if (voice) utterance.voice = voice;
    // Chrome sometimes never reports the end.
    const timer = window.setTimeout(done, 4000 + text.length * 110);
    function done() {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      resolve();
    }
    function stop() {
      speechSynthesis.cancel();
      done();
    }
    signal.addEventListener('abort', stop);
    utterance.onend = done;
    utterance.onerror = done;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  });
}

export const canListen = () => 'webkitSpeechRecognition' in window;

const ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it from the icon in the address bar, or type.',
  'service-not-allowed': 'Voice typing is not available here. Please type.',
  'audio-capture': 'No microphone was found. Please type.',
  network: 'Voice typing needs internet. Please type for now.',
};

interface Listener {
  onFinal: (text: string) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
}

/** Listens until the returned function is called, also across Chrome's own time limit. */
export function listen({ onFinal, onInterim, onError }: Listener): () => void {
  const recognition = new (window as any).webkitSpeechRecognition();
  Object.assign(recognition, { continuous: true, interimResults: true, lang: 'en-IN' });
  let active = true;
  recognition.onresult = (event: any) => {
    if (!active) return;
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const text = event.results[i][0].transcript.trim();
      if (event.results[i].isFinal) onFinal(text);
      else interim += ` ${text}`;
    }
    onInterim(interim.trim());
  };
  recognition.onerror = (event: any) => {
    // Silence is not a failure; onend starts it again.
    if (!active || event.error === 'no-speech' || event.error === 'aborted') return;
    active = false;
    onError(ERRORS[event.error] ?? 'Voice typing stopped. Please type.');
  };
  recognition.onend = () => {
    if (active) window.setTimeout(() => active && recognition.start(), 250);
  };
  recognition.start();
  return () => {
    active = false;
    recognition.abort();
  };
}
