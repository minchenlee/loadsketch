// 6.5 Architect track: import Terraform, find the limit (guided walkthrough on three-tier / steady).
// No prediction questions and no challenges: architects model bespoke systems (including Custom service,
// which practice judges reject via customUsed()) and validate them with Find limit and Compare.
import { tx } from '../../i18n/index.ts';
import type { Lesson } from '../lesson.ts';

const INTRO = tx(
  'Before a major launch, traffic spike, or redesign, a static architecture diagram cannot tell you which tier will saturate first. Turning your infrastructure into a runnable discrete-event model lets you test bottlenecks and headroom before touching production.\n\nIn this guide, you will walk through the architect workflow: importing a Terraform plan from the CLI (or pasting a JSON design), running Find limit against default SLO targets, scaling the bottleneck, and reading the modeling assumptions and caveats.',
);

const lesson: Lesson = {
  id: '6.5',
  title: tx('Architect track: import Terraform, find the limit'),
  unit: 6,
  order: 5,
  minutes: 30,
  wave: 2,
  learn: [
    tx('Turn a Terraform plan or architecture diagram into a runnable model'),
    tx('Import Terraform plans with loadsketch import terraform and check findings'),
    tx('Measure the traffic ceiling with Find limit and shift capacity at the bottleneck'),
    tx('Read modeling assumptions, scaling caveats, and compare versions before editing'),
  ],
  learnAt: [0, 1, 3, 4],
  recap: [
    tx('Import a Terraform plan with loadsketch import terraform to get a runnable baseline and static findings before touching production.'),
    tx('Find limit returns the highest tested steady traffic below the first failing step that meets the default SLO targets (p99 <= 1000 ms, error rate <= 1%, async failures = 0%, drain <= 120 s) and names the component that breaks first.'),
    tx('Every model rests on assumptions and scaling approximations (k > 1): review the Find limit panel’s assumptions list and estimate-sourced parameters, test saturation or short-TTL cases carefully, and compare versions side by side.'),
  ],
  terms: [
    {
      term: tx('Infrastructure as Code (Terraform)'),
      plain: tx('Defining servers, databases, and networks in versioned configuration files that produce a repeatable plan before applying changes.'),
      example: tx('A building blueprint with an exact bill of materials that contractors review before pouring concrete.'),
    },
    {
      term: tx('Scaling factor (k)'),
      plain: tx('A simulation speedup ratio that divides traffic and component capacity by k (subject to rounding and capacity floors), keeping utilization approximately unchanged.'),
      example: tx('Testing a 1/10th scale model of a highway with 1/10th as many cars and roughly 1/10th as many lanes.'),
    },
    {
      term: tx('Modeling assumption'),
      plain: tx('An estimated parameter—such as instance concurrency, cache hit ratio, or service time—inferred when exact production metrics are missing.'),
      example: tx('Estimating a kitchen’s cooking time at 5 minutes per dish when designing a restaurant before opening day.'),
    },
  ],
  example: 'three-tier',
  scenario: 'steady',
  intro: INTRO,
  questions: [],
  challenges: [],
  steps: [
    {
      kind: 'read',
      title: tx('Model before you build'),
      text: INTRO,
      key: tx('Model your architecture before launch to see which tier saturates first under load.'),
    },
    {
      kind: 'read',
      title: tx('Import from Terraform or paste JSON'),
      text: tx(
        'To model existing cloud infrastructure, export a Terraform plan to JSON and import it with the CLI:\n\n1. Generate the plan JSON:\n   terraform plan -out=tfplan\n   terraform show -json tfplan > plan.json\n\n2. Import, generate a report, and search for the traffic ceiling:\n   loadsketch import terraform plan.json --out design.json --report report.md --find-limit\n\nAdd --answers answers.json for non-traffic values Terraform does not know (such as custom SLO limits, node service times, cache hit ratios, or connection pool sizes), and --strict in CI to fail only on definite high-severity findings (assumptions never block). Keep traffic out of answers.json when searching for the ceiling.\n\nIf you instead want to test one specific traffic load (traffic.peakRps and optional traffic.readRatio in answers.json), run with --simulate (note that when answers.json contains traffic, --find-limit also simulates that fixed peak instead of searching for the ceiling).\n\nIf you are sketching a new design without Terraform, open Paste design JSON in the app to paste a design JSON or an AI-generated architecture. For bespoke components not in the catalog, use Custom service—just note that practice challenges reject Custom service, so use Find limit and Compare to evaluate your own systems.',
      ),
    },
    {
      kind: 'run',
      title: tx('Run baseline and Find limit'),
      text: tx(
        'Press Run to simulate the baseline three-tier architecture under steady traffic (800 requests/s). Notice how busy each tier is in the Results tab.\n\nNext, press Find limit in the simulator’s run bar. It doubles steady traffic until failure, then bisects to report the highest tested passing traffic below the first failing step against the default SLO targets (p99 <= 1000 ms, error rate <= 1%, async failures = 0%, drain <= 120 s). When it finishes, open the Assumptions section inside the Find limit panel to see any scaling factor (k > 1) and estimate-sourced parameters used in the search.',
      ),
      look: { tab: 'results' },
      show: ['p99', 'failRate', 'busiest'],
    },
    {
      kind: 'try',
      title: tx('Double the bottleneck'),
      text: tx(
        'In the baseline run, the API servers are the busiest tier. Double the API server instances from 3 to 6, then run the simulation and press Find limit again.\n\nHow much higher does the passing traffic ceiling climb, and does the API tier stay the first component to hit its limit or does another tier take over?',
      ),
      patch: [{ node: 'api', params: { instances: 6 } }],
      look: { node: 'api' },
      show: ['p99', 'failRate', 'busiest'],
    },
    {
      kind: 'read',
      title: tx('Check assumptions and compare versions'),
      text: tx(
        'Check both the Assumptions list in the web Find limit panel and the assumptions section of imported reports/JSON. Only parameters whose source is marked as an estimate (such as inferred Terraform instance sizes or estimate-tagged defaults) are listed automatically there—hand-sketched designs without source metadata and values you explicitly supply via --answers are not listed as estimates, so review your own settings directly too.\n\nKnow what the simulator does NOT prove:\n• Scaling factor (k > 1) caveats: because capacity is rounded and subject to floors, utilization is only approximately preserved; near saturation (utilization around 93%), shrinking slots per instance inflates Erlang C wait times; short cache TTLs (~1 s) under-predict hit rate because clock time does not scale; and token-bucket rate limiters approximate bursts differently under scaling.\n• Generic abstractions: components model queueing and concurrency, not Postgres MVCC, Redis memory eviction, TCP congestion, or disk I/O.\n\nBefore editing Terraform, save snapshots in Versions and open Compare to check latency, error rate, and cost side by side.',
      ),
    },
  ],
};

export default lesson;
