// "Find a fix": the panel beside the canvas after a run. Every candidate change is run again in the
// simulator (src/learn/fix.ts, in a pool of workers), and the list ranks what came out: what fixes the
// run, what only helps, and what looks sensible but does nothing or makes it worse. A change can be
// put on the canvas and run, or compared with the run side by side. The panel works on the run it was
// opened on; when the canvas is edited by hand, its changes can no longer be applied.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleCheck, CircleX, Columns2, Hourglass, Play, Wrench, X } from 'lucide-react';
import { EMBEDDED, useApp } from '../store.ts';
import { useOnCall } from './OnCall.tsx';
import { useConstraints } from './Constraints.tsx';
import { diffDesigns } from '../designDiff.ts';
import { caveats, effect, headline, patchLines, share, startFixSearch, troubles } from '../fixSearch.ts';
import { LEVERS, applyFix, type FixProgress, type FixReport, type Outcome, type Tried } from '../../learn/fix.ts';
import type { RunData } from '../../learn/metrics.ts';
import { fmtUsd } from '../../learn/cost.ts';
import { fmtMs } from '../ui.ts';
import { t } from '../../i18n/index.ts';

/** This many of the best changes are shown in full. */
const SHOWN = 5;

/** The button that opens the panel: after a run, but not where finding the fix is the exercise. */
export function FindFixButton({ className = '', testId = 'find-fix-open' }: { className?: string; testId?: string }) {
  const ready = useApp((s) => s.status === 'done' && !!s.result && !!s.ran);
  const open = useApp((s) => s.openFix);
  const onCall = useOnCall((s) => s.phase !== 'idle');
  const problem = useConstraints((s) => s.id !== null);
  if (!ready || EMBEDDED || onCall || problem) return null;
  return (
    <button className={`btn ${className}`} onClick={open} title={t('Runs this again with one change at a time, and shows which change would have helped')} data-testid={testId}>
      <Wrench size={14} /> {t('Find a fix')}
    </button>
  );
}

/** One search for each `fixKey`. */
export function FindFixPanel() {
  const key = useApp((s) => s.fixKey);
  const run = useApp((s) => s.fixRun);
  return run ? <FindFix key={key} run={run} /> : null;
}

const same = (a: RunData['design'], b: RunData['design']) => diffDesigns(a, b).length === 0;

