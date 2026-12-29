import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { DATA_OWNER_KEY } from '@/config/accountKeys';
import { useAuthStore } from '@/store/useAuthStore';
import { useThemeStore } from '@/store/useThemeStore';
import { Button } from '@/panel/ui';
import { LiveSession, liveInterview } from '@/services/api/liveInterview';
import { RoomReport } from './RoomReport';
import { RoomSetup } from './RoomSetup';
import { RoomTalk } from './RoomTalk';

const sessionInUrl = () => new URLSearchParams(window.location.search).get('session');

export const InterviewRoom: React.FC = () => {
  const [session, setSession] = useState<LiveSession | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(sessionInUrl()));
  const [error, setError] = useState('');

  useEffect(() => {
    void useThemeStore.getState().hydrate();
    void useAuthStore.getState().hydrate();
    // Nothing of one account may stay on screen for the next
    const onChange = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      const owner = changes[DATA_OWNER_KEY];
      if (owner?.oldValue && owner.oldValue !== owner.newValue) window.location.reload();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  const load = () => {
    const id = sessionInUrl();
    if (!id) return;
    setIsLoading(true);
    setError('');
    liveInterview
      .get(id)
      .then(setSession, (err) => setError(err.message))
      .finally(() => setIsLoading(false));
  };
  useEffect(load, []);

  /** Kept in the address, so a reload goes on where it stopped. */
  const open = (next: LiveSession) => {
    window.history.replaceState({}, '', `?session=${encodeURIComponent(next.id)}`);
    setSession(next);
    window.scrollTo(0, 0);
  };

  if (isLoading || error) {
    return (
      <main className="min-h-screen grid place-content-center justify-items-center gap-4 p-6 text-center">
        {isLoading ? <Loader2 className="w-8 h-8 animate-spin text-accent" aria-label="Loading" /> : <p>{error}</p>}
        {error && <Button onClick={load}>Try Again</Button>}
      </main>
    );
  }
  if (!session) return <RoomSetup onStart={open} />;
  if (session.status === 'completed') return <RoomReport session={session} onRepeat={open} />;
  return <RoomTalk key={session.id} session={session} onChange={setSession} />;
};
