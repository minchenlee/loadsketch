// "Find anything" (⌘K): one box for components, examples, lessons, practice, scenarios and actions.
// Opened by a line dropped on the empty canvas, it only offers the components that line can go to.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen, ClipboardPaste, Copy, Dumbbell, FileInput, FilePlus2, FolderOpen, GraduationCap, History, Link2, LocateFixed, Moon, PanelBottom, PanelLeft, PanelRight,
  Play, Redo2, Download, Search, TrendingUp, Undo2, Zap, type LucideIcon,
} from 'lucide-react';
import { CUSTOM_KIND, KINDS, KIND_NAMES } from '../../schema/kinds.ts';
import { COURSE, COURSE_SLUG } from '../../learn/course.ts';
import { BRIEFS } from '../../learn/briefs.ts';
import { PROBLEMS } from '../../learn/constraints.ts';
import { INCIDENTS } from '../../learn/oncall.ts';
import { stripContext, t, tx } from '../../i18n/index.ts';
import { COURSE_URL, newDesign, openDialog, openFile, runOrFinish, saveDesign, shareDesign, useDialogs } from '../actions.ts';
import { EXAMPLES, EXAMPLE_ORDER, SCENARIOS, useApp } from '../store.ts';
import { useExit, useModal } from '../modal.ts';
import { notify } from '../notice.ts';
import { isPhone } from '../phone.ts';
import { canCall } from '../place.ts';
import { presetOf } from '../presetName.ts';
import { find, type Findable } from '../quickFind.ts';
import { ago, openDraft, useDrafts } from '../session.ts';
import { CATEGORY_COLOR, ICONS, KEYS, SHORTCUT } from '../ui.ts';
import { useConstraints } from './Constraints.tsx';
import { aboutExample } from './ExampleBrowser.tsx';
import { useOnCall } from './OnCall.tsx';
import { scenarioChoices } from './RunBar.tsx';
import { useAdd } from './useAdd.ts';

interface Item extends Findable {
  Icon?: LucideIcon;
  /** A component's category colour. */
  color?: string;
  /** Its shortcut. */
  keys?: string;
  run: () => void;
}

const MAX = 6;

/** Other words people look for a component by: products, and its name in the page's language where the label keeps the English one. */
const WORDS: Record<string, string> = {
  client: tx('users, browser, app, traffic@@search words'),
  dns: tx('dns, domain, route 53@@search words'),
  cdn: tx('cdn, cloudfront, cloudflare, edge@@search words'),
  api_gateway: tx('api gateway, kong, entry point@@search words'),
  load_balancer: tx('load balancer, nginx, haproxy, alb@@search words'),
  service: tx('api server, backend, web server, service@@search words'),
  worker: tx('worker, consumer, background job@@search words'),
  function: tx('function, lambda, serverless@@search words'),
  cache: tx('cache, redis, memcached@@search words'),
  database: tx('database, postgres, mysql, sql, rds@@search words'),
  sharded_db: tx('sharded database, dynamodb, cassandra, partition@@search words'),
  object_storage: tx('object storage, s3, blob, files@@search words'),
  queue: tx('queue, kafka, sqs, rabbitmq, messages@@search words'),
  rate_limiter: tx('rate limiter, throttle, token bucket@@search words'),
  circuit_breaker: tx('circuit breaker, breaker@@search words'),
};

