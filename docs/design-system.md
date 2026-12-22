# Design system

This file sets the look and motion rules of the loadsketch UI. Read it before you change the UI. All styles are in `src/app/index.css`; this file says "when to use which one".

## 1. Principles

1. **Data comes first.** Numbers, progress bars, charts and request dots are simulation results. No decoration may make them harder to read or make their changes easy to misread.
2. **Glass only for things that float over other content.** On a surface with nothing behind it, glass can't be seen and only lowers contrast.
3. **Spring motion only for the moment something appears, disappears, is pressed or is picked up.** Layout size changes don't bounce. Data changes get no animation.
4. **Color has meaning.** Category colors mean component kinds. Green, orange and red mean status. Blue means selection and the main action. Decoration must not compete with these colors.
5. **Check both dark and light.** Every change gets a screenshot check in both themes.
6. **Respect "reduce motion".** Under `prefers-reduced-motion: reduce`, every animation and spring is off.

## 2. Tokens

Tokens are defined in `:root` and `:root.dark` in `src/app/index.css`. The color values follow the kumo design system (the mapping is in the comment at the top of that file). Don't hard-code colors in components.

| Token | Use |
|---|---|
| `--bg` | Canvas and page background |
| `--chrome` | Background of fixed panels (top bar, left and right panels, run bar) |
| `--panel`, `--panel-2` | Card background, hover background |
| `--line`, `--line-strong` | Dividers, borders |
| `--ink`, `--ink-2`, `--ink-3` | Text: primary, secondary, supporting |
| `--accent` | Selection, the primary button, focus |
| `--accent-ink` | Text and icons in the accent colour (on the dark theme `--accent` is too dark to read as text) |
| `--ok`, `--warn`, `--bad` | Status. Only for status |
| `--cat-traffic` … `--cat-messaging` | Component category colors. Only for a component's icon, card and handles |
| `--series-1` … `--series-8` | One chart line per component or instance (`PALETTE` in `src/app/ui.ts`). No green, orange or red: those mean a state. The order is fixed so that neighbours stay apart for colour-blind readers, checked on both themes. From the ninth line the colours repeat, dashed |
| `--p50`, `--p95`, `--p99` | Latency percentiles: one measure at three depths, so one hue, stronger towards the tail |
| `--edge` | Edges and arrows |
| `--glass-bg` | Glass background (a translucent `--panel`) |
| `--glass-blur` | Glass blur (the `backdrop-filter` value) |
| `--dim` | The mask color behind dialogs |
| `--spring` | A curve that overshoots the end a little and comes back. **Only on `transform`** |
| `--dur` | The time for small changes such as color and border (100 ms) |

## 3. Glass

### Where glass is allowed

| Thing | class | Notes |
|---|---|---|
| Component cards on the canvas | `.sd-node` | See section 5 |
| Labels on edges | `.sd-edge-label` | |
| Cards floating over the canvas (problems, on-call) | `.card.sd-float` | Pops out of the top right corner. The title and action buttons share one row; the content is below. Equal padding on all sides |
| Other cards and buttons floating over the canvas (the design check; the read-through hint when a cache connects to a database: below the canvas on desktop, above it on phones, clear of the run card and the drawer) | `.card.sd-over`, `.btn.sd-over` | Pops out of the top left corner |
| The canvas zoom buttons | `.react-flow__controls` | |
| Dropdowns and action menus | `.sd-menu` | |
| Messages on the canvas (errors, notices, the read-through hint) | `.card.sd-over` in the `Messages` stack of `src/app/components/Canvas.tsx` | One stack: bottom of the canvas, on a phone its top. An error is shown in full, never cut, with a button to its cause |
| Chart hover tooltips | `.sd-tip` | |
| Dialogs | `.sd-backdrop` around `.sd-dialog` | The mask blurs the app behind it; the dialog is thick glass. It is 96% opaque, because people read in it and the grey backdrop must not show through; the phone drawer is 93% for the same reason |

A new overlay uses `--glass-bg` with `--glass-blur`. Don't write new opacity or blur values of your own.

