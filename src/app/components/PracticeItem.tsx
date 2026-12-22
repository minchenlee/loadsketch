// One entry in the practice dialog: a card with a title, a short line about it, and its state.
import { Play, Trophy } from 'lucide-react';
import { t } from '../../i18n/index.ts';

export function PracticeItem({ title, about, best, on, onClick, testId }: { title: string; about: string; best?: number; on: boolean; onClick: () => void; testId: string }) {
  return (
    <button
      className={`card sd-practice-item ${on ? 'is-on' : ''}`}
      onClick={onClick}
      aria-current={on ? 'true' : undefined}
      data-testid={testId}
    >
      <span className="sd-practice-title text-[14px] font-semibold leading-snug">{title}</span>
      <span className="sd-practice-state num">
        {on ? (
          <span style={{ color: 'var(--accent-ink)' }} className="flex items-center gap-1">
            <Play size={11} />
            {t('In progress')}
          </span>
        ) : best !== undefined ? (
          <span style={{ color: 'var(--ok-ink)' }} className="flex items-center gap-1">
            <Trophy size={11} />
            {t('best {n}', { n: best })}
          </span>
        ) : (
          <span className="faint">{t('not done')}</span>
        )}
      </span>
      {/* under both: the text has the card's whole width */}
      <span className="sd-practice-about muted text-[13px] leading-snug"><span className="line-clamp-2">{about}</span></span>
    </button>
  );
}
