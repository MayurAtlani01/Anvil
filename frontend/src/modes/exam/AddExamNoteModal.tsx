import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { useToastStore } from '@/store/useToastStore';
import { RevisionNote } from '@/types';

interface AddExamNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveNote: (note: RevisionNote) => Promise<RevisionNote>;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

export const AddExamNoteModal: React.FC<AddExamNoteModalProps> = ({
  isOpen,
  onClose,
  onSaveNote,
  isDark,
  accentColor,
  contrastText,
}) => {
  const { addToast } = useToastStore();
  const [activeTab, setActiveTab] = useState<'create' | 'feed'>('create');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('General');
  const [topic, setTopic] = useState('');
  const [summary, setSummary] = useState('');
  const [points, setPoints] = useState('');
  const [remoteFeedUrl, setRemoteFeedUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleCreate = async () => {
    if (!title.trim()) return;
    setIsSaving(true);
    try {
      await onSaveNote({
        id: `rev-${Date.now()}`,
        title: title.trim(),
        subject: subject.trim() || 'General',
        topic: topic.trim() || 'Core',
        summary: summary.trim(),
        keyPoints: points
          .split('\n')
          .map((p) => p.trim())
          .filter((p) => p.length > 0),
      });
      setIsSaving(false);
      setTitle('');
      setSummary('');
      setPoints('');
      onClose();
      addToast({ type: 'success', message: 'Saved to repository.' });
    } catch {
      setIsSaving(false);
      addToast({ type: 'error', message: 'Failed to save item.' });
    }
  };

  const handleSaveFeed = () => {
    if (!remoteFeedUrl.trim()) return;
    onClose();
    setRemoteFeedUrl('');
    addToast({ type: 'success', message: 'Feed connected.' });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Notes Source"
      description="Create personal study notes or connect an external repository feed."
      footer={
        activeTab === 'create' ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
                isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isSaving || !title.trim()}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save to Repository</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onClose}
              className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
                isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveFeed}
              disabled={!remoteFeedUrl.trim()}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Connect Source</span>
            </button>
          </>
        )
      }
    >
      <div className="space-y-3 text-xs">
        <div
          className={`flex rounded-lg p-1 border ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            style={
              activeTab === 'create'
                ? { color: accentColor, borderColor: `${accentColor}40` }
                : undefined
            }
            className={`flex-1 py-1 text-xs font-semibold rounded ${
              activeTab === 'create'
                ? isDark
                  ? 'bg-[#17191C] border'
                  : 'bg-[#FFFFFF] border shadow-xs'
                : isDark
                ? 'text-[#A7A9AD]'
                : 'text-[#6B7280]'
            }`}
          >
            Personal Study Note
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            style={
              activeTab === 'feed'
                ? { color: accentColor, borderColor: `${accentColor}40` }
                : undefined
            }
            className={`flex-1 py-1 text-xs font-semibold rounded ${
              activeTab === 'feed'
                ? isDark
                  ? 'bg-[#17191C] border'
                  : 'bg-[#FFFFFF] border shadow-xs'
                : isDark
                ? 'text-[#A7A9AD]'
                : 'text-[#6B7280]'
            }`}
          >
            Connect Repository Feed
          </button>
        </div>

        {activeTab === 'create' ? (
          <div className="space-y-2.5">
            <div>
              <label
                className={`block text-[11px] font-semibold mb-1 ${
                  isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'
                }`}
              >
                Note Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Operating Systems: Process Scheduling"
                className={`w-full p-2 rounded-md text-xs focus:outline-none border ${
                  isDark
                    ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                    : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
                }`}
                style={{ outlineColor: accentColor }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  className={`block text-[11px] font-semibold mb-1 ${
                    isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'
                  }`}
                >
                  Subject / Category
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Computer Science"
                  className={`w-full p-2 rounded-md text-xs focus:outline-none border ${
                    isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
                  }`}
                  style={{ outlineColor: accentColor }}
                />
              </div>
              <div>
                <label
                  className={`block text-[11px] font-semibold mb-1 ${
                    isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'
                  }`}
                >
                  Topic Tag
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. CPU Scheduling"
                  className={`w-full p-2 rounded-md text-xs focus:outline-none border ${
                    isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
                  }`}
                  style={{ outlineColor: accentColor }}
                />
              </div>
            </div>

            <div>
              <label
                className={`block text-[11px] font-semibold mb-1 ${
                  isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'
                }`}
              >
                Summary / Content
              </label>
              <textarea
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Enter detailed content..."
                rows={3}
                className={`w-full p-2 rounded-md text-xs focus:outline-none resize-none border ${
                  isDark
                    ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                    : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
                }`}
                style={{ outlineColor: accentColor }}
              />
            </div>

            <div>
              <label
                className={`block text-[11px] font-semibold mb-1 ${
                  isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'
                }`}
              >
                Key Takeaways (one per line)
              </label>
              <textarea
                value={points}
                onChange={(e) => setPoints(e.target.value)}
                placeholder={'Key point 1\nKey point 2'}
                rows={2}
                className={`w-full p-2 rounded-md text-xs focus:outline-none resize-none border ${
                  isDark
                    ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                    : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
                }`}
                style={{ outlineColor: accentColor }}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label
                className={`block text-[11px] font-semibold mb-1 ${
                  isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'
                }`}
              >
                Remote JSON / REST Feed URL
              </label>
              <input
                type="url"
                value={remoteFeedUrl}
                onChange={(e) => setRemoteFeedUrl(e.target.value)}
                placeholder="https://raw.githubusercontent.com/.../notes.json"
                className={`w-full p-2 rounded-md text-xs font-mono focus:outline-none border ${
                  isDark
                    ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                    : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
                }`}
                style={{ outlineColor: accentColor }}
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
