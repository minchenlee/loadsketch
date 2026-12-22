// The compare view (roadmap-next M2, Q6–Q8, Q11): up to 4 runs side by side. One is the baseline;
// the others show how much they differ from it, and what changed in their design. Desktop also
// overlays their failure share and p99 over time (from a run again; phones show the table only).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, GitCompareArrows, Link, TriangleAlert, X } from 'lucide-react';
import { useApp } from '../store.ts';
import { METRICS, delta, overlay, rerunDiffers, type Again, type CompareItem } from '../compare.ts';
import { keptRuns } from '../curves.ts';
import { describeChange, describeScenarioChange, diffDesigns, diffScenarios } from '../designDiff.ts';
import type { VersionSummary } from '../versions.ts';
import type { CompareReply, CompareRequest } from '../../worker/compare.worker.ts';
import { useExit, useModal } from '../modal.ts';
import { usePhone } from '../phone.ts';
import { PALETTE } from '../ui.ts';
import { Chart } from './Chart.tsx';
import { useCauseHidden } from './OnCall.tsx';
import { fmtWhen } from './Versions.tsx';
import { copyLink, encodeCompare, MAX_SHARE_COMPARE } from '../share.ts';
import { getLang, t } from '../../i18n/index.ts';

/**
 * Each item's run again: the curve this tab kept when there is one (M14 B), else a worker of its own,
 * all at the same time (M14 A, at most MAX_COMPARE). Results arrive one by one; closing the view or
 * another comparison stops every worker.
 */