### Where glass is not allowed

- The background of the top bar, the left and right panels (including the find limit panel), the run bar and the metrics panel. Nothing is behind them.
- The right panel's content and form fields. These are for reading a lot of text and typing.
- Chart cards (including an enlarged chart). They are data.
- Cards inside a dialog. The dialog is already glass; the cards inside use a solid color so the text stays clear.

## 4. Motion

### Rules

1. **Spring (`--spring`) only on `transform`.** On width, height or position it makes the things next to it shake too.
2. **Layout changes use an ease-out curve with no bounce.** Example: a panel opening and closing.
3. **Fast on press, spring on release.** Press 0.07 s, release 0.3 s.
4. **No spring on data.** Chart lines, the numbers and progress bars on cards, and request dots update on the simulation's clock.
5. **No spring on things that follow the mouse.** Example: the chart tooltip.
6. **Decorative motion must not look like data.** The only dots moving on the canvas are real requests. No decorative sparkles.
7. **Every new animation goes into the `prefers-reduced-motion` off list** (the last block of `src/app/index.css`); JS animations check `reducedMotion()` in `src/app/motion.ts`.

### Existing motion

| When | How | Where |
|---|---|---|
| A button is pressed | Shrinks to 0.955, springs back on release | `.btn:active` |
| A group or a `<details>` opens or closes | The arrow turns 90 degrees in 0.18 s, no spring | `.sd-chev`, `summary::before` |
| The pointer is on a card that can be clicked | Bluer border, deeper shadow | `.sd-lift`, `.sd-practice-item` |
| A switch toggles | The knob moves with `--spring` | `.sd-switch` |
| A menu opens | Grows out of the button's corner (`sd-pop`) | `.sd-menu` |
| A dialog opens and closes | Springs in; on close it shrinks back for 0.14 s, then is removed | `.sd-dialog`, `useExit()` in `src/app/modal.ts` |
| A floating card appears | Springs in (`sd-pop`) | `.sd-float`, `.sd-over` |
| A panel opens and closes | Slides for 0.3 s, no bounce | `Slide` in `src/app/components/Slide.tsx` |
| The left component list | The icon hops a little on hover; the whole item grows while held | `.sd-pal` |
| A design loads | Edges draw out layer by layer from the traffic source, and cards appear with them | `planEntrance()` in `src/app/motion.ts` |
| A card or edge is added | The card springs in; the edge draws out | `markNew()` in `src/app/motion.ts` |
| A card is dragged | The card tilts from the point it was grabbed and springs back on release; edges follow the handles | `src/app/components/Canvas.tsx`, `useTilt` in `src/app/motion.ts` |
| Switching examples | Cards in both designs fly to their new places; the camera fits the new design | `src/app/components/Canvas.tsx`, `springAt()` in `src/app/motion.ts` |
| A chart is enlarged | The card morphs into a dialog (view transition) | `src/app/components/Chart.tsx` |

## 5. Canvas

### Component cards (`.sd-node`)

- Cards are glass. Their only color comes from their own category color (`--cat`, set on the card by `src/app/components/ComponentNode.tsx`). The canvas background stays plain, with no background glow.
- The category color appears in five places, at fixed strengths:

| Place | Light theme | Dark theme |
|---|---|---|
| The glow outside the card (`--glow`) | 3% | 4% |
| The tint inside the card on the icon side | 5% | 5% |
| The icon's own glow (the shadow of `.sd-icon`) | 28% | 28% |
| The category color mixed into the border | 20% | 20% |
| The colored shadow under the card | 18% | Not used (a black shadow instead) |

- The glow stays faint. It must not compete for attention with the status colors (green, orange, red). To adjust it, change only `--glow`.
- The live numbers and progress bars on a card always keep full contrast. Don't fade or blur cards for emphasis.
- A selected card has an `--accent` border.

### Handles

- A handle is a ring in the category color with a dot in the middle.

### Edges (`src/app/components/FlowEdge.tsx`)

