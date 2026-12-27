import React from 'react';
import { LucideIcon } from 'lucide-react';

interface AuthInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  icon: LucideIcon;
  error?: string;
}

export const AuthInput: React.FC<AuthInputProps> = ({
  id,
  label,
  icon: Icon,
  error,
  className = '',
  ...props
}) => {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <Icon
          className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
            error ? 'text-[#FF6B5A]' : 'text-[#737373]'
          }`}
          aria-hidden="true"
        />
        <input
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`anvil-auth-input w-full h-12 pl-11 pr-4 rounded-full bg-[#1B1B1B] border text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:outline-none transition-colors ${
            error
              ? 'border-[#FF6B5A] focus:border-[#FF6B5A]'
              : 'border-[#2A2A2A] focus:border-[#FF6B5A]'
          } ${className}`}
          {...props}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-[#FF6B5A] pl-4">
          {error}
        </p>
      )}
    </div>
  );
};
