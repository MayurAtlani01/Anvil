import React from 'react';
import { Star } from 'lucide-react';

interface StarRatingProps {
  value: 1 | 2 | 3 | 4 | 5;
  onChange?: (rating: 1 | 2 | 3 | 4 | 5) => void;
  readonly?: boolean;
  size?: 'sm' | 'md';
}

export const StarRating: React.FC<StarRatingProps> = ({
  value,
  onChange,
  readonly = false,
  size = 'sm',
}) => {
  const iconSize = size === 'sm' ? 'w-3 h-3' : 'w-4 h-4';

  return (
    <div
      className="inline-flex items-center gap-0.5"
      role={readonly ? 'img' : 'radiogroup'}
      aria-label={`Personal difficulty rating: ${value} out of 5 stars`}
    >
      {([1, 2, 3, 4, 5] as const).map((star) => {
        const filled = star <= value;
        if (readonly) {
          return (
            <Star
              key={star}
              className={`${iconSize} ${
                filled ? 'text-amber-400 fill-amber-400' : 'text-zinc-500/40'
              }`}
            />
          );
        }
        return (
          <button
            key={star}
            type="button"
            onClick={() => onChange?.(star)}
            className="p-0.5 cursor-pointer hover:scale-110 transition-transform"
            title={`${star} ${star === 1 ? 'star' : 'stars'}`}
            aria-label={`Rate ${star} out of 5`}
          >
            <Star
              className={`${iconSize} ${
                filled
                  ? 'text-amber-400 fill-amber-400'
                  : 'text-zinc-500/50 hover:text-amber-300'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
};
