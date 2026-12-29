import React from 'react';
import { useAuthStore } from '@/store/useAuthStore';
import { Button } from '@/panel/ui';
import { Modal } from './Modal';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose }) => {
  const { user, isAuthenticated, signIn, logout, isLoading, error, clearError } = useAuthStore();

  const handleClose = () => {
    clearError();
    onClose();
  };

  // Credentials are only ever entered on the ANVIL website.
  const handleSignIn = async (route: '/login' | '/register') => {
    if (await signIn(route)) handleClose();
  };

  const signedIn = isAuthenticated && user;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={signedIn ? user.fullName || 'My ANVIL ID' : 'Sign in'}
      maxWidth="sm"
    >
      {signedIn ? (
        <>
          <p className="text-sm text-soft truncate">
            {user.email}
            {!user.emailVerified && ', not verified yet'}
          </p>
          <p className="mt-1 text-sm text-soft">
            ANVIL ID <span className="font-bold text-accent">{user.anvilId}</span>
          </p>
          <div className="grid grid-cols-2 gap-2 mt-5 mb-2">
            <Button disabled={isLoading} onClick={() => handleSignIn('/login')}>
              {isLoading ? 'Waiting…' : 'Sign In Again'}
            </Button>
            <Button
              onClick={async () => {
                await logout();
                handleClose();
              }}
            >
              Sign Out
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-soft">
            The website opens. Sign in there and you are signed in here too.
          </p>
          <div className="space-y-2 mt-5 mb-2">
            <Button kind="main" wide disabled={isLoading} onClick={() => handleSignIn('/login')}>
              {isLoading ? 'Waiting for the website…' : 'Sign In'}
            </Button>
            <Button wide disabled={isLoading} onClick={() => handleSignIn('/register')}>
              Create ANVIL ID
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="mb-2 text-sm text-rose-500">
          {error}
        </p>
      )}
    </Modal>
  );
};
