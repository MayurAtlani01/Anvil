import React, { useState } from 'react';
import {
  ArrowRight,
  Bookmark as BookmarkIcon,
  Check,
  Copy,
  Layers,
  Loader2,
  Pause,
  Play,
  Square,
  StickyNote,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useReadingStore } from '@/store/useReadingStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { useFlashcardsStore } from '@/store/useFlashcardsStore';
import { useNotesStore } from '@/store/useNotesStore';
import { useToastStore } from '@/store/useToastStore';
import { AIResponse } from '@/components/AIResponse';
import { FlashcardReview } from '@/components/FlashcardReview';
import { Notes } from '@/components/Notes';
import { selectDueFlashcardsForDeck } from '@/utils/sprint4Helpers';
import { ReadingSectionId, resolveReadingSection } from '@/utils/readingNav';
import { HOME_VIEW } from '@/store/useModeStore';
import { loadActivePage } from './activePage';
import { Button, Card, Chips, Empty, Headline, IconButton, Page, Switch, Tile } from './ui';

const SPEEDS = ['0.8', '1', '1.25', '1.5'] as const;
const NO_PAGE = 'Open a web page first. Refresh it if it was already open.';

export interface ReadingPagesProps {
  subView: string;
  searchQuery: string;
  pageToolsOn: boolean;
  onOpen: (section: ReadingSectionId | typeof HOME_VIEW) => void;
  onTogglePageTools: (on: boolean) => void;
}

/** Reads the open page first, so summary and audio always belong to what the user sees. */
function usePageActions() {
  const { addToast } = useToastStore();

  const withPage = async (action: () => unknown) => {
    if (await loadActivePage()) await action();
    else addToast({ type: 'warning', message: NO_PAGE });
  };

  return {
    summarise: () => withPage(() => useReadingStore.getState().generateSummary()),
    listen: () => withPage(() => useReadingStore.getState().startTTS()),
  };
}

const ReadingHome: React.FC<Omit<ReadingPagesProps, 'subView' | 'searchQuery'>> = ({
  pageToolsOn,
  onOpen,
  onTogglePageTools,
}) => {
  const isSpeaking = useReadingStore((s) => s.isSpeaking);
  const stopTTS = useReadingStore((s) => s.stopTTS);
  const notes = useNotesStore((s) => s.notes);
  const bookmarks = useBookmarksStore((s) => s.bookmarks);
  const cards = useFlashcardsStore((s) => s.flashcards);
  const due = selectDueFlashcardsForDeck(cards).length;
  const { summarise, listen } = usePageActions();

  return (
    <div className="px-4 pb-6">
      <Headline lead="Too long?" word="CUT IT." />
      <Button
        kind="main"
        wide
        iconAfter={ArrowRight}
        className="mt-4"
        onClick={() => {
          onOpen('summary');
          void summarise();
        }}
      >
        Summarise This Page
      </Button>
      <div className="grid grid-cols-2 gap-2.5 mt-3">
        <Tile
          icon={isSpeaking ? Square : Volume2}
          label={isSpeaking ? 'Stop' : 'Listen'}
          note={isSpeaking ? 'Playing' : undefined}
          on={isSpeaking}
          onClick={() => (isSpeaking ? stopTTS() : void listen())}
        />
        <Tile
          icon={StickyNote}
          label="Notes"
          note={notes.length || undefined}
          onClick={() => onOpen('notes')}
        />
        <Tile
          icon={BookmarkIcon}
          label="Saved"
          note={bookmarks.length || undefined}
          onClick={() => onOpen('bookmarks')}
        />
        <Tile
          icon={Layers}
          label="Flashcards"
          note={due ? `${due} due` : cards.length || undefined}
          on={due > 0}
          onClick={() => onOpen('flashcards')}
        />
      </div>
      <div className="mt-4">
        <Switch on={pageToolsOn} label="Tools on web pages" onChange={onTogglePageTools} />
      </div>
    </div>
  );
};

const PageLine: React.FC = () => {
  const { pageTitle, pageUrl, pageText } = useReadingStore();
  const { toggleBookmark, isBookmarked } = useBookmarksStore();
  const { addToast } = useToastStore();
  const saved = isBookmarked(pageUrl);

  const toggle = async () => {
    const nowSaved = await toggleBookmark({
      title: pageTitle || 'Web page',
      url: pageUrl,
      contentType: 'article',
      snippet: pageText ? `${pageText.substring(0, 140)}...` : undefined,
      tags: ['Reading', 'Web'],
    });
    addToast({
      type: nowSaved ? 'success' : 'info',
      message: nowSaved ? 'Page saved' : 'Removed from saved',
    });
  };

  return (
    <div className="flex items-center gap-2 mb-3">
      <p className="flex-1 min-w-0 truncate text-sm text-soft">{pageTitle || 'No web page open'}</p>
      <IconButton
        icon={BookmarkIcon}
        label={saved ? 'Remove from saved' : 'Save this page'}
        on={saved}
        disabled={!pageUrl}
        onClick={() => void toggle()}
      />
    </div>
  );
};