- An edge is an S-curve. An edge that goes backwards loops around underneath.
- **Edges and arrows are grey (`--edge`). No gradients, no category colors.** A selected edge uses `--accent`.
- The dots moving along an edge are requests: blue for reads, orange for writes. This is data, not decoration.
- An edge that carries only part of the traffic is dashed.
- **Edge labels must not be covered by cards.** A label is no wider than the gap between its two cards; when it doesn't fit, its parts wrap onto the next line (each part stays whole). Don't solve it with a higher z-index: the label would cover the numbers on the cards.

### Effects we don't use

- Hovering a card does not fade the other cards and edges (tried, removed).
- Clicking a card does not zoom the camera in.

## 6. Top bar (`src/app/components/TopBar.tsx`)

The top bar holds only things used every day. The order and grouping are fixed:

```
[logo] [design name][▾ File]  [Undo Redo]        [Examples][Practice][Course] | [Share] [panel toggles] [GitHub] [⋯ More]
```

- **At most 4 buttons with text** (Examples, Practice, Course, Share). Everything else is an icon or goes into a menu. "Course" was added at the user's request (2026-11-18, links to `/learn/`; icon only below 1024px wide; in the "More" menu on phones; hidden in embed); the limit used to be 3, so change this rule before adding another.
- **Actions on this design** (new design, open, import, save) go in the File menu next to the design name.
- **Things set once and rarely changed** (language, dark/light) go in the "More" menu.
- **A frame shows weight.** Links to other places (Examples, Practice, Course, GitHub) and menu buttons use `.btn-quiet`, with no frame. Actions on this design (Share) have one. The course and intro bars follow the same rule.
- The design name looks like a title. Its frame shows on hover and while editing (`.sd-quiet-field`), and its width follows the text.
- For a new feature, ask first: does it belong in the File menu, the More menu, or does it really need its own button? The default answer is a menu.
- Menus use `Menu` from `src/app/components/Menu.tsx`. Dropdown pickers use `Select` from `src/app/components/Select.tsx`.

## 7. Components at a glance

| Need | Use |
|---|---|
| Button | `.btn`; add `.btn-primary` for the main action; add `.btn-on` for the on state; icon buttons in a bar and close buttons add `.btn-quiet` (a background on hover only) |
| The name of a group in a list | `.sd-group-label` |
| A slider for a ratio | `<input type="range">` with `.sd-range` and `--v` (the value, 0 to 1) |
| A disclosure arrow | `ChevronRight` with `.sd-chev`; `<details>` has one already. No ▾ ▸ characters |
| Met or missed | `.sd-verdict` |
| A finding (for example the bottleneck) | `.card.sd-note-warn` |
| A group of exclusive or related small buttons | `.seg` around `.btn` |
| Text input | `.field` |
| Dropdown picker | `Select` from `src/app/components/Select.tsx` (not the native `<select>`) |
| Number input | `NumberField` from `src/app/components/Select.tsx` |
| Action menu | `Menu` from `src/app/components/Menu.tsx` |
| Switch | `.sd-switch` |
| Card | `.card` |
| Status label | `.sd-pill` |
| Dialog | `.sd-backdrop` + `.sd-dialog`, with `useModal()` and `useExit()` from `src/app/modal.ts` |
| A panel that opens and closes | `Slide` from `src/app/components/Slide.tsx` |
| A panel to watch while using the canvas (example: find limit) | Not a dialog: a `Slide` beside the canvas, using `--chrome`; when the canvas is too narrow, the right panel closes while it is open |

## 8. Phone layout (940px wide and below)

`usePhone()` in `src/app/phone.ts` decides which layout to use; `Shell` in `src/app/App.tsx` has the phone branch. The wide layout's top bar and run bar need about 940px, so below 940px (`PHONE_MAX`: phones, small tablets) and phones on their side (960px wide or less and 480px tall or less) use the phone layout. An embedded frame (`?embed=1`) stays at 480px and is decided by the outer page. The phone layout's own styles hang off the `.sd-phone` class with no width of their own; only the narrow dialog styles use `@media (max-width: 480px)`.

