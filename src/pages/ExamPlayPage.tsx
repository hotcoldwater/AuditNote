import { useSearchParams } from 'react-router-dom';
import { ExamPaperPlayer } from '../components/ExamPaperPlayer';
import { ExamSessionPlayer } from '../components/ExamSessionPlayer';

function parseOptionalNumber(value: string | null) {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function ExamPlayPage() {
  const [searchParams] = useSearchParams();
  const mode = searchParams.get('mode');
  const partNo = parseOptionalNumber(searchParams.get('partNo'));
  const chapterNo = parseOptionalNumber(searchParams.get('chapterNo'));
  const questionId = searchParams.get('questionId');
  const excludeSolved = searchParams.get('excludeSolved') === '1';
  const year = searchParams.get('year');

  if (mode === 'exam' && year) {
    return <ExamPaperPlayer year={year} />;
  }

  return (
    <ExamSessionPlayer
      mode={mode === 'select' ? 'SELECT' : 'RANDOM'}
      partNo={partNo}
      chapterNo={chapterNo}
      preferredQuestionId={questionId}
      excludeSolved={excludeSolved}
    />
  );
}
