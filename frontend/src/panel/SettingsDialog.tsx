import React, { useEffect, useState } from 'react';
import { ArrowLeft, BarChart3, Check, ChevronRight } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { Progress } from '@/components/Progress';
import { APIConfig } from '@/services/api/aiService';
import { storage } from '@/services/storage/storage';
import { PRESET_ACCENT_COLORS, useThemeStore } from '@/store/useThemeStore';
import { useToastStore } from '@/store/useToastStore';
import { cn } from '@/utils/cn';
import { Button, TextField } from './ui';

interface SettingsDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Look, name, study stats, shortcuts and the server address, all in one place. */
export const SettingsDialog: React.FC<SettingsDialogProps> = ({ isOpen, onClose }) => {
  const { theme, accentColor, setTheme, setAccentColor } = useThemeStore();
  const { addToast } = useToastStore();
  const [showStats, setShowStats] = useState(false);
  const [name, setName] = useState('');
  const [api, setApi] = useState<APIConfig>({ backendUrl: '', apiKey: '' });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setShowStats(false);
    storage.get<string>('anvil_user_name', '').then((saved) => setName(saved || ''));
    storage.get<APIConfig>('anvil_api_config', {}).then((saved) => setApi(saved || {}));
  }, [isOpen]);

  const save = async () => {
    setIsSaving(true);
    try {
      await Promise.all([storage.set('anvil_api_config', api), storage.set('anvil_user_name', name.trim())]);
      addToast({ type: 'success', message: 'Settings saved' });
      onClose();
    } catch {
      addToast({ type: 'error', message: 'Could not save. Try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  if (showStats) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={name.trim() ? `${name.trim()}'s progress` : 'Your progress'}
      >
        <Progress />
        <Button kind="quiet" icon={ArrowLeft} className="mt-3 -ml-3" onClick={() => setShowStats(false)}>
          Settings
        </Button>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Settings"
      footer={
        <Button kind="main" wide disabled={isSaving} onClick={() => void save()}>
          Save
        </Button>
      }
    >
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setShowStats(true)}
          className="w-full h-12 px-4 rounded-xl border border-line bg-raised flex items-center gap-3 text-sm font-bold hover:border-accent transition"
        >
          <BarChart3 className="w-5 h-5 text-accent" />
          Your progress
          <ChevronRight className="w-4 h-4 ml-auto text-soft" />
        </button>

        <div>
          <h3 className="text-xs font-bold text-soft mb-2">Theme</h3>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-raised">
            {(['dark', 'light'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={theme === option}
                onClick={() => void setTheme(option)}
                className={cn(
                  'h-9 rounded-full text-sm font-bold capitalize transition',
                  theme === option ? 'bg-ink text-canvas' : 'text-soft hover:text-ink',
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-xs font-bold text-soft mb-2">Colour</h3>
          <div className="flex flex-wrap items-center gap-2.5">
            {PRESET_ACCENT_COLORS.map((preset) => {
              const isOn = accentColor.toLowerCase() === preset.color.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-label={preset.name}
                  aria-pressed={isOn}
                  title={preset.name}
                  onClick={() => void setAccentColor(preset.color)}
                  className="w-8 h-8 rounded-full grid place-items-center transition hover:scale-110"
                  style={{ backgroundColor: preset.color }}
                >
                  {isOn && <Check className="w-4 h-4 text-[#111111]" strokeWidth={3} />}
                </button>
              );
            })}
            <label
              title="Pick any colour"
              className="relative w-8 h-8 rounded-full overflow-hidden cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
              style={{ background: 'conic-gradient(#ff5a5a, #ffd54a, #4ade80, #38bdf8, #a78bfa, #ff5a5a)' }}
            >
              <input
                type="color"
                aria-label="Pick any colour"
                value={/^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : '#FF6845'}
                onChange={(e) => void setAccentColor(e.target.value)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </label>
          </div>
        </div>

        <TextField label="Your name" value={name} onChange={(e) => setName(e.target.value)} />

        <details className="group">
          <summary className="flex items-center justify-between cursor-pointer list-none text-sm font-bold">
            Shortcuts
            <ChevronRight className="w-4 h-4 text-soft transition-transform group-open:rotate-90" />
          </summary>
          <dl className="mt-3 space-y-2 text-sm text-soft">
            <div className="flex justify-between">
              <dt>Search</dt>
              <dd className="font-bold text-ink">Ctrl K</dd>
            </div>
            <div className="flex justify-between">
              <dt>Close a window</dt>
              <dd className="font-bold text-ink">Esc</dd>
            </div>
          </dl>
        </details>

        <details className="group">
          <summary className="flex items-center justify-between cursor-pointer list-none text-sm font-bold">
            For developers
            <ChevronRight className="w-4 h-4 text-soft transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-3 space-y-4">
            <TextField
              label="Server address"
              placeholder="Leave empty for the normal one"
              value={api.backendUrl || ''}
              onChange={(e) => setApi({ ...api, backendUrl: e.target.value })}
            />
            <TextField
              label="AI key, optional"
              type="password"
              autoComplete="off"
              value={api.apiKey || ''}
              onChange={(e) => setApi({ ...api, apiKey: e.target.value })}
            />
          </div>
        </details>
      </div>
    </Modal>
  );
};