function FindFix({ run }: { run: RunData }) {
  const [p, setP] = useState<FixProgress | null>(null);
  const [end, setEnd] = useState<{ report?: FixReport; error?: string; cancelled?: boolean } | null>(null);
  const stop = useRef<() => void>(() => {});
  useEffect(() => {
    let live = true;
    const s = startFixSearch(run, (x) => live && setP(x));
    stop.current = s.stop;
    s.done.then((report) => live && setEnd({ report }), (e: Error) => live && setEnd({ error: e.message }));
    return () => {
      live = false;
      s.stop();
    };
  }, [run]);
  const cancel = () => {
    stop.current();
    setEnd({ cancelled: true });
  };

  // which change is on the canvas: `null` the design as it ran; undefined: edited since
  const nodes = useApp((s) => s.nodes);
  const edges = useApp((s) => s.edges);
  const report = end?.report ?? p?.report;
  const [applied, setApplied] = useState<Tried | null>(null);
  const on = useMemo(() => {
    const now = useApp.getState().design();
    if (same(now, run.design)) return null;
    return applied && same(now, applyFix(run.design, applied.patch)) ? applied.id : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, applied, run]);

  const close = () => {
    useApp.getState().closeFix();
    document.querySelector<HTMLElement>('[data-testid="find-fix-open"]')?.focus({ preventScroll: true });
  };
  const apply = (x: Tried) => {
    const st = useApp.getState();
    st.stop();
    setApplied(x);
    st.applySettings(applyFix(run.design, x.patch));
    st.setScenario(structuredClone(run.scenario));
    st.run();
  };
  const compare = (x: Tried) =>
    useApp.getState().openCompare([
      { key: 'fix:before', name: t('This run'), design: run.design, scenario: run.scenario },
      { key: 'fix:after', name: titleOf(x), design: applyFix(run.design, x.patch), scenario: run.scenario },
    ]);

  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);

  const running = !end;
  const good = report?.tried.filter((x) => x.verdict === 'fixed' || x.verdict === 'helps') ?? [];
  const worse = report?.tried.filter((x) => x.verdict === 'worse') ?? [];
  const none = report?.tried.filter((x) => x.verdict === 'same') ?? [];
  return (
    <aside role="region" aria-label={t('Find a fix')} className="flex h-full w-[380px] flex-col border-l border-[var(--line)] bg-[var(--chrome)]" data-testid="find-fix" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--line)] px-4 py-3">
        <Wrench size={18} className="muted" />
        <div className="text-[16px] font-semibold">{t('Find a fix')}</div>
        <button ref={first} className="btn ml-auto" onClick={close} aria-label={t('Close')}>
          <X size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 text-[14px] leading-relaxed">
        {report && <Before base={report.base} />}
        <div aria-live="polite">
          {running && (
            <div data-testid="find-fix-running">
              <div className="flex items-center gap-1.5">
                <Hourglass size={14} className="muted shrink-0" />
                {!p || p.phase === 'single' ? t('Trying one change at a time: {i} of {n}', { i: p?.done ?? 0, n: p?.of ?? '…' }) : p.phase === 'pairs' ? t('No single change is enough. Trying pairs: {i} of {n}', { i: p.done, n: p.of }) : t('Checking the best with other random traffic: {i} of {n}', { i: p.done, n: p.of })}
              </div>
              <div className="sd-fix-bar mt-1.5"><i style={{ width: `${p?.of ? (100 * p.done) / p.of : 0}%`, background: 'var(--accent)' }} /></div>
            </div>
          )}
          {end?.error && <p style={{ color: 'var(--bad-ink)' }} data-testid="find-fix-error">{t('The search failed: {e}', { e: end.error })}</p>}
          {end?.cancelled && <p className="muted" data-testid="find-fix-cancelled">{t('Stopped early. This is what was found so far.')}</p>}
          {end?.report && <p className="font-medium" data-testid="find-fix-headline">{headline(end.report)}</p>}
        </div>
        {on === undefined && good.length > 0 && <p style={{ color: 'var(--warn-ink)' }} data-testid="find-fix-edited">{t('The design was edited after this run, so these changes cannot be applied to it. Run it again and search again.')}</p>}

        {report && good.length > 0 && (
          <ol className="space-y-2" data-testid="find-fix-list">
            {good.slice(0, SHOWN).map((x) => (
              <Card key={x.id} x={x} report={report} run={run} applied={on === x.id} canApply={on !== undefined} onApply={() => apply(x)} onCompare={() => compare(x)} />
            ))}
          </ol>
        )}
        {report && good.length > SHOWN && <Rest title={t('Also help: {n}', { n: good.length - SHOWN })} list={good.slice(SHOWN)} report={report} run={run} testId="find-fix-more" />}
        {report && !running && worse.length > 0 && <Rest open title={t('Make it worse: {n}', { n: worse.length })} list={worse} report={report} run={run} testId="find-fix-worse" />}
        {report && !running && none.length > 0 && <Rest title={t('Make no real difference: {n}', { n: none.length })} list={none} report={report} run={run} testId="find-fix-none" />}

        {end && report && (
          <p className="faint text-[13px]" data-testid="find-fix-note">
            {t('Each change ran on the same scenario as this run. Only settings were changed: processing times, error rates, fixed hit rates and the traffic stay as they are, and no component was added.')}
            {report.left > 0 && ` ${t('{n} more changes, on parts with less trouble, were not tried.', { n: report.left })}`}
          </p>
        )}
      </div>
      {running && (
        <div className="flex shrink-0 justify-end border-t border-[var(--line)] px-4 py-3">
          <button className="btn" onClick={cancel} data-testid="find-fix-cancel">{t('Stop')}</button>
        </div>
      )}
    </aside>
  );
}

const titleOf = (x: Tried) => x.parts.map((c) => t(LEVERS[c.lever].title)).join(' + ');

/** What the search starts from. */
function Before({ base }: { base: Outcome }) {
  const list = troubles(base);
  return (
    <div className="card px-3 py-2" data-testid="find-fix-before">
      <div className="muted text-[13px]">{t('This run')}</div>
      <div className="font-medium">{list.length ? list.join(t(', @@list')) : t('Nothing went wrong. p99 {p}', { p: fmtMs(base.p99) })}</div>
      {base.healthyFromS === null && <div style={{ color: 'var(--bad-ink)' }}>{t('It never recovers: requests still fail when the run ends.')}</div>}
    </div>
  );
}

