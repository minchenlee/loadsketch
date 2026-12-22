// Adds a component with one click: beside the component that calls it and connected to it when that
// is plain (place.ts), else in the middle of the canvas, on a free place either way.
import { useCallback } from 'react';
import { useReactFlow, useStoreApi } from '@xyflow/react';
import type { DesignNode } from '../../schema/design.ts';
import { inView } from '../inView.ts';
import { reducedMotion } from '../motion.ts';
import { isPhone } from '../phone.ts';
import { besideCaller, CARD, callerFor, freeSpot } from '../place.ts';
import { useApp } from '../store.ts';
import type { LooseLine } from '../actions.ts';
import { firstView } from './Canvas.tsx';

export type AddInit = { label?: string; params?: DesignNode['params'] };

export function useAdd(): (kind: string, init?: AddInit, line?: LooseLine | null) => void {
  const { screenToFlowPosition, getViewport, setViewport, setCenter } = useReactFlow();
  const flow = useStoreApi();
  return useCallback((kind, init, line) => {
    const { nodes, edges, selected, addNode } = useApp.getState();
    const placed = nodes.map((n) => ({ id: n.id, kind: n.data.node.kind, x: n.position.x, y: n.position.y }));
    if (line) {
      // the end of the line that was let go is the side of the new card it connects to
      const at = freeSpot({ x: line.dir === 'out' ? line.at.x : line.at.x - CARD.w, y: line.at.y - 24 }, placed);
      addNode(kind, at.x, at.y, init, line.dir === 'out' ? { from: line.node } : { to: line.node });
    } else {
      const from = callerFor(kind, selected?.type === 'node' ? selected.id : null, placed, edges.map((e) => ({ from: e.source, to: e.target })));
      const caller = placed.find((n) => n.id === from);
      const el = document.querySelector('.react-flow')?.getBoundingClientRect();
      const mid = el ? screenToFlowPosition({ x: el.left + el.width / 2, y: el.top + el.height / 2 }) : { x: 0, y: 0 };
      const at = caller ? besideCaller(caller, placed) : freeSpot({ x: mid.x - CARD.w / 2, y: mid.y - 24 }, placed);
      addNode(kind, at.x, at.y, init, from ? { from } : undefined);
    }
    // a card added outside the view: show the whole design (on a phone, that card)
    const all = useApp.getState().nodes;
    const n = all[all.length - 1];
    const { width, height } = flow.getState();
    const brief = document.querySelector<HTMLElement>('.sd-brief[data-open]')?.offsetWidth ?? 0;
    if (inView({ x: n.position.x, y: n.position.y, w: CARD.w, h: CARD.h }, getViewport(), { w: width - brief, h: height })) return;
    const duration = reducedMotion() ? 0 : 300;
    if (isPhone()) void setCenter(n.position.x + CARD.w / 2, n.position.y + CARD.h, { zoom: getViewport().zoom, duration });
    else void setViewport(firstView(all, width, height), { duration });
  }, [screenToFlowPosition, getViewport, setViewport, setCenter, flow]);
}
