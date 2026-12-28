import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { filesToAnswerImages } from '../lib/answerImages';
import type { AnswerImage } from '../types';
import { styled } from '../styles/stitches.config';
import { NotebookIcon } from './NotebookIcon';
import { Textarea } from './Textarea';

const Stack = styled('div', {
  display: 'grid',
  gap: '$3',
});

const UploadLabel = styled('label', {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 'fit-content',
  minHeight: '44px',
  '&:focus-within': { outline: '2px solid #315fcc' },
  padding: '0 14px',
  border: '1px solid $borderSoft',
  backgroundColor: '$surface',
  color: '$primary',
  fontSize: '$2',
  fontWeight: 700,
  cursor: 'pointer',
});

const HiddenInput = styled('input', {
  position: 'absolute',
  width: 1,
  height: 1,
  clipPath: 'inset(50%)',
});

const Helper = styled('div', {
  fontSize: '$2',
  color: '$mutedText',
  lineHeight: 1.7,
});

const ImageList = styled('div', {
  display: 'grid',
  gap: '$2',
});

const ImageRow = styled('div', {
  display: 'grid',
  gridTemplateColumns: '84px minmax(0, 1fr) auto',
  gap: '$3',
  alignItems: 'center',
  padding: '$3',
  border: '1px solid $borderSoft',
  backgroundColor: '$panel',
});

const Preview = styled('img', {
  width: '84px',
  height: '84px',
  objectFit: 'cover',
  border: '1px solid $borderSoft',
  backgroundColor: '$surface',
});

const RemoveButton = styled('button', {
  all: 'unset',
  cursor: 'pointer',
  color: '$danger',
  fontSize: '$2',
  fontWeight: 700,
});

export function AnswerComposer({
  answer,
  answerImages,
  disabled,
  placeholder = '답안을 작성하세요.',
  onReadingChange,
  onAnswerChange,
  onImagesChange,
}: {
  answer: string;
  answerImages: AnswerImage[];
  disabled?: boolean;
  placeholder?: string;
  onReadingChange?: (reading: boolean) => void;
  onAnswerChange: (value: string) => void;
  onImagesChange: (images: AnswerImage[]) => void;
}) {
  const { user, usingDemo } = useAuth();
  const canUseAI = Boolean(user) && !usingDemo;

  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);

  async function handleImageInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    if (answerImages.length + files.length > 3) {
      setError('사진은 문항당 최대 3장까지 첨부할 수 있습니다.');
      return;
    }
    onReadingChange?.(true);
    setReading(true);
    setError('');
    try {
      const next = await filesToAnswerImages(files);
      if (next.length !== files.length) setError('지원하지 않는 파일이 있습니다. JPG, PNG, WebP, HEIC 또는 HEIF 사진을 선택해 주세요.');
      if (next.length) onImagesChange([...answerImages, ...next]);
    } catch {
      setError('사진을 읽지 못했습니다. 파일을 다시 선택해 주세요.');
    } finally {
      onReadingChange?.(false);
      setReading(false);
    }
  }

  return (
    <Stack>
      <Textarea
        id="answer"
        placeholder={placeholder}
        value={answer}
        onChange={(event) => onAnswerChange(event.target.value)}
        disabled={disabled || reading}
      />

      {error && <p className="nb-notice" role="alert">{error}</p>}
      {canUseAI ? (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <UploadLabel>
            <NotebookIcon name="camera"/> {reading ? '불러오는 중…' : '사진 첨부'} ({answerImages.length}/3)
            <HiddenInput type="file" accept="image/*" multiple onChange={handleImageInput} disabled={disabled || reading || answerImages.length >= 3} />
          </UploadLabel>
          <Helper>텍스트가 있으면 텍스트 답안으로 채점하고, 없으면 사진 답안을 인식합니다.</Helper>
        </div>
      ) : (
        <Helper>
          게스트는 텍스트 답안을 규칙 기반으로 채점합니다. AI 채점과 사진 답안은 <Link to="/login">로그인</Link> 후 이용할 수 있습니다.
        </Helper>
      )}

      {answerImages.length > 0 ? (
        <ImageList>
          {answerImages.map((image) => (
            <ImageRow key={image.id}>
              <Preview src={image.dataUrl} alt={image.name} />
              <div style={{ display: 'grid', gap: 4 }}>
                <strong style={{ color: '#173d7a', fontSize: 14, lineHeight: 1.5 }}>{image.name}</strong>
                <Helper>{answer.trim() ? '현재는 텍스트 답안이 우선 채점됩니다.' : '최종 제출 시 사진 답안을 인식합니다.'}</Helper>
              </div>
              <RemoveButton disabled={disabled || reading} aria-label={image.name+' 삭제'} type="button" onClick={() => onImagesChange(answerImages.filter((item) => item.id !== image.id))}>
                삭제
              </RemoveButton>
            </ImageRow>
          ))}
        </ImageList>
      ) : null}
    </Stack>
  );
}