function Card({ x, report, run, applied, canApply, onApply, onCompare }: { x: Tried; report: FixReport; run: RunData; applied: boolean; canApply: boolean; onApply: () => void; onCompare: () => void }) {
  const { base, goal } = report;
  const o = x.outcome;
  const lines = useMemo(() => patchLines(run.design, x.patch), [run, x]);
  const cost = o.costPerMonth - base.costPerMonth;
  const [was, now] = goal === 'slow' ? [base.p99, o.p99] : [base.wrong, o.wrong];
  const top = Math.max(was, now, 1e-9);
  const fixed = x.verdict === 'fixed';
  return (
    <li className="card px-3 py-2.5" data-testid="find-fix-card" data-verdict={x.verdict} data-fix={x.id}>
      <div className="flex items-start gap-2">
        <div className="font-semibold">{titleOf(x)}</div>
        <span className="sd-pill ml-auto shrink-0" style={{ '--pill': fixed ? 'var(--ok)' : 'var(--warn)' } as React.CSSProperties}>{fixed ? t('Fixes it') : t('Helps')}</span>
      </div>
      <ul className="muted text-[13px] leading-snug">
        {lines.slice(0, 4).map((l) => <li key={l} className="[overflow-wrap:anywhere]">{l}</li>)}
        {lines.length > 4 && <li>{t('and {n} more', { n: lines.length - 4 })}</li>}
      </ul>
      <div className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-[13px]" aria-hidden>
        <span className="faint">{t('Before')}</span>
        <div className="sd-fix-bar"><i style={{ width: `${(100 * was) / top}%`, background: 'var(--bad)' }} /></div>
        <span className="num text-right">{goal === 'slow' ? fmtMs(was) : share(was)}</span>
        <span className="faint">{t('After')}</span>
        <div className="sd-fix-bar"><i style={{ width: `${(100 * now) / top}%`, background: fixed ? 'var(--ok)' : 'var(--warn)' }} /></div>
        <span className="num text-right">{goal === 'slow' ? fmtMs(now) : share(now)}</span>
      </div>
      <span className="sr-only">{effect(o, goal)}</span>
      <div className="mt-1.5 space-y-1 text-[13px] leading-snug">
        {x.parts.map((c) => <p key={c.id}>{t(LEVERS[c.lever].why)}</p>)}
        {base.healthyFromS === null && o.healthyFromS !== null && <p>{t('With it the system recovers.')}</p>}
        {caveats(base, x).map((c) => <p key={c} style={{ color: 'var(--warn-ink)' }}>{c}</p>)}
        <p className="faint">
          {Math.abs(cost) < 1 ? t('Costs the same.') : cost > 0 ? t('Costs {d} more a month.', { d: fmtUsd(cost) }) : t('Costs {d} less a month.', { d: fmtUsd(-cost) })}
          {x.seeds && x.seeds.held === x.seeds.of ? ` ${t('Same result in {n} of {n} runs with different random traffic.', { n: x.seeds.of })}` : ''}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={onApply} disabled={!canApply || applied} data-testid="find-fix-apply">
          {applied ? <CircleCheck size={14} /> : <Play size={14} />} {applied ? t('On the canvas@@applied') : t('Apply and run')}
        </button>
        <button className="btn" onClick={onCompare} data-testid="find-fix-compare">
          <Columns2 size={14} /> {t('Compare')}
        </button>
      </div>
    </li>
  );
}

/** The other results, one line each. */
function Rest({ title, list, report, run, testId, open }: { title: string; list: Tried[]; report: FixReport; run: RunData; testId: string; open?: boolean }) {
  return (
    <details className="border-t border-[var(--line)] pt-2" open={open} data-testid={testId}>
      <summary className="cursor-pointer font-medium">{title}</summary>
      <ul className="mt-1 space-y-1.5 text-[13px] leading-snug">
        {list.map((x) => (
          <li key={x.id} className="flex gap-1.5" data-fix={x.id}>
            {x.verdict === 'worse' && <CircleX size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--bad)' }} />}
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{titleOf(x)}</span> <span className="num muted">{effect(x.outcome, report.goal)}</span>
              <div className="faint">{patchLines(run.design, x.patch).slice(0, 2).join(t(', @@list'))}</div>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
