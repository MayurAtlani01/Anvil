import React from 'react';
import { X, Loader2, AlertCircle, Sparkles } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  accentColor?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  accentColor = '#FF6845',
}) => {
  const { user, isAuthenticated, signIn, logout, isLoading, error, clearError } = useAuthStore();

  if (!isOpen) return null;

  const handleClose = () => {
    clearError();
    onClose();
  };

  const handleLogout = async () => {
    await logout();
    handleClose();
  };

  // Credentials are only ever entered on the ANVIL website.
  const handleSignIn = async (route: '/login' | '/register') => {
    if (await signIn(route)) {
      onSuccess?.();
      handleClose();
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(8px)',
        zIndex: 2147483647,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 380,
          background: 'var(--anvil-card-bg, #151515)',
          border: '1px solid var(--anvil-border, #2A2A2A)',
          borderRadius: 16,
          padding: 24,
          boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.8), 0 0 1px rgba(255, 255, 255, 0.1)',
          color: 'var(--anvil-text, #F5F5F5)',
          position: 'relative',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={handleClose}
          style={{
            position: 'absolute',
            top: 16,
            right: 16,
            background: 'none',
            border: 'none',
            color: 'var(--anvil-text-subtle, #737373)',
            cursor: 'pointer',
            padding: 4,
            borderRadius: 6,
            display: 'flex',
          }}
        >
          <X style={{ width: 16, height: 16 }} />
        </button>

        {/* If authenticated, show profile card */}
        {isAuthenticated && user ? (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: `${accentColor}20`,
                  border: `1.5px solid ${accentColor}60`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: accentColor,
                  fontWeight: 700,
                  fontSize: 18,
                }}
              >
                {(user.fullName || user.email || 'A').charAt(0).toUpperCase()}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--anvil-text, #F5F5F5)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {user.fullName || 'Anvil Scholar'}
                </h2>
                <p style={{ fontSize: 12, color: 'var(--anvil-text-muted, #A7A7A7)', margin: '2px 0 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {user.email}
                </p>
              </div>
            </div>

            <div
              style={{
                background: 'var(--anvil-card-bg-subtle, #1A1A1A)',
                border: '1px solid var(--anvil-border-subtle, #262626)',
                borderRadius: 10,
                padding: '12px 14px',
                marginBottom: 16,
                fontSize: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#888' }}>ANVIL ID</span>
                <span style={{ color: accentColor, fontWeight: 600, fontFamily: 'monospace' }}>{user.anvilId}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#888' }}>Email</span>
                <span style={{ color: 'var(--anvil-text, #F5F5F5)', fontWeight: 500 }}>{user.emailVerified ? 'Verified' : 'Not verified'}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSignIn('/login')}
                style={{
                  flex: 1,
                  padding: '9px 14px',
                  borderRadius: 8,
                  background: 'transparent',
                  border: '1px solid var(--anvil-border, #333)',
                  color: 'var(--anvil-text, #F5F5F5)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Reconnect
              </button>
              <button
                type="button"
                onClick={handleLogout}
                style={{
                  flex: 1,
                  padding: '9px 14px',
                  borderRadius: 8,
                  background: '#EF444415',
                  border: '1px solid #EF444440',
                  color: '#EF4444',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Header Emblem */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: `${accentColor}18`,
                  border: `1px solid ${accentColor}40`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: accentColor,
                }}
              >
                <Sparkles style={{ width: 16, height: 16 }} />
              </div>
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--anvil-text, #F5F5F5)' }}>
                  ANVIL ID
                </h2>
                <p style={{ fontSize: 11, color: 'var(--anvil-text-muted, #A7A7A7)', margin: 0 }}>
                  One ANVIL ID for the website and this extension
                </p>
              </div>
            </div>

            <p style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--anvil-text-muted, #A7A7A7)', margin: '16px 0' }}>
              You will sign in on the ANVIL website, then return here automatically.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSignIn('/login')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '9px 16px',
                  borderRadius: 9,
                  background: accentColor,
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isLoading && <Loader2 className="animate-spin" style={{ width: 15, height: 15 }} />}
                {isLoading ? 'Waiting for sign-in...' : 'Sign In'}
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSignIn('/register')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '9px 16px',
                  borderRadius: 9,
                  background: 'transparent',
                  color: 'var(--anvil-text, #F5F5F5)',
                  border: '1px solid var(--anvil-border, #333)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Create ANVIL ID
              </button>
            </div>
        </>
        )}

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              borderRadius: 8,
              background: 'rgba(255, 107, 107, 0.12)',
              border: '1px solid rgba(255, 107, 107, 0.3)',
              color: '#FF6B6B',
              fontSize: 11.5,
              marginTop: 14,
            }}
          >
            <AlertCircle style={{ width: 14, height: 14, flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
};

