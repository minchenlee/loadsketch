// What the canvas has to say, at its bottom (on a phone at its top, clear of the run card and the
// drawers): an error in full with a way to its cause, and what just happened (notice.ts).
import { useEffect } from 'react';
import { CircleX, Info, X } from 'lucide-react';
import { t } from '../../i18n/index.ts';
import { dismiss, useNotice } from '../notice.ts';
import { isPhone } from '../phone.ts';
import { useApp } from '../store.ts';

function Card({ icon, text, action, onClose, ...rest }: { icon: React.ReactNode; text: string; action?: { label: string; run: () => void }; onClose: () => void; role: 'alert' | 'status'; className?: string; 'data-testid': string }) {
  const { className = '', ...aria } = rest;
  return (
    <div className={`card sd-over flex items-start gap-2 p-2.5 text-[14px] leading-snug ${className}`} {...aria}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
      {action && (
        <button className="btn -my-0.5 shrink-0" onClick={action.run}>
          {action.label}
        </button>
      )}
      <button className="faint shrink-0 p-0.5" onClick={onClose} aria-label={t('Close')}>
        <X size={14} />
      </button>
    </div>
  );
}

export function ErrorCard() {
  const error = useApp((s) => s.error);
  const of = useApp((s) => s.errorOf);
  if (!error) return null;
  const show = () => {
    const st = useApp.getState();
    if (of?.at) st.focus(of.at);
    else useApp.setState({ tabAsked: 'scenario' });
    if (isPhone()) st.setDrawer('inspector');
    else st.openSettings();
  };
  return (
    <Card
      role="alert"
      className="sd-run-error"
      data-testid="run-error"
      icon={<CircleX size={15} style={{ color: 'var(--bad)' }} />}
      text={error}
      action={of && (of.at || of.what === 'scenario') ? { label: t('Show me'), run: show } : undefined}
      onClose={() => useApp.setState({ error: null })}
    />
  );
}

export function NoticeCard() {
  const notice = useNotice((s) => s.notice);
  useEffect(() => {
    if (!notice?.forMs) return;
    const h = setTimeout(() => useNotice.getState().notice === notice && dismiss(), notice.forMs);
    return () => clearTimeout(h);
  }, [notice]);
  if (!notice) return null;
  const { action } = notice;
  return (
    <Card
      role="status"
      data-testid="notice"
      icon={<Info size={15} className="muted" />}
      text={notice.text}
      action={action && { label: action.label, run: () => { dismiss(); action.run(); } }}
      onClose={dismiss}
    />
  );
}
