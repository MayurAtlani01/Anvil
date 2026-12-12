import React, { useState } from 'react';
import { Check, Copy, Database, HardDrive, KeyRound, Server } from 'lucide-react';
import {
  getApiBaseUrl,
  getWorkspaceId,
  setCustomApiBaseUrl,
  setWorkspaceId,
} from '@/services/studioApi';
import { useStudioStore } from '@/store/useStudioStore';

export const SettingsPage: React.FC = () => {
  const { capabilities, bootstrap } = useStudioStore();
  const [workspaceInput, setWorkspaceInput] = useState(getWorkspaceId());
  const [apiUrlInput, setApiUrlInput] = useState(getApiBaseUrl());
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(null);
    try {
      setWorkspaceId(workspaceInput);
      setCustomApiBaseUrl(apiUrlInput);
      await bootstrap();
      setSavedNotice('Settings saved and workspace re-synced with backend.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const handleCopyWorkspace = () => {
    navigator.clipboard.writeText(getWorkspaceId()).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white">Backend Capabilities & Architecture</h2>
        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-[#171B22] border border-[#252A34] p-3.5 space-y-1">
            <div className="text-[#9CA3AF] flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-[#34D399]" />
              <span>Database Dialect</span>
            </div>
            <div className="font-mono font-semibold text-white uppercase">
              {capabilities?.databaseDialect || 'Unknown'}
            </div>
            <div className="text-[11px] text-[#6B7280]">SQLite local dev / Neon PostgreSQL cloud</div>
          </div>

          <div className="rounded-xl bg-[#171B22] border border-[#252A34] p-3.5 space-y-1">
            <div className="text-[#9CA3AF] flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#34D399]" />
              <span>PDF Storage</span>
            </div>
            <div className="font-mono font-semibold text-white uppercase">
              {capabilities?.storageBackend || 'Unknown'}
            </div>
            <div className="text-[11px] text-[#6B7280]">Private storage adapter (no raw DB blobs)</div>
          </div>

          <div className="rounded-xl bg-[#171B22] border border-[#252A34] p-3.5 space-y-1">
            <div className="text-[#9CA3AF] flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-[#34D399]" />
              <span>AI & OCR Status</span>
            </div>
            <div
              className={`font-semibold ${
                capabilities?.aiConfigured ? 'text-[#34D399]' : 'text-amber-400'
              }`}
            >
              {capabilities?.aiConfigured
                ? `${capabilities.aiProvider} (${capabilities.aiModel})`
                : 'Unconfigured'}
            </div>
            <div className="text-[11px] text-[#6B7280] leading-snug">
              {capabilities?.multimodalNote || 'Check backend/.env'}
            </div>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#34D399]" />
          <h2 className="text-sm font-bold text-white">Workspace Sync & API Endpoint</h2>
        </div>

        <p className="text-xs text-[#9CA3AF] leading-relaxed">
          All Exam Studio subjects, uploaded PDFs, mock exams, attempts, and evaluations are scoped strictly to your Workspace Key. Keep the same Workspace Key to access your data across sessions against Neon PostgreSQL.
        </p>

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {savedNotice && (
          <div className="rounded-xl bg-[#34D399]/10 border border-[#34D399]/30 px-3 py-2 text-xs text-[#34D399]">
            {savedNotice}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">Workspace Key</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={workspaceInput}
                onChange={(e) => setWorkspaceInput(e.target.value)}
                className="flex-1 rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs font-mono text-white"
              />
              <button
                type="button"
                onClick={handleCopyWorkspace}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-[#E5E7EB]"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">FastAPI Backend URL</label>
            <input
              type="url"
              value={apiUrlInput}
              onChange={(e) => setApiUrlInput(e.target.value)}
              placeholder="http://127.0.0.1:8000"
              className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs font-mono text-white"
            />
          </div>
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90"
        >
          Save & Reconnect
        </button>
      </form>
    </div>
  );
};
