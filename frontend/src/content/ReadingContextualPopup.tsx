import React, { useState, useEffect, useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { FloatCard, FloatLoading } from './FloatCard';
import { aiService, flashcardsService } from '@/services';
import { DictionaryEntry, TranslationResult } from '@/types';
import { pageUrl } from '@/config/pageUrl';
import { createLatestRequestGuard } from '@/utils/sprint4Helpers';

export const POPULAR_LANGUAGES = [
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'hi', name: 'Hindi' },
  { code: 'ja', name: 'Japanese' },
  { code: 'zh', name: 'Chinese' },
  { code: 'pt', name: 'Portuguese' },
];

export type PopupSubView = 'meaning' | 'translate' | 'flashcard_confirm';

interface ReadingContextualPopupProps {
  targetText: string;
  targetRect: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
    right: number;
  };
  onClose: () => void;
  onViewChange?: (view: PopupSubView) => void;
  initialView?: PopupSubView;
}

export const ReadingContextualPopup: React.FC<ReadingContextualPopupProps> = ({
  targetText,
  targetRect,
  onClose,
  onViewChange,
  initialView = 'meaning',
}) => {
  const [view, setViewInternal] = useState<PopupSubView>(initialView);
  const setView = (v: PopupSubView) => {
    setViewInternal(v);
    onViewChange?.(v);
  };

  // Meaning State
  const [isLoadingMeaning, setIsLoadingMeaning] = useState<boolean>(false);
  const [dictionaryEntry, setDictionaryEntry] = useState<DictionaryEntry | null>(null);
  const [explanationText, setExplanationText] = useState<string | null>(null);
  const [meaningError, setMeaningError] = useState<string | null>(null);

  // Translation State
  const [selectedLang, setSelectedLang] = useState<string>('es');
  const [isLoadingTranslate, setIsLoadingTranslate] = useState<boolean>(false);
  const [translationResult, setTranslationResult] = useState<TranslationResult | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);

  // Flashcard State
  const [isCreatingFlashcard, setIsCreatingFlashcard] = useState<boolean>(false);
  const [flashcardSuccess, setFlashcardSuccess] = useState<boolean>(false);
  const [flashcardError, setFlashcardError] = useState<string | null>(null);

  const requestGuardRef = useRef(createLatestRequestGuard());
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestGuardRef.current.nextToken();
    };
  }, []);

  // Calculate position: cleanly place below the selection, or if near bottom of viewport, place above
  // Guaranteed clearance: NEVER comes in between the selection and the user
  const popupWidth = 340;
  const margin = 12;

  const leftPosition = Math.max(
    margin,
    Math.min(
      window.innerWidth - popupWidth - margin,
      targetRect.left + targetRect.width / 2 - popupWidth / 2,
    ),
  );

  const spaceBelow = window.innerHeight - targetRect.bottom;
  const spaceAbove = targetRect.top;
  const placeBelow = spaceBelow >= 210 || spaceBelow >= spaceAbove;

  const verticalPlacementStyle: React.CSSProperties = placeBelow
    ? {
        top: `${Math.max(margin, targetRect.bottom + 8)}px`,
        maxHeight: `${Math.max(140, spaceBelow - 20)}px`,
      }
    : {
        bottom: `${Math.max(margin, window.innerHeight - targetRect.top + 8)}px`,
        maxHeight: `${Math.max(140, spaceAbove - 20)}px`,
      };

  // 2. MEANING ACTION
  const handleMeaningClick = async () => {
    const token = requestGuardRef.current.nextToken();
    setView('meaning');
    setIsLoadingMeaning(true);
    setMeaningError(null);
    setDictionaryEntry(null);
    setExplanationText(null);

    const cleanText = targetText.trim();
    const cleanWord = cleanText.replace(/^[^\w]+|[^\w]+$/g, '').trim();
    const words = cleanWord.split(/\s+/).filter(Boolean);

    try {
      if (words.length === 1 && cleanWord.length < 40) {
        const entry = await aiService.defineWord(cleanWord);
        if (!isMountedRef.current || !requestGuardRef.current.isLatest(token)) return;
        if (entry && entry.definition) {
          setDictionaryEntry(entry);
          setIsLoadingMeaning(false);
          return;
        }
      }

      const exp = await aiService.explain(cleanText);
      if (!isMountedRef.current || !requestGuardRef.current.isLatest(token)) return;
      setExplanationText(exp.explanation || exp.simplified);
    } catch (err: any) {
      if (!isMountedRef.current || !requestGuardRef.current.isLatest(token)) return;
      setMeaningError(err.message || 'The meaning could not be found.');
    } finally {
      if (isMountedRef.current && requestGuardRef.current.isLatest(token)) {
        setIsLoadingMeaning(false);
      }
    }
  };

  // 3. TRANSLATE ACTION
  const fetchTranslation = async (lang: string) => {
    const token = requestGuardRef.current.nextToken();
    setIsLoadingTranslate(true);
    setTranslateError(null);
    try {
      const res = await aiService.translate(targetText, lang);
      if (!isMountedRef.current || !requestGuardRef.current.isLatest(token)) return;
      setTranslationResult(res);
    } catch (err: any) {
      if (!isMountedRef.current || !requestGuardRef.current.isLatest(token)) return;
      setTranslateError(err.message || 'This could not be translated.');
    } finally {
      if (isMountedRef.current && requestGuardRef.current.isLatest(token)) {
        setIsLoadingTranslate(false);
      }
    }
  };

  const handleConfirmCreateFlashcard = async () => {
    if (isCreatingFlashcard || flashcardSuccess) return;
    setIsCreatingFlashcard(true);
    setFlashcardError(null);

    try {
      const cleanSnippet = targetText.trim().replace(/\s+/g, ' ');
      const promptTitle =
        cleanSnippet.length > 50
          ? `What is the main idea of “${cleanSnippet.substring(0, 48)}…”?`
          : `What does “${cleanSnippet}” mean?`;

      await flashcardsService.create({
        front: promptTitle,
        back: cleanSnippet,
        sourceMode: 'reading',
        contentType: 'article',
        sourceUrl: pageUrl(),
        difficulty: 'medium',
      });

      setFlashcardSuccess(true);
      setTimeout(() => {
        onClose();
      }, 850);
    } catch (err: any) {
      console.error('[Anvil] Error creating flashcard:', err);
      setFlashcardError(err.message || 'The card was not saved.');
      setIsCreatingFlashcard(false);
    }
  };

  useEffect(() => {
    setView(initialView);
    setFlashcardError(null);
    setFlashcardSuccess(false);
    if (initialView === 'meaning') {
      handleMeaningClick();
    } else if (initialView === 'translate') {
      fetchTranslation(selectedLang);
    }
  }, [initialView, targetText]);

  const handlePronounce = (textToSpeak: string) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      window.speechSynthesis.speak(utterance);
    }
  };

  const shell = {
    onClose,
    className: 'anvil-card-anchored',
    style: { left: leftPosition, width: popupWidth, ...verticalPlacementStyle },
  };
  const shortText = targetText.length > 90 ? `${targetText.slice(0, 88).trim()}…` : targetText;

  if (view === 'meaning') {
    return (
      <FloatCard title={dictionaryEntry?.word ?? 'Meaning'} {...shell}>
        {isLoadingMeaning && <FloatLoading label="Looking it up" />}
        {meaningError && (
          <p className="anvil-card-error" role="alert">
            {meaningError}
          </p>
        )}
        {dictionaryEntry && (
          <>
            <p className="anvil-card-quiet anvil-card-word">
              {[dictionaryEntry.phonetic, dictionaryEntry.partOfSpeech].filter(Boolean).join(' · ')}
              <button
                type="button"
                className="anvil-card-x"
                aria-label={`Say ${dictionaryEntry.word}`}
                onClick={() => handlePronounce(dictionaryEntry.word)}
              >
                <Volume2 size={16} />
              </button>
            </p>
            <p>{dictionaryEntry.definition}</p>
            {dictionaryEntry.example && <p className="anvil-card-quiet">“{dictionaryEntry.example}”</p>}
          </>
        )}
        {!dictionaryEntry && explanationText && !isLoadingMeaning && <p>{explanationText}</p>}
      </FloatCard>
    );
  }

  if (view === 'translate') {
    return (
      <FloatCard
        title="Translate"
        {...shell}
        tools={
          <select
            aria-label="Language"
            value={selectedLang}
            onChange={(e) => {
              setSelectedLang(e.target.value);
              fetchTranslation(e.target.value);
            }}
          >
            {POPULAR_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        }
      >
        <p className="anvil-card-quiet">{shortText}</p>
        {isLoadingTranslate && <FloatLoading label="Translating" />}
        {translateError && (
          <p className="anvil-card-error" role="alert">
            {translateError}
          </p>
        )}
        {translationResult && !isLoadingTranslate && <h3>{translationResult.translated}</h3>}
      </FloatCard>
    );
  }

  return (
    <FloatCard
      title="Make a flashcard?"
      {...shell}
      footer={
        <button
          type="button"
          className="anvil-main"
          disabled={isCreatingFlashcard || flashcardSuccess}
          onClick={handleConfirmCreateFlashcard}
        >
          {flashcardSuccess ? 'Saved' : isCreatingFlashcard ? 'Saving…' : 'Save Card'}
        </button>
      }
    >
      <p>{targetText}</p>
      {flashcardError && (
        <p className="anvil-card-error" role="alert">
          {flashcardError}
        </p>
      )}
    </FloatCard>
  );
};
