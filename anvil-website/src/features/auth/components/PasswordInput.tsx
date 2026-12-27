import React, { useState } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  error?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  id,
  label,
  error,
  className = '',
  ...props
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <Lock
          className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
            error ? 'text-[#FF6B5A]' : 'text-[#737373]'
          }`}
          aria-hidden="true"
        />
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`anvil-auth-input w-full h-12 pl-11 pr-11 rounded-full bg-[#1B1B1B] border text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:outline-none transition-colors ${
            error
              ? 'border-[#FF6B5A] focus:border-[#FF6B5A]'
              : 'border-[#2A2A2A] focus:border-[#FF6B5A]'
          } ${className}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#F5F5F5] transition-colors cursor-pointer"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-[#FF6B5A] pl-4">
          {error}
        </p>
      )}
    </div>
  );
};