const Player: React.FC = () => {
  const { isSpeaking, currentSpeakingText, speechRate, pauseTTS, resumeTTS, stopTTS, setSpeechRate } =
    useReadingStore();
  const { listen } = usePageActions();
  const started = Boolean(currentSpeakingText);

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2">
        {started ? (
          <>
            <Button icon={isSpeaking ? Pause : Play} onClick={isSpeaking ? pauseTTS : resumeTTS}>
              {isSpeaking ? 'Pause' : 'Resume'}
            </Button>
            <Button icon={Square} onClick={stopTTS}>
              Stop
            </Button>
          </>
        ) : (
          <Button icon={Volume2} onClick={() => void listen()}>
            Listen
          </Button>
        )}
      </div>
      {started && (
        <div className="mt-3">
          <Chips
            label="Reading speed"
            options={SPEEDS.map((s) => ({ id: s, label: `${s}x` }))}
            value={(SPEEDS.find((s) => Number(s) === speechRate) ?? '1') as (typeof SPEEDS)[number]}
            onChange={(s) => setSpeechRate(Number(s))}
          />
        </div>
      )}
    </div>
  );
};

const SummaryPage: React.FC = () => {
  const {
    summary,
    isSummarizing,
    summaryError,
    aiExplanation,
    isExplaining,
    explanationError,
    pageTitle,
    pageUrl,
  } = useReadingStore();
  const { createFlashcard } = useFlashcardsStore();
  const { addToast } = useToastStore();
  const { summarise } = usePageActions();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!summary) return;
    await navigator.clipboard.writeText(
      [summary.summary, ...summary.bulletPoints].filter(Boolean).join('\n\n'),
    );
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const makeCard = async () => {
    if (!summary) return;
    try {
      await createFlashcard({
        front: `What is the main point of "${pageTitle}"?`,
        back: summary.bulletPoints.length ? summary.bulletPoints.join('\n') : summary.summary,
        sourceMode: 'reading',
        contentType: 'note',
        sourceUrl: pageUrl || undefined,
      });
      addToast({ type: 'success', message: 'Flashcard saved' });
    } catch {
      addToast({ type: 'error', message: 'Could not save the flashcard. Try again.' });
    }
  };

  return (
    <>
      {(isExplaining || explanationError || aiExplanation) && (
        <div className="mb-4">
          {isExplaining ? (
            <AIResponse isLoading />
          ) : explanationError ? (
            <Card role="alert" className="text-sm">
              {explanationError}
            </Card>
          ) : (
            aiExplanation && (
              <AIResponse
                title={aiExplanation.text}
                summaryText={aiExplanation.explanation}
                simplified={aiExplanation.simplified}
                practicalExample={aiExplanation.practicalExample}
                relatedConcepts={aiExplanation.relatedConcepts}
                onAction={{
                  label: 'Make Flashcard',
                  onClick: async () => {
                    await createFlashcard({
                      front: `Explain: ${aiExplanation.text}`,
                      back: `${aiExplanation.simplified}\n\nExample:\n${aiExplanation.practicalExample}`,
                      sourceMode: 'reading',
                      contentType: 'note',
                    });
                    addToast({ type: 'success', message: 'Flashcard saved' });
                  },
                }}
              />
            )
          )}
        </div>
      )}

      <PageLine />

      {isSummarizing ? (
        <Card className="flex items-center gap-3 text-sm font-bold" role="status">
          <Loader2 className="w-5 h-5 text-accent animate-spin" />
          Cutting it down...
        </Card>
      ) : summaryError ? (
        <Card role="alert">
          <p className="text-sm text-ink">{summaryError}</p>
          <Button kind="main" className="mt-3" onClick={() => void summarise()}>
            Try Again
          </Button>
        </Card>
      ) : summary ? (
        <>
          <Card className="space-y-3 text-sm leading-relaxed text-ink">
            {summary.summary && <p>{summary.summary}</p>}
            {summary.bulletPoints.length > 0 && (
              <ol className="space-y-2.5">
                {summary.bulletPoints.map((point, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="font-black text-accent">{i + 1}</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <div className="flex items-center gap-2 mt-3">
            <Button icon={Layers} onClick={() => void makeCard()}>
              Make Card
            </Button>
            <Button icon={copied ? Check : Copy} onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </>
      ) : (
        <Button kind="main" wide onClick={() => void summarise()}>
          Summarise This Page
        </Button>
      )}

      <Player />
    </>
  );
};

const SavedPage: React.FC<{ searchQuery: string }> = ({ searchQuery }) => {
  const { bookmarks, deleteBookmark } = useBookmarksStore();
  const { addToast } = useToastStore();
  const q = searchQuery.toLowerCase();
  const shown = bookmarks.filter(
    (b) => !q || b.title.toLowerCase().includes(q) || (b.snippet || '').toLowerCase().includes(q),
  );

  return (
    <>
      <PageLine />
      {shown.length === 0 ? (
        <Empty
          title={q ? 'Nothing found.' : 'Nothing saved yet.'}
          hint={q ? undefined : 'Press the bookmark above to save the open page.'}
        />
      ) : (
        <ul className="space-y-2.5">
          {shown.map((b) => (
            <li key={b.id}>
              <Card className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-bold text-ink hover:text-accent line-clamp-2"
                  >
                    {b.title}
                  </a>
                  {b.snippet && <p className="mt-1 text-xs text-soft line-clamp-2">{b.snippet}</p>}
                </div>
                <IconButton
                  icon={Trash2}
                  label={`Remove ${b.title}`}
                  className="-mt-1.5 -mr-1.5"
                  onClick={async () => {
                    try {
                      await deleteBookmark(b.id);
                    } catch {
                      addToast({ type: 'error', message: 'Could not remove it. Try again.' });
                    }
                  }}
                />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

const CardsPage: React.FC<{ searchQuery: string; onReview: () => void }> = ({ searchQuery, onReview }) => {
  const { flashcards, deleteFlashcard } = useFlashcardsStore();
  const { addToast } = useToastStore();
  const [flippedId, setFlippedId] = useState<string | null>(null);
  const due = selectDueFlashcardsForDeck(flashcards).length;
  const q = searchQuery.toLowerCase();
  const shown = flashcards.filter(
    (c) => !q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q),
  );

  if (flashcards.length === 0) {
    return <Empty title="No cards yet." hint="Select text on a web page, then press Card." />;
  }

  return (
    <>
      {due > 0 && (
        <Button kind="main" wide className="mb-3" onClick={onReview}>
          Review {due} {due === 1 ? 'Card' : 'Cards'}
        </Button>
      )}
      {shown.length === 0 && <Empty title="Nothing found." />}
      <ul className="space-y-2.5">
        {shown.map((c) => {
          const flipped = flippedId === c.id;
          return (
            <li key={c.id} className="relative">
              <button
                type="button"
                aria-expanded={flipped}
                onClick={() => setFlippedId(flipped ? null : c.id)}
                className="w-full rounded-xl border border-line bg-card p-4 pr-12 text-left transition hover:border-accent"
              >
                <span className="block text-xs font-bold text-accent">{flipped ? 'Answer' : 'Question'}</span>
                <span className="block mt-1 text-sm font-semibold leading-relaxed text-ink whitespace-pre-line">
                  {flipped ? c.back : c.front}
                </span>
              </button>
              <IconButton
                icon={Trash2}
                label="Delete card"
                className="absolute top-2 right-2"
                onClick={async () => {
                  try {
                    await deleteFlashcard(c.id);
                    addToast({ type: 'info', message: 'Card deleted' });
                  } catch {
                    addToast({ type: 'error', message: 'Could not delete it. Try again.' });
                  }
                }}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
};

const TITLES: Record<ReadingSectionId, [string, string]> = {
  summary: ['The short', 'version.'],
  notes: ['Your', 'notes.'],
  bookmarks: ['Saved', 'pages.'],
  flashcards: ['Your', 'cards.'],
  review: ['Time to', 'recall.'],
};

export const ReadingPages: React.FC<ReadingPagesProps> = (props) => {
  const pageUrl = useReadingStore((s) => s.pageUrl);
  const { subView, searchQuery, onOpen } = props;
  if (subView === HOME_VIEW) return <ReadingHome {...props} />;

  const section = resolveReadingSection(subView);
  const [title, accent] = TITLES[section];

  return (
    <Page
      title={title}
      accent={accent}
      onBack={() => onOpen(section === 'review' ? 'flashcards' : HOME_VIEW)}
    >
      {section === 'summary' && <SummaryPage />}
      {section === 'notes' && <Notes currentUrl={pageUrl || undefined} searchQuery={searchQuery} />}
      {section === 'bookmarks' && <SavedPage searchQuery={searchQuery} />}
      {section === 'flashcards' && (
        <CardsPage
          searchQuery={searchQuery}
          onReview={() => {
            void useFlashcardsStore.getState().startReview();
            onOpen('review');
          }}
        />
      )}
      {section === 'review' && <FlashcardReview onDone={() => onOpen('flashcards')} />}
    </Page>
  );
};
