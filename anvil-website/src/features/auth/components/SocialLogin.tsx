import React from 'react';

interface SocialLoginProps {
  onProviderClick?: (provider: 'google' | 'github') => void;
  disabled?: boolean;
}

export const SocialLogin: React.FC<SocialLoginProps> = ({
  onProviderClick,
  disabled = false,
}) => {
  return (
    <div className="space-y-4">
      <div className="relative flex items-center justify-center">
        <div className="w-full border-t border-[#2A2A2A]" />
        <span className="px-3 bg-[#1D1D1D] text-xs text-[#737373] select-none">
          or
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onProviderClick?.('google')}
          className="h-11 px-4 rounded-full bg-[#1B1B1B] hover:bg-[#222222] border border-[#2A2A2A] text-[#F5F5F5] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.6 12 2.6 6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c5.4 0 9-3.8 9-9.1 0-.6-.1-1.1-.2-1.6H12z"
            />
            <path
              fill="#34A853"
              d="M3.7 7.3l3.2 2.3C7.8 7.6 9.7 6.2 12 6.2c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.6 12 2.6c-3.7 0-6.9 2.1-8.3 4.7z"
            />
            <path
              fill="#FBBC05"
              d="M12 21.4c2.5 0 4.7-.8 6.2-2.3l-2.9-2.4c-.8.6-1.9 1-3.3 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.5 3.1 4.8 5.3 8.8 5.3z"
            />
            <path
              fill="#4285F4"
              d="M20.8 10.7H12v3.4h5.5c-.3 1.4-1.1 2.5-2.2 3.2l2.9 2.4c1.7-1.6 2.8-3.9 2.8-6.7 0-.8-.1-1.6-.2-2.3z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onProviderClick?.('github')}
          className="h-11 px-4 rounded-full bg-[#1B1B1B] hover:bg-[#222222] border border-[#2A2A2A] text-[#F5F5F5] text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.49-1.11-1.49-.91-.63.07-.62.07-.62 1 .07 1.53 1.05 1.53 1.05.9 1.56 2.35 1.11 2.92.85.09-.66.35-1.11.63-1.36-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.36 9.36 0 0 1 12 6.8c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.6.69.49A10.25 10.25 0 0 0 22 12.23C22 6.58 17.52 2 12 2z" />
          </svg>
          <span>Continue with GitHub</span>
        </button>
      </div>
    </div>
  );
};
