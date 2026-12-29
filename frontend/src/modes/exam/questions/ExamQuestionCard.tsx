import React from 'react';
import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { Drawer, Facts, RowMenu } from '@/panel/list';
import { Button, Card } from '@/panel/ui';
import { ExamBankQuestion, ExamQuestionAttempt } from '@/types';
import { BookmarkButton } from '@/components/BookmarkButton';
import { StarRating } from './StarRating';
import { MathText } from '@/components/MathText';

interface ExamQuestionCardProps {
  question: ExamBankQuestion;
  attempts: ExamQuestionAttempt[];
  onPractice: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onQuickRate: (rating: 1 | 2 | 3 | 4 | 5) => void;
}

export const ExamQuestionCard: React.FC<ExamQuestionCardProps> = ({
  question,
  attempts,
  onPractice,
  onEdit,
  onDelete,
  onQuickRate,
}) => {
  const { sourceUrl } = question;

  return (
    <Card>
      <div className="flex items-start gap-1">
        <div className="flex-1 min-w-0">
          <Facts
            items={[
              question.subjectName,
              question.chapterTitle,
              question.topic,
              question.difficulty,
              question.examSourceName,
              question.examYear,
            ]}
          />
        </div>
        <div className="flex -mr-2 -mt-2">
          <BookmarkButton
            contentId={question.id}
            url={`anvil://exam/question-bank/${question.id}`}
            title={question.questionText.slice(0, 80)}
            snippet={question.questionText}
            contentType="question"
            tags={['exam', ...question.tags]}
          />
          <RowMenu
            label="Question options"
            items={[
              { icon: Pencil, label: 'Edit', onClick: onEdit },
              sourceUrl
                ? {
                    icon: ExternalLink,
                    label: 'Open source',
                    onClick: () => void window.open(sourceUrl, '_blank', 'noopener,noreferrer'),
                  }
                : undefined,
              { icon: Trash2, label: 'Delete', onClick: onDelete, danger: true },
            ]}
          />
        </div>
      </div>

      <p className="mt-1 text-sm font-semibold leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        <MathText text={question.questionText} />
      </p>
      {question.personalNotes && (
        <p className="mt-2 pl-3 border-l-2 border-accent text-sm text-soft">{question.personalNotes}</p>
      )}
      {question.tags.length > 0 && (
        <p className="mt-2 text-xs text-faint">{question.tags.map((tag) => `#${tag}`).join(' ')}</p>
      )}
      {question.solutionText && (
        <div className="mt-3">
          <Drawer label="Answer">
            <MathText text={question.solutionText} />
          </Drawer>
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2">
        <div>
          <StarRating value={question.personalRating} onChange={onQuickRate} />
          {attempts.length > 0 && (
            <p className="mt-1 text-xs text-faint">
              Tried {attempts.length} {attempts.length === 1 ? 'time' : 'times'}
            </p>
          )}
        </div>
        <Button kind="main" className="h-9" onClick={onPractice}>
          Practise
        </Button>
      </div>
    </Card>
  );
};
