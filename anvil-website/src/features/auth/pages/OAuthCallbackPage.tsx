import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice, Mood } from '../components/ForgeAuthLayout';
import { OAuthProvider, finishOAuth, takeOAuthQuery } from '../services/authService';
import { afterLoginPath, authQuery, returnToExtension } from '../services/extensionBridge';

interface OAuthCallbackPageProps {
  provider: OAuthProvider;
  onNavigate: (path: string) => void;
}

const NAMES: Record<OAuthProvider, string> = { google: 'Google', github: 'GitHub' };

const STAGE: Record<Mood, { lead: string; word: string }> = {
  idle: { lead: 'Checking.', word: 'HOLD ON.' },
  bad: { lead: 'Hmm.', word: 'NOPE.' },
  good: { lead: 'You’re in.', word: 'LET’S GO.' },
};

export const OAuthCallbackPage: React.FC<OAuthCallbackPageProps> = ({ provider, onNavigate }) => {
  const [message, setMessage] = useState(`Signing in with ${NAMES[provider]}...`);
  const [mood, setMood] = useState<Mood>('idle');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // the code is single-use
    started.current = true;

    const params = new URLSearchParams(window.location.search);
    const [code, state] = [params.get('code'), params.get('state')];
    // Take the code out of the address bar, and put back what the extension or the Studio asked for.
    window.history.replaceState({}, '', window.location.pathname + takeOAuthQuery());

    const finish = async () => {
      if (!code || !state) throw new Error(`The ${NAMES[provider]} sign-in was cancelled.`);
      await finishOAuth(provider, code, state);
      setMood('good');
      setMessage('You are signed in.');
      if (await returnToExtension()) return;
      window.setTimeout(() => onNavigate(afterLoginPath()), 900);
    };
    finish().catch((err) => {
      setMessage(err?.message || 'The sign-in did not work. Please try again.');
      setMood('bad');
    });
  }, []);

  return (
    <ForgeAuthLayout
      {...STAGE[mood]}
      mood={mood}
      headerPrompt="Back to"
      headerActionLabel="Log In"
      onHeaderAction={() => onNavigate(`/login${authQuery()}`)}
      onLogoClick={() => onNavigate('/')}
    >
      <div className="space-y-4">
        <ForgeNotice>{message}</ForgeNotice>
        {mood === 'bad' && (
          <ForgeButton type="button" onClick={() => onNavigate(`/login${authQuery()}`)}>
            <span>Back to Log In</span>
            <ArrowRight className="w-4 h-4" />
          </ForgeButton>
        )}
      </div>
    </ForgeAuthLayout>
  );
};