function useItems(): Item[] {
  const add = useAdd();
  const line = useDialogs((s) => s.line);
  // built once, when it opens: nothing behind it changes while it is open
  return useMemo(() => {
    const app = useApp.getState();
    const practice = useConstraints.getState().id !== null || useOnCall.getState().id !== null;
    const end = line && app.nodes.find((n) => n.id === line.node)?.data.node.kind;
    const components = KIND_NAMES.filter((k) => !(practice && k === CUSTOM_KIND) && (!line || !end || (line.dir === 'out' ? canCall(end, k) : canCall(k, end)))).map((k): Item => {
      const spec = KINDS[k];
      return { id: `add:${k}`, group: t('Add a component'), label: t(spec.label), also: `${spec.labelEn} ${k} ${WORDS[k] ? t(WORDS[k]) : ''}`, about: t(spec.summary), Icon: ICONS[spec.icon], color: CATEGORY_COLOR[spec.category], run: () => add(k, undefined, line) };
    });
    if (line) return components;

    const act = (id: string, label: string, Icon: LucideIcon, run: () => void, keys?: string, also?: string): Item => ({ id, group: t('Actions'), label, Icon, run, keys, also });
    const active = app.status === 'running' || app.status === 'paused';
    const design = app.design();
    const actions: Item[] = [
      act('run', active ? t('Skip to end') : t('Run'), Play, runOrFinish, KEYS.run, 'run start simulate play'),
      ...(active ? [] : [act('limit', t('Find limit'), TrendingUp, app.openLimit, undefined, 'find limit capacity max rps')]),
      act('examples', t('Browse examples'), BookOpen, () => openDialog('examples'), undefined, 'examples'),
      act('practice', t('Practice'), Dumbbell, () => openDialog('practice'), undefined, 'practice interview on-call'),
      act('new', t('New design'), FilePlus2, newDesign, undefined, 'new blank empty'),
      act('open', t('Open'), FolderOpen, openFile, undefined, 'open file json'),
      act('save', t('Save as JSON'), Download, saveDesign, KEYS.save, 'save download export json'),
      act('share', t('Share'), Link2, () => void shareDesign().then((ok) => ok && notify({ text: t('Link copied'), forMs: 4000 })), undefined, 'share link copy url'),
      act('paste', t('Paste design JSON'), ClipboardPaste, () => openDialog('paste'), undefined, 'paste ai chatgpt claude prompt json'),
      act('terraform', t('Import Terraform'), FileInput, () => openDialog('terraform'), undefined, 'import terraform plan aws'),
      ...(app.selected?.type === 'node' ? [act('duplicate', t('Duplicate the selected component'), Copy, app.duplicate, KEYS.duplicate, 'duplicate copy clone')] : []),
      ...(app.past.length ? [act('undo', t('Undo'), Undo2, app.undo, KEYS.undo, 'undo')] : []),
      ...(app.future.length ? [act('redo', t('Redo'), Redo2, app.redo, KEYS.redo, 'redo')] : []),
      act('left', t('Component panel'), PanelLeft, () => app.togglePanel('left'), SHORTCUT.left, 'panel components show hide'),
      act('bottom', t('Metrics panel'), PanelBottom, () => app.togglePanel('bottom'), SHORTCUT.bottom, 'panel metrics charts show hide'),
      act('right', t('Settings panel'), PanelRight, () => app.togglePanel('right'), SHORTCUT.right, 'panel settings inspector show hide'),
      act('theme', t('Toggle light/dark'), Moon, () => app.setTheme(app.theme === 'dark' ? 'light' : 'dark'), undefined, 'theme dark light'),
    ];
    const { id: here, list } = useDrafts.getState();
    const drafts = list.filter((d) => d.id !== here).map((d): Item => ({ id: `draft:${d.id}`, group: t('Recent designs'), label: d.design.name, about: ago(d.at), Icon: History, run: () => void openDraft(d.id) }));
    const go = app.nodes.map((n): Item => {
      const { node } = n.data;
      const spec = KINDS[node.kind];
      return {
        id: `go:${n.id}`, group: t('On the canvas'), label: node.label ?? t(spec.label), also: `${spec.labelEn} ${n.id}`, Icon: LocateFixed,
        run: () => {
          app.focus({ type: 'node', id: n.id });
          useApp.setState({ centreAsked: { node: n.id } });
        },
      };
    });
    // a scenario cannot change during a run
    const scenarios = active ? [] : scenarioChoices(design, app.example, presetOf(SCENARIOS, app.scenario.name)).map((o): Item => ({
      id: `scenario:${o.value}`, group: t('Scenario'), label: String(o.label), also: `${SCENARIOS[o.value].name ?? ''} ${o.value}`, about: String(o.hint ?? ''), Icon: Zap, run: () => app.setScenario(structuredClone(SCENARIOS[o.value])),
    }));
    const examples = EXAMPLE_ORDER.map((k): Item => ({ id: `example:${k}`, group: t('Examples'), label: t(EXAMPLES[k].name), also: `${EXAMPLES[k].name} ${k}`, about: aboutExample(k), Icon: BookOpen, run: () => app.loadExample(k) }));
    const lessons = COURSE.map((l): Item => ({ id: `lesson:${l.id}`, group: t('Course'), label: `${l.id} ${t(l.title!)}`, also: l.title, Icon: GraduationCap, run: () => location.assign(`${COURSE_URL}${COURSE_SLUG[l.id!]}/`) }));
    const problems = [...BRIEFS, ...PROBLEMS].map((p): Item => ({ id: `practice:${p.id}`, group: t('Practice'), label: t(p.title), also: p.title, Icon: Dumbbell, run: () => useConstraints.getState().start(p.id) }));
    const incidents = INCIDENTS.map((i): Item => ({ id: `oncall:${i.id}`, group: t('Practice'), label: t(i.title), also: `${i.title} on-call`, Icon: Dumbbell, run: () => useOnCall.getState().start(i.id) }));
    return [...actions, ...components, ...drafts, ...go, ...examples, ...scenarios, ...lessons, ...problems, ...incidents];
  }, [add, line]);
}

