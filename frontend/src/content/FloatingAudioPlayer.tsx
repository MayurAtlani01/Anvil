import React from 'react';
import { Pause, Play, X } from 'lucide-react';

interface FloatingAudioPlayerProps {
  isSpeaking: boolean;
  onPlayPause: () => void;
  onSpeedChange: (speed: number) => void;
  currentSpeed: number;
  /** Stops the voice and puts the player away. */
  onClose: () => void;
}

const SPEEDS = [1, 1.25, 1.5];

export const FloatingAudioPlayer: React.FC<FloatingAudioPlayerProps> = ({
  isSpeaking,
  onPlayPause,
  onSpeedChange,
  currentSpeed,
  onClose,
}) => (
  <div
    className="anvil-player"
    role="region"
    aria-label="ANVIL is reading the page aloud"
    onMouseDown={(e) => e.stopPropagation()}
  >
    <button
      type="button"
      className="anvil-player-main"
      aria-label={isSpeaking ? 'Pause' : 'Play'}
      title={isSpeaking ? 'Pause' : 'Play'}
      onClick={onPlayPause}
    >
      {isSpeaking ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
    </button>
    <div className="anvil-pills" role="group" aria-label="Speed">
      {SPEEDS.map((s) => (
        <button key={s} type="button" aria-pressed={currentSpeed === s} onClick={() => onSpeedChange(s)}>
          {s}×
        </button>
      ))}
    </div>
    <button type="button" className="anvil-card-x" aria-label="Stop" title="Stop" onClick={onClose}>
      <X size={16} />
    </button>
  </div>
);