- **The canvas fills the screen.** The three panels (components, settings, charts) are still the same components, placed in `PhoneDrawer` in `src/app/components/Phone.tsx` (a drawer that slides up from the bottom; it is an overlay, so it uses glass). `PhoneTabs` at the bottom open and close the drawer; the state is the store's `drawer`.
- **The drawer slides up from the bottom and eases to a stop** (the `--sheet` curve, no spring: an overshoot would show a gap under the drawer). The run card above moves with it on the same curve. Content fades in when the tab changes. Dragging the drawer's top edge down closes it.
- **The first view does not shrink until it can't be read.** When a design is too wide, the canvas stays at 0.65× and starts from the leftmost component (where traffic starts); the rest is reached by panning. `?focus=<component id>` centers that component instead. The "fit view" button still shows the whole design. (`firstView` in `Canvas.tsx`)
- **Tapping a component or edge opens the settings drawer.** A component the drawer would cover moves to the part still visible above the drawer, at the same zoom (`useClearOfDrawer()` in `Canvas.tsx`). Picking a component from the components drawer closes the drawer.
- **The page itself does not scroll.** The closed drawer waits below the bottom edge of the screen, so `main` is `overflow-hidden`. A menu (`Menu.tsx`) that goes past the window moves back inside it.
- **Things that don't fit on a bar get `sd-desk`**, which the phone layout hides. Hidden features must be reachable elsewhere: the top bar's Share, Undo and Redo are in the "More" menu; the run bar's read ratio, duration and events are in the settings drawer's "Scenario" tab.
- **On phones, find limit keeps only its icon button** (in the run bar), and the panel opens in the drawer. What the drawer shows depends only on the store: the find limit panel when `limitOpen`, otherwise the tab drawer (`sheetOf()` in `src/app/phone.ts`). The panel is mounted only while shown, and closing the drawer or tapping another tab (`closeSheet()`, `pickTab()`) ends the search; a panel open on a wide screen shows up in the drawer when the window gets narrow.
- **The run bar is a glass card floating at the bottom edge of the canvas** (`.sd-runcard`). The find limit button is at the end of the first row (hidden while running), and the second row is for the scenario name. Practice cards don't cover it, and scroll on their own when they don't fit. When the drawer is open, the card moves above the drawer and keeps only the playback row; the scenario is changed in the settings drawer's "Scenario" tab.
- **Dialogs** nearly fill the screen on phones; multi-column content becomes one column (the example browser's categories become a row of buttons that scrolls sideways); the header's description text moves to a line under the title (`.sd-dialog-head`, `.sd-dialog-sub`).
- Embed mode (`?embed=1`) does not use the phone layout.

## 9. Charts (`src/app/components/Chart.tsx`)

- Only horizontal grid lines (`--line`). The event marks are the only vertical lines, so they stand out.
- A small chart's title stays on one line and is cut when it is too long (the tooltip and the big chart show it whole): a second line would push the time axis out of the card. What is in brackets is in quieter text.
- With no data yet, the axes are faded.
- A 1440 px window has room for the numbers on the left and three whole charts (each at least 360 px wide).

## 10. UI change checklist

1. Colors and spacing use tokens, with no hard-coded values.
2. New overlays use `--glass-bg` and `--glass-blur`; fixed surfaces and data don't use glass.
3. Spring only on `transform`.
4. New animations are in the `prefers-reduced-motion` off list.
5. Screenshots checked in both dark and light themes (headless).
6. UI text is written in English inside `t()`, with Traditional Chinese filled in `src/i18n/zh-TW.ts`.
7. When a `data-testid` moves or is renamed, `e2e/app.spec.ts` changes with it.
8. `npm run test:quick` and `npx playwright test` have run.
9. Examples with many cards (for example `saas-stripe`) still pan and zoom smoothly.
10. When the top bar, run bar, panels or dialogs change, the phone layout was checked at 390px wide (and at 700px and on its side at 844×390 when the layout switch changes) (`phone layout` in `e2e/app.spec.ts`).