export function QuickFind() {
  const open = useDialogs((s) => s.find);
  return open ? <Box /> : null;
}

/** With nothing typed: the actions, the way back to recent designs, and the components. */
const FIRST = (i: Item) => /^(run|limit|examples|new|save|share|duplicate|draft:|add:)/.test(i.id);

function Box() {
  const line = useDialogs((s) => s.line);
  const done = () => useDialogs.setState({ find: false, line: null });
  const [closing, close] = useExit(done);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useModal(box, close);
  const items = useItems();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const id = useId();
  const groups = useMemo(() => find(q.trim() || line ? items : items.filter(FIRST), q, q.trim() ? MAX : 20), [items, q, line]);
  const rows = groups.flatMap((g) => g.items);
  const on = rows[Math.min(at, rows.length - 1)];

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [on]);

  const pick = (i: Item | undefined) => {
    if (!i) return;
    // gone first: what it opens may be a dialog of its own
    done();
    setTimeout(i.run);
  };
  const onKey = (e: React.KeyboardEvent) => {
    // Enter and the arrows belong to the input method while it composes (Chinese, Japanese, Korean)
    if (e.nativeEvent.isComposing || !rows.length) return;
    const now = Math.min(at, rows.length - 1);
    if (e.key === 'ArrowDown') setAt((now + 1) % rows.length);
    else if (e.key === 'ArrowUp') setAt((now - 1 + rows.length) % rows.length);
    else if (e.key === 'Enter') pick(on);
    else return;
    e.preventDefault();
  };

  const what = line ? t('Connect to a new component') : t('Find anything');
  return createPortal(
    <div className="sd-backdrop fixed inset-0 z-50 flex items-start justify-center p-3 pt-[12vh]" data-closing={closing || undefined} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={what} className="panel sd-dialog flex max-h-[min(520px,70vh)] w-[min(600px,100%)] flex-col overflow-hidden rounded-xl border shadow-2xl" data-testid="quick-find">
        <label className="flex shrink-0 items-center gap-2.5 border-b border-[var(--line)] px-4 py-3">
          <Search size={16} className="faint shrink-0" />
          <input
            autoFocus
            className="w-full bg-transparent text-[16px] outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={on ? `${id}-${on.id}` : undefined}
            aria-label={what}
            placeholder={line ? t('Connect to a new component') : t('Components, examples, lessons, scenarios, actions…')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={onKey}
          />
        </label>
        <div ref={list} id={id} role="listbox" aria-label={what} className="min-h-0 flex-1 overflow-y-auto p-2">
          {!rows.length && <div className="muted p-3 text-[14px]">{t('Nothing found.')}</div>}
          {groups.map((g) => (
            <div key={g.group} role="group" aria-label={stripContext(g.group)} className="pb-1.5">
              <div className="faint px-2 pt-1 pb-0.5 text-[13px] font-medium" aria-hidden>{g.group}</div>
              {g.items.map((i) => (
                <div
                  key={i.id}
                  id={`${id}-${i.id}`}
                  role="option"
                  aria-selected={i === on}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[14px] ${i === on ? 'bg-[var(--accent-soft)]' : ''}`}
                  onPointerMove={() => i !== on && setAt(rows.indexOf(i))}
                  onClick={() => pick(i)}
                  data-find={i.id}
                >
                  {i.Icon && <i.Icon size={15} className={`shrink-0 ${i.color ? '' : 'muted'}`} style={i.color ? { color: i.color } : undefined} />}
                  <span className="max-w-[70%] shrink-0 truncate">{i.label}</span>
                  <span className="faint min-w-0 flex-1 truncate text-[13px]">{i.about}</span>
                  {i.keys && !isPhone() && <kbd className="faint shrink-0 font-sans text-[13px]">{i.keys}</kbd>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
