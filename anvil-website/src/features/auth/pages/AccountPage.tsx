import React, { useEffect, useState } from 'react';
import { CheckCircle2, Laptop, LogOut, Mail, Puzzle } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice } from '../components/ForgeAuthLayout';
import {
  ActiveSession,
  AnvilUser,
  getCurrentUser,
  getLibraryCounts,
  LibraryCounts,
  listActiveSessions,
  logoutAllSessions,
  logoutUser,
  resendVerification,
} from '../services/authService';
import { connectExtension, ExtensionStatus, getExtensionStatus } from '../services/extensionBridge';

interface AccountPageProps {
  onNavigate: (path: string) => void;
}

export const AccountPage: React.FC<AccountPageProps> = ({ onNavigate }) => {
  const [user, setUser] = useState<AnvilUser | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [counts, setCounts] = useState<LibraryCounts | null>(null);
  const [copied, setCopied] = useState(false);
  const [extension, setExtension] = useState<ExtensionStatus | null>(null);

  useEffect(() => {
    let active = true;
    getExtensionStatus().then((status) => active && setExtension(status));
    (async () => {
      try {
        const [u, s] = await Promise.all([getCurrentUser(), listActiveSessions()]);
        if (active) {
          setUser(u);
          setSessions(s);
          setLoading(false);
        }
        // The numbers are a bonus: the page works without them.
        const c = await getLibraryCounts().catch(() => null);
        if (active) setCounts(c);
      } catch (err: any) {
        if (active) setError(err?.message || 'Please log in to view your ANVIL ID.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const endSession = async (action: () => Promise<void>) => {
    try {
      await action();
      onNavigate('/login');
    } catch (err: any) {
      setNotice(err?.message || 'Could not log out. Please try again.');
    }
  };
  const handleLogout = () => endSession(logoutUser);
  const handleLogoutAll = () => endSession(logoutAllSessions);

  const handleResend = async () => {
    if (!user) return;
    try {
      await resendVerification(user.email);
      setNotice('Verification email sent. Check your inbox.');
    } catch (err: any) {
      setNotice(err?.message || 'Could not send the verification email.');
    }
  };

  const handleConnectExtension = async () => {
    const result = await connectExtension();
    if (result?.ok) {
      setExtension({ installed: true, signedIn: true, anvilId: result.anvilId });
      setSessions(await listActiveSessions().catch(() => sessions));
      setNotice('The ANVIL extension is connected.');
    } else {
      setNotice(result?.error || 'The extension could not be reached. Open it and choose Sign In.');
    }
  };

  const handleCopy = async () => {
    if (!user) return;
    try {
      await navigator.clipboard.writeText(user.anvilId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setNotice('Could not copy. Select the ID and copy it instead.');
    }
  };

  const firstName = user?.fullName?.trim().split(/\s+/)[0];
  const stage = loading
    ? { lead: 'Heating up', word: 'WAIT.' }
    : !user
    ? { lead: 'You’re not', word: 'LOGGED IN.' }
    : { lead: copied ? 'Copied!' : firstName ? `Hey ${firstName}, you’re` : 'You’re', word: user.anvilId };

  const extensionConnected = Boolean(user && extension?.anvilId === user.anvilId);

  return (
    <ForgeAuthLayout
      {...stage}
      mood="idle"
      onWordClick={user ? handleCopy : undefined}
      headerPrompt="Back to"
      headerActionLabel="ANVIL Home"
      onHeaderAction={() => onNavigate('/')}
      onLogoClick={() => onNavigate('/')}
    >
      {loading ? null : !user ? (
        <div className="space-y-4">
          <ForgeNotice>{error || 'Please log in to continue.'}</ForgeNotice>
          <ForgeButton type="button" onClick={() => onNavigate('/login')}>
            Log In
          </ForgeButton>
        </div>
      ) : (
        <div className="space-y-5">
          {counts && (
            <dl className="grid grid-cols-3 text-center">
              {Object.entries(counts).map(([name, value]) => (
                <div key={name} className="flex flex-col-reverse">
                  <dt className="text-sm text-[#C9C9C9]">{name}</dt>
                  <dd className="font-black tracking-[-0.06em] leading-none text-5xl md:text-6xl text-[#FF6B5A]">{value}</dd>
                </div>
              ))}
            </dl>
          )}

          <ul className="rounded-2xl bg-[#1B1B1B] border border-[#2A2A2A] divide-y divide-[#2A2A2A] text-sm">
            <li className="flex items-center gap-3 px-4 py-3.5">
              <Mail className="w-5 h-5 text-[#FF6B5A] shrink-0" />
              <span className="flex-1 min-w-0 truncate">{user.email}</span>
              {user.emailVerified ? (
                <span className="inline-flex items-center gap-1 text-[#34D399] font-semibold">
                  <CheckCircle2 className="w-4 h-4" /> Verified
                </span>
              ) : (
                <button type="button" onClick={handleResend} className="shrink-0 font-semibold text-[#FF6B5A] hover:text-[#FF7A6A] cursor-pointer">
                  Verify email
                </button>
              )}
            </li>
            {extension && (
              <li className="flex items-center gap-3 px-4 py-3.5">
                <Puzzle className="w-5 h-5 text-[#FF6B5A] shrink-0" />
                <span className="flex-1">Chrome extension</span>
                {extensionConnected ? (
                  <span className="inline-flex items-center gap-1 text-[#34D399] font-semibold">
                    <CheckCircle2 className="w-4 h-4" /> Connected
                  </span>
                ) : (
                  <button type="button" onClick={handleConnectExtension} className="shrink-0 font-semibold text-[#FF6B5A] hover:text-[#FF7A6A] cursor-pointer">
                    Connect Extension
                  </button>
                )}
              </li>
            )}
          </ul>

          <div>
            <h2 className="font-extrabold tracking-tight mb-2">Active Sessions ({sessions.length})</h2>
            <ul className="space-y-2 max-h-36 overflow-y-auto text-sm">
              {sessions.map((s) => {
                const Icon = s.platform === 'extension' ? Puzzle : Laptop;
                return (
                  <li key={s.id} className="flex items-center gap-3">
                    <Icon className="w-4 h-4 text-[#FF6B5A] shrink-0" />
                    <span className="capitalize">{s.platform}</span>
                    <span className="text-[#A7A7A7]">
                      {s.is_current ? 'this device' : `since ${new Date(s.created_at).toLocaleDateString()}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {notice && <ForgeNotice>{notice}</ForgeNotice>}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleLogout}
              className="h-12 rounded-2xl bg-[#1B1B1B] hover:bg-[#222222] border border-[#2A2A2A] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" /> Log Out
            </button>
            <button
              type="button"
              onClick={handleLogoutAll}
              className="h-12 rounded-2xl border border-[#FF6B5A]/40 hover:bg-[#FF6B5A]/15 text-[#FF6B5A] text-sm font-semibold cursor-pointer"
            >
              Log Out All Devices
            </button>
          </div>
        </div>
      )}
    </ForgeAuthLayout>
  );
};
