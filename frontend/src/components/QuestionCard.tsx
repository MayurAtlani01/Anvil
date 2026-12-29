import React, { useState } from 'react';
import { Check, Layers } from 'lucide-react';
import { Drawer, Facts } from '@/panel/list';
import { Button, Card, IconButton } from '@/panel/ui';
import { Question } from '@/types';
import { BookmarkButton } from './BookmarkButton';
import { useFlashcardsStore } from '@/store/useFlashcardsStore';
import { useToastStore } from '@/store/useToastStore';
import { MathText } from '@/components/MathText';

interface QuestionCardProps {
  question: Question;
  onSolve?: () => void;
  showActions?: boolean;
  className?: string;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  onSolve,
  showActions = true,
  className,
}) => {
  const [isSolved, setIsSolved] = useState(false);

  const { createFlashcard } = useFlashcardsStore();
  const { addToast } = useToastStore();

  const handleCreateFlashcard = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await createFlashcard({
      front: question.prompt,
      back: question.sampleAnswer || question.description || 'See question solution in Anvil.',
      difficulty: question.difficulty,
      sourceMode: question.mode === 'interview' ? 'interview' : 'exam',
      contentType: 'question',
    });
    addToast({
      type: 'success',
      message: 'Flashcard saved',
    });
  };

  const handleMarkSolved = () => {
    setIsSolved(true);
    if (onSolve) onSolve();
    addToast({
      type: 'success',
      message: 'Marked as done',
    });
  };

  return (
    <Card className={className}>
      <div className="flex items-start gap-1">
        <div className="flex-1 min-w-0">
          <Facts items={[question.subject, question.topic, question.difficulty, question.year]} />
          <h2 className="mt-0.5 text-base font-extrabold tracking-tight leading-snug">
            <MathText text={question.title} />
          </h2>
        </div>
        <div className="flex -mr-2 -mt-2">
          <IconButton icon={Layers} label="Make flashcard" onClick={handleCreateFlashcard} />
          <BookmarkButton
            contentId={question.id}
            url={`anvil://${question.mode}/question/${question.id}`}
            title={question.title}
            snippet={question.prompt}
            contentType="question"
            tags={question.tags}
          />
        </div>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-soft whitespace-pre-line">
        <MathText text={question.prompt} />
      </p>
      {question.codeSnippet && (
        <pre className="mt-3 p-3 rounded-lg bg-raised font-mono text-xs overflow-x-auto">
          <code>{question.codeSnippet}</code>
        </pre>
      )}
      {question.tags?.length > 0 && (
        <p className="mt-2 text-xs text-faint">{question.tags.map((tag) => `#${tag}`).join(' ')}</p>
      )}

      <div className="mt-3 space-y-3">
        {question.hints && question.hints.length > 0 && (
          <Drawer label="Hint">{question.hints.join('\n')}</Drawer>
        )}
        {question.sampleAnswer && (
          <Drawer label="Answer">
            {question.sampleAnswer}
            {question.rubrics && question.rubrics.length > 0 && (
              <ul className="mt-2 pl-4 list-disc marker:text-accent text-soft">
                {question.rubrics.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </Drawer>
        )}
        {showActions && (
          <Button icon={Check} className="h-9" disabled={isSolved} onClick={handleMarkSolved}>
            {isSolved ? 'Done' : 'Mark Done'}
          </Button>
        )}
      </div>
    </Card>
  );
};
