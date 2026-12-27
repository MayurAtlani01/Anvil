import React, { useEffect, useState } from 'react';
import { ShieldCheck, LogOut, Laptop, CheckCircle2, AlertCircle } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout';
import {
  ActiveSession,
  AnvilUser,
  getCurrentUser,
  listActiveSessions,
  logoutAllSessions,
  logoutUser,
} from '../services/authService';
import '../auth.css';

interface AccountPageProps {
  onNavigate: (path: string) => void;
}

export const AccountPage: React.FC<AccountPageProps> = ({ onNavigate }) => {
  const [user, setUser] = useState<AnvilUser | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [u, s] = await Promise.all([getCurrentUser(), listActiveSessions()]);
        if (active) {
          setUser(u);
          setSessions(s);
        }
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

  const handleLogout = async () => {
    await logoutUser();
    onNavigate('/login');
  };

  const handleLogoutAll = async () => {
    await logoutAllSessions();
    onNavigate('/login');
  };

  return (
    <AuthLayout
      headlineTop="Your"
      headlineAccent={user ? user.anvilId : 'ANVIL ID.'}
      tagline="Unified identity across ANVIL Website and Chrome Extension."
      headerPrompt="Back to"
      headerActionLabel="ANVIL Home"
      onHeaderAction={() => onNavigate('/')}
      onLogoClick={() => onNavigate('/')}
    >
      {loading ? (
        <div className="py-8 text-center text-sm text-[#A7A7A7]">Loading ANVIL ID...</div>
      ) : error || !user ? (
        <div className="space-y-4 text-center">
          <AlertCircle className="w-8 h-8 text-[#FF6B5A] mx-auto" />
          <p className="text-sm text-[#A7A7A7]">{error || 'Not signed in.'}</p>
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="w-full h-11 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] text-[#111111] font-bold text-sm cursor-pointer"
          >
            Log In to ANVIL ID
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-[#2A2A2A] pb-4">
            <div>
              <p className="text-xs text-[#737373]">ANVIL ID</p>
              <p className="text-base font-bold text-[#FF6B5A] font-mono">{user.anvilId}</p>
              <p className="text-sm font-medium text-[#F5F5F5] mt-1">{user.fullName || user.email}</p>
              <p className="text-xs text-[#A7A7A7]">{user.email}</p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              {user.emailVerified ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" /> Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[#A7A7A7]">
                  <ShieldCheck className="w-4 h-4" /> Unverified
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#A7A7A7] uppercase tracking-wider">
              Active Sessions ({sessions.length})
            </p>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-xl bg-[#1B1B1B] border border-[#2A2A2A] px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <Laptop className="w-4 h-4 text-[#FF6B5A]" />
                    <div>
                      <p className="text-[#F5F5F5] font-medium capitalize">{s.platform}</p>
                      <p className="text-[#737373] truncate max-w-[200px]">
                        {s.device_info || 'Active session'}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              onClick={handleLogout}
              className="h-11 rounded-full bg-[#1B1B1B] hover:bg-[#222222] border border-[#2A2A2A] text-[#F5F5F5] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Log Out</span>
            </button>
            <button
              type="button"
              onClick={handleLogoutAll}
              className="h-11 rounded-full bg-[#FF6B5A]/15 hover:bg-[#FF6B5A]/25 border border-[#FF6B5A]/40 text-[#FF6B5A] text-xs font-semibold cursor-pointer"
            >
              Log Out All Devices
            </button>
          </div>
        </div>
      )}
    </AuthLayout>
  );
};
