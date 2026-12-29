import React from 'react';
import { Bookmark as BookmarkIcon } from 'lucide-react';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { useToastStore } from '@/store/useToastStore';
import { ContentType } from '@/types';
import { IconButton } from '@/panel/ui';

interface BookmarkButtonProps {
  contentId?: string;
  url: string;
  title: string;
  snippet?: string;
  contentType: ContentType;
  tags?: string[];
  className?: string;
}

export const BookmarkButton: React.FC<BookmarkButtonProps> = ({
  contentId,
  url,
  title,
  snippet,
  contentType,
  tags,
  className,
}) => {
  const { isBookmarked, toggleBookmark } = useBookmarksStore();
  const { addToast } = useToastStore();

  const bookmarked = isBookmarked(contentId || url);

  const handleToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const result = await toggleBookmark({
      contentId,
      url,
      title,
      snippet,
      contentType,
      tags,
    });

    addToast({
      type: result ? 'success' : 'info',
      message: result ? 'Saved' : 'Removed from saved',
    });
  };

  return (
    <IconButton
      icon={BookmarkIcon}
      label={bookmarked ? 'Remove from saved' : 'Save'}
      on={bookmarked}
      className={className}
      onClick={handleToggle}
    />
  );
};