function useRunsAgain(items: CompareItem[]): (Again | undefined)[] {
  const [again, setAgain] = useState<(Again | undefined)[]>(() => keptRuns(items));
  useEffect(() => {
    const kept = keptRuns(items);
    setAgain(kept);
    const workers = items.flatMap((x, i) => {
      if (kept[i]) return [];
      const w = new Worker(new URL('../../worker/compare.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<CompareReply>) => {
        const r = ev.data;
        setAgain((a) => a.map((y, j) => (j === r.i ? ('error' in r ? { error: r.error } : { summary: r.summary, series: r.series }) : y)));
        w.terminate();
      };
      // a worker that cannot start or load: that version's line says so, the others go on
      w.onerror = (ev) => {
        ev.preventDefault();
        setAgain((a) => a.map((y, j) => (j === i ? { error: ev.message || t('could not start') } : y)));
        w.terminate();
      };
      const req: CompareRequest = { lang: getLang(), i, design: x.design, scenario: x.scenario };
      w.postMessage(req);
      return [w];
    });
    return () => workers.forEach((w) => w.terminate());
  }, [items]);
  return again;
}

export function CompareHost() {
  const items = useApp((s) => s.compare);
  const key = useApp((s) => s.compareKey);
  if (!items) return null;
  // a new comparison (another link in the same tab) starts afresh: baseline, runs, share note
  return <CompareDialog key={key} items={items} onClose={() => useApp.getState().closeCompare()} />;
}

function CompareDialog({ items, onClose }: { items: CompareItem[]; onClose: () => void }) {
  const [closing, close] = useExit(onClose);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, close);
  const phone = usePhone();
  const hidden = useCauseHidden();
  const [baseKey, setBase] = useState(items[0].key);
  const base = items.find((x) => x.key === baseKey) ?? items[0];
  const again = useRunsAgain(items);
  const summaryOf = (i: number): VersionSummary | undefined => {
    const a = again[i];
    return items[i].summary ?? (a && 'summary' in a ? a.summary : undefined);
  };
  const baseIndex = items.indexOf(base);
  const baseSummary = summaryOf(baseIndex);

  // other scenarios than the baseline's: the numbers are not like for like (Q8=A)
  const scenarioDiffs = useMemo(() => items.map((x) => (x === base ? [] : diffScenarios(base.scenario, x.scenario))), [items, base]);
  const mixed = scenarioDiffs.some((d) => d.length > 0);
  const designDiffs = useMemo(() => items.map((x) => (x === base ? [] : diffDesigns(base.design, x.design))), [items, base]);

  const series = again.map((a) => (a && 'series' in a ? a.series : undefined));
  const colors = items.map((_, i) => PALETTE[i % PALETTE.length]);
  // A, B, C, D: versions often share the design's name
  const letter = (i: number) => String.fromCharCode(65 + i);
  const title = (i: number) => `${letter(i)} · ${items[i].name}`;
  const chartSeries = items.map((x, i) => ({ label: x === base ? t('{name} (baseline)', { name: letter(i) }) : letter(i), color: colors[i], dash: x === base }));
  const stale = items.some((x, i) => {
    const a = again[i];
    return x.summary && a && 'summary' in a && rerunDiffers(x.summary, a.summary);
  });
  const metrics = METRICS;

  // a link to this comparison: the baseline first (Q9=A: at most 2 runs)
  // what the last share did; shown in this dialog (the app behind it is inert and cannot be read)
  const [link, setLink] = useState<{ url: string; copied: boolean; long: boolean } | null>(null);
  const [shared, setShared] = useState(false);
  const canShare = items.length <= MAX_SHARE_COMPARE;
  const share = async () => {
    const runs = [base, ...items.filter((x) => x !== base)].map((x) => ({ name: x.name, design: x.design, scenario: x.scenario }));
    const r = await copyLink(await encodeCompare(runs));
    setLink(r);
    if (!r.copied) return;
    setShared(true);
    setTimeout(() => setShared(false), 2000);
  };

  return createPortal(
    <div className="sd-backdrop fixed inset-0 z-50 flex items-center justify-center p-6" data-closing={closing || undefined} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t('Compare versions')} className="panel sd-dialog flex max-h-[92vh] w-[min(1200px,100%)] flex-col overflow-hidden rounded-xl border shadow-2xl" data-testid="compare">
        <div className="flex shrink-0 items-center gap-3 border-b border-[var(--line)] px-4 py-3">
          <GitCompareArrows size={18} className="muted" />
          <div className="text-[16px] font-semibold">{t('Compare versions')}</div>
          <div className="muted sd-desk text-[13px]">{t('The column marked "Baseline" is the starting point; the others show how much they differ from it.')}</div>
          <button
            className="btn ml-auto"
            onClick={() => void share()}
            disabled={!canShare}
            title={canShare ? t('Copy a link that opens this comparison') : t('A share link holds at most {n} versions: compare only {n} to share.', { n: MAX_SHARE_COMPARE })}
            data-testid="compare-share"
          >
            {shared ? <Check size={14} /> : <Link size={14} />} <span className="sd-desk">{shared ? t('Copied') : t('Share')}</span>
          </button>
          <button className="btn btn-quiet" onClick={close} aria-label={t('Close')} autoFocus>
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {link && (!link.copied || link.long) && (
            <div className="card mb-3 px-3 py-2 text-[14px]" style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, var(--line))' }} data-testid="compare-share-note">
              {!link.copied && <div>{t('Cannot write to the clipboard: select the link below and copy it yourself.')}</div>}
              {link.long && <div>{t('The share link is long ({n} characters); some chat apps cut it. For a big design, share the file from "Save as JSON".', { n: link.url.length })}</div>}
              {!link.copied && (
                <input className="field mt-1.5 w-full font-mono text-[12px]" readOnly value={link.url} aria-label={t('Share link')} onFocus={(e) => e.currentTarget.select()} autoFocus data-testid="compare-share-link" />
              )}
            </div>
          )}
          {mixed && (
            <div className="card mb-3 flex items-start gap-2 px-3 py-2 text-[14px]" style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, var(--line))' }} data-testid="compare-mixed">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--warn-ink)' }} />
              <div>
                <span className="font-semibold">{t('The scenarios differ: the numbers are not like for like.')}</span> {t('The differences come from the design and the scenario together. Each version\'s scenario changes are listed below.')}
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[14px]" data-testid="compare-table">
              <thead>
                <tr>
                  <th className="w-[96px]" />
                  {items.map((x, i) => (
                     <th key={x.key} className="min-w-[160px] border-b border-[var(--line)] px-2 pb-2 text-left align-bottom font-normal" data-testid="compare-col">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colors[i] }} />
                        <span className="truncate font-semibold" title={x.name}>{title(i)}</span>
                      </div>
                      <div className="faint mt-0.5 text-[12px]">
                        {x.at !== undefined ? <span className="num">{fmtWhen(x.at)} · </span> : null}
                        {x.scenario.name ? t(x.scenario.name) : t('Custom')}
                      </div>
                      <div className="mt-1">
                        {x === base ? (
                          <span className="sd-pill" style={{ '--pill': 'var(--accent)' } as React.CSSProperties} data-testid="compare-base">{t('Baseline')}</span>
                        ) : (
                          <button className="faint text-[12px] hover:underline" onClick={() => setBase(x.key)} data-testid="compare-set-base">{t('Make baseline')}</button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics.map((m) => (
                  <tr key={m.key} data-testid={`compare-row-${m.key}`}>
                    <th className="muted whitespace-nowrap border-b border-[var(--line)] py-1.5 pr-3 text-left font-normal">{t(m.label)}</th>
                    {items.map((x, i) => {
                      const s = summaryOf(i);
                      const d = s && baseSummary && x !== base ? delta(m, baseSummary[m.key], s[m.key]) : null;
                      return (
                        <td key={x.key} className="border-b border-[var(--line)] px-2 py-1.5 align-top">
                          <span className="num font-medium">{s ? m.fmt(s[m.key]) : t('Working…')}</span>
                          {d && (
                            <span className="num ml-2 text-[13px]" style={{ color: d.tone === 'better' ? 'var(--ok-ink)' : d.tone === 'worse' ? 'var(--bad-ink)' : 'var(--ink-3)' }} data-tone={d.tone}>
                              {d.text}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {!hidden && (
                  <tr data-testid="compare-row-bottleneck">
                    <th className="muted whitespace-nowrap py-1.5 pr-3 text-left align-top font-normal">{t('Bottleneck')}</th>
                    {items.map((x, i) => {
                      const s = summaryOf(i);
                      return (
                        <td key={x.key} className="px-2 py-1.5 align-top text-[13px] leading-snug">
                          {s ? (s.bottleneck ? s.bottleneck.label : t('none')) : t('Working…')}
                        </td>
                      );
                    })}
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {!phone && (
            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="compare-charts">
              <Chart testId="compare-chart-fail" title={t('Failure rate (per second)')} data={overlay(series, 'failShare')} series={chartSeries} height={180} yMax={1.05} unit="%" />
              <Chart testId="compare-chart-p99" title={t('p99 (successful requests)')} data={overlay(series, 'p99')} series={chartSeries} height={180} unit="ms" />
            </div>
          )}
          {!phone && again.some((a) => a === undefined) && <div className="faint mt-1 text-[13px]" data-testid="compare-running">{t('Running each version again to draw the charts…')}</div>}
          {stale && <div className="faint mt-1 text-[13px]" data-testid="compare-stale">{t('Some versions were made by an older simulator: the charts come from running them again now, and can differ a little from the numbers in the table.')}</div>}
          {again.map((a, i) => a && 'error' in a ? <div key={i} className="mt-1 text-[13px]" style={{ color: 'var(--bad-ink)' }}>{t('Running "{name}" again failed: {why}', { name: title(i), why: a.error })}</div> : null)}

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2" data-testid="compare-diffs">
            {items.map((x, i) => {
              if (x === base) return null;
              const dd = designDiffs[i];
              const sd = scenarioDiffs[i];
              return (
                <section key={x.key} data-testid="compare-diff">
                  <h3 className="mb-1 flex items-center gap-1.5 text-[14px] font-semibold">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colors[i] }} />
                    {t('What "{name}" changed from the baseline', { name: title(i) })}
                  </h3>
                  {!dd.length && !sd.length ? (
                    <div className="faint text-[13px]">{t('The design and the scenario are the same.')}</div>
                  ) : (
                    <ul className="list-disc space-y-0.5 pl-5 text-[13px] leading-snug">
                      {dd.map((c, j) => (
                        <li key={`d${j}`}>{describeChange(c)}</li>
                      ))}
                      {sd.map((c, j) => (
                        <li key={`s${j}`} style={{ color: 'var(--warn-ink)' }}>{describeScenarioChange(c)}</li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
