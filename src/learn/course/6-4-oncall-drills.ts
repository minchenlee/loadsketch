// 6.4 On-call drills: a repeatable triage workflow and all 8 live on-call incidents.
import { tx } from '../../i18n/index.ts';
import type { Lesson } from '../lesson.ts';

const INTRO = tx(
  'In this set of on-call drills, every alert (a page) intentionally shows only what users feel—more errors or higher latency—and never names the broken component, so you practice diagnosing from evidence.\n\nFollow a repeatable 4-step triage loop instead of guessing:\n1. Check the symptom and timeline: when did errors or p99 jump, and did they jump together?\n2. Find the bottleneck and failure reason: open only the most likely component metrics.\n3. Separate the symptom from the root cause: a busy API server is often a victim waiting on a slow database or retrying a dead cache.\n4. Apply the smallest fix and verify recovery: check that errors and latency drop without breaking other traffic.',
);

const CLUES = tx(
  'Before you open component metrics, use the symptom pattern to narrow down the failure family:\n\n• Errors jump without a latency spike: fast failures, such as one broken server instance or random database errors.\n• Latency jumps with few or no errors: periodic stop-the-world pauses or a single slow instance queuing requests.\n• Both errors and latency jump together: a slow dependency or database holding upstream slots, or a sudden traffic surge.\n• Almost everything fails and never recovers: a retry storm or feedback loop hammering a dead or overloaded part.\n\nEach drill gives you 2 free component inspections before costing points, so let the symptom pattern guide where you look first.',
);

const oncallDrills: Lesson = {
  id: '6.4',
  title: tx('On-call drills'),
  unit: 6,
  order: 4,
  minutes: 80,
  wave: 2,
  example: 'gray-failure',
  scenario: 'gray-failure',
  intro: INTRO,
  questions: [],
  challenges: [],
  terms: [
    {
      term: tx('On-call (paging)'),
      plain: tx('A rotation where an engineer receives automated alerts about user-facing symptoms and investigates live incidents.'),
      example: tx('A hospital doctor carrying a pager who is called whenever a patient’s vital signs drop.'),
    },
    {
      term: tx('Triage'),
      plain: tx('A fast, structured process to read symptoms, isolate the failing part, and restore service before digging into long-term cleanup.'),
      example: tx('An emergency room nurse checking breathing and pulse first to decide which patient needs immediate care.'),
    },
    {
      term: tx('Root cause'),
      plain: tx('The underlying fault that triggered an outage, as opposed to the downstream symptoms or busy victim components it creates.'),
      example: tx('A fallen tree blocking a bridge (root cause) vs. the mile-long traffic jam behind it (symptom).'),
    },
  ],
  learn: [
    tx('How to start from user-facing symptom alerts when the faulty component is hidden in these drills'),
    tx('How to spot a partial failure where errors jump while average utilization stays low'),
    tx('How to match symptom patterns to failure families before inspecting metrics'),
    tx('How to triage, isolate the root cause, and verify the smallest fix across 8 simulated on-call drills'),
  ],
  learnAt: [0, 1, 2, 3],
  recap: [
    tx('In these drills, each page shows only user symptoms, not the cause: check the timeline, inspect metrics selectively, and separate victims from the root cause.'),
    tx('Errors without a latency jump point to fast failures; latency jumps without errors point to pauses or queueing; non-recovering failures point to retry loops.'),
    tx('Always verify your fix against the full run so you do not trade one failure mode for another.'),
  ],
  steps: [
    {
      kind: 'read',
      title: tx('The 4-step triage loop'),
      text: INTRO,
      key: tx('In these drills, each page shows only user symptoms, not the cause: follow a repeatable triage loop to isolate the root cause before you change anything.'),
    },
    {
      kind: 'run',
      title: tx('Warm-up: spot a partial failure'),
      text: tx('Press Run on this gray-failure warm-up. Watch what happens at second 20 in the bottom charts and Results tab: requests fail even though overall utilization looks calm.'),
      look: { panel: 'bottom' },
      show: ['failRate', 'p99', 'busiest'],
    },
    {
      kind: 'read',
      title: tx('Reading symptom clues'),
      text: CLUES,
    },
    {
      kind: 'practice',
      title: tx('Drills 1–4: gray failures and slow dependencies'),
      text: tx('Open each drill, read the page, inspect up to 2 components for free, identify the faulty component and fault type, and apply a fix that passes the goal.'),
      items: [
        { kind: 'oncall', id: 'gray-errors' },
        { kind: 'oncall', id: 'slow-dependency' },
        { kind: 'oncall', id: 'db-slow' },
        { kind: 'oncall', id: 'gray-slow' },
      ],
    },
    {
      kind: 'practice',
      title: tx('Drills 5–8: pauses, spikes, and outages'),
      text: tx('Finish the remaining 4 drills: periodic GC pauses, a traffic surge, random database errors, and a cache outage that triggers a retry storm.'),
      items: [
        { kind: 'oncall', id: 'gc-pause' },
        { kind: 'oncall', id: 'traffic-spike' },
        { kind: 'oncall', id: 'db-errors' },
        { kind: 'oncall', id: 'cache-down' },
      ],
    },
  ],
};

export default oncallDrills;
