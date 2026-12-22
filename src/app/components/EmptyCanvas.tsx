// An empty canvas says how to begin: a small system to change, an example, or an AI's design.
import { BookOpen, Sparkles, Workflow } from 'lucide-react';
import { DESIGN_SCHEMA, type Design } from '../../schema/design.ts';
import { t } from '../../i18n/index.ts';
import { openDialog } from '../actions.ts';
import { EMBEDDED, useApp } from '../store.ts';

/** The smallest system with something to see: traffic, a server with a queue, and what it waits for. */
const starter = (name: string): Design => ({
  schema: DESIGN_SCHEMA,
  name,
  nodes: [
    { id: 'client', kind: 'client', pos: [0, 0] },
    { id: 'service', kind: 'service', pos: [300, 0] },
    { id: 'database', kind: 'database', pos: [600, 0] },
  ],
  edges: [
    { from: 'client', to: 'service' },
    { from: 'service', to: 'database' },
  ],
});

export function EmptyCanvas() {
  const empty = useApp((s) => s.nodes.length === 0 && s.loads > 0);
  if (!empty || EMBEDDED) return null;
  const start = () => {
    const { load, doc } = useApp.getState();
    load(starter(doc.name));
  };
  return (
    <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center p-4 pb-32 sm:pb-4" data-testid="empty-canvas">
      <div className="pointer-events-auto max-w-[420px] text-center">
        <div className="text-[17px] font-semibold">{t('Start your design')}</div>
        <p className="muted mx-auto mt-1 mb-4 text-[14px] leading-relaxed">{t('Click components in the list one after another: each is connected to the one before it. Begin with Users, where the traffic comes from.')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn btn-primary" onClick={start} data-testid="empty-starter">
            <Workflow size={14} /> {t('Start from a small system')}
          </button>
          <button className="btn" onClick={() => openDialog('examples')}>
            <BookOpen size={14} /> {t('Browse examples')}
          </button>
          <button className="btn" onClick={() => openDialog('paste')}>
            <Sparkles size={14} /> {t('Design with an AI')}
          </button>
        </div>
      </div>
    </div>
  );
}
