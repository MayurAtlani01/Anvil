import React from 'react';
import { ArrowRight } from 'lucide-react';

interface AuthLayoutProps {
  headlineTop: string;
  headlineAccent: string;
  tagline?: string;
  headerPrompt: string;
  headerActionLabel: string;
  onHeaderAction: () => void;
  onLogoClick: () => void;
  children: React.ReactNode;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({
  headlineTop,
  headlineAccent,
  tagline = 'One identity. Every ANVIL experience.',
  headerPrompt,
  headerActionLabel,
  onHeaderAction,
  onLogoClick,
  children,
}) => {
  return (
    <div className="min-h-screen bg-[#111111] text-[#F5F5F5] flex flex-col">
      {/* Top Header */}
      <header className="w-full max-w-7xl mx-auto px-5 sm:px-8 md:px-12 py-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center gap-2.5 group focus:outline-none select-none cursor-pointer"
          aria-label="Back to ANVIL home"
        >
          <div className="w-8 h-8 rounded-lg bg-[#1D1D1D] border border-[#2A2A2A] p-1 flex items-center justify-center transition-transform group-hover:scale-105">
            <img
              src="/icons/a-logo.png"
              alt="ANVIL Logo"
              className="w-full h-full object-contain"
            />
          </div>
          <span className="font-extrabold text-base sm:text-lg tracking-[0.15em] text-[#F5F5F5] uppercase">
            ANVIL
          </span>
        </button>

        <div className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm">
          <span className="text-[#A7A7A7] hidden sm:inline">{headerPrompt}</span>
          <button
            type="button"
            onClick={onHeaderAction}
            className="inline-flex items-center gap-1.5 font-semibold text-[#FF6B5A] hover:text-[#FF7A6A] transition-colors cursor-pointer"
          >
            <span>{headerActionLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Two-Column Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 md:px-12 py-8 sm:py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Headline & Tagline */}
          <div className="lg:col-span-6 space-y-4 text-center lg:text-left">
            <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold tracking-tight leading-[1.08] text-[#F5F5F5]">
              <span className="block">{headlineTop}</span>
              <span className="block text-[#FF6B5A]">{headlineAccent}</span>
            </h1>
            <p className="text-base sm:text-lg text-[#A7A7A7] font-normal">
              {tagline}
            </p>
          </div>

          {/* Right Column: Auth Card */}
          <div className="lg:col-span-6 w-full max-w-[460px] mx-auto lg:ml-auto lg:mr-0">
            <div className="bg-[#1D1D1D] border border-[#2A2A2A] rounded-2xl p-6 sm:p-8 shadow-card">
              {children}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
