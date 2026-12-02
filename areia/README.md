# Areia

Areia makes videos from typed timelines. You declare a timeline with
`Timeline.define({...}).make({...})`: a params schema, a state schema, markers folded
by `evolve`, derived read models, and a `view` that renders each frame to the
DOM. The CLI captures frames in Chromium and encodes them with FFmpeg.

Supported Node: `>=24` (developed on 24.22).

Chromium comes from Playwright, not the system browser:

```bash
bunx playwright install chromium
```

FFmpeg must provide `libx264`, and `ffprobe` must be installed alongside it.

Pinned versions: effect 4.1.7, alchemy and @alchemy.run/domain 2.0.0-beta.87,
@stylexjs/stylex and @stylexjs/unplugin 0.19.2, vite 8.4.0, playwright 1.65.1,
typescript 7.0.2.

## Concepts

- **Timeline.** `Timeline.define({ name, resolution, frameRate, duration, params, state, markers,
  keyframes })` declares the static shape; `.make({ init, markers, rules, evolve,
  derive, view })` provides the behavior. A timeline with no `prepares` is also a
  JSX component: `<Release start={45} params={params} />`. Timelines borrow editor
  vocabulary from Final Cut Pro, DaVinci Resolve and CapCut: markers fire at frames,
  keyframes animate values, timelines nest as compound clips, generators run alongside,
  and every frame reads as `HH:MM:SS:FF` timecode.
- **Markers + evolve.** Markers are timeline events. `markers` schedules them
  (`Marker.at(24, ReleaseMarker.LabelShown())`); `evolve` folds each fired marker into
  the state (`LabelShown: ($) => $.evolve({ label: true })`). A timeline without
  markers declares `markers: Marker.TaggedEnum({})` and omits `markers`, `rules` and
  `evolve`.
- **Rules.** `Marker.after(Trigger, delay, (trigger) => ...)` derives one marker from
  another: when `Trigger` fires at frame f, the derived marker fires at f + delay
  (dropped if at or past `duration`; rules chain).
- **Keyframes.** Named keyframe animations, e.g. `keyframes: { entrance:
  [{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "easeOut" }] }`.
  The ease name on the destination keyframe shapes the whole segment (frame 9 of
  0→18 samples exactly 0.875).
- **Derive.** A pure function of the keyframe values (and anything else the timeline
  needs) producing the animated values the view consumes:
  `derive: ({ keyframes }) => ({ opacity: keyframes.entrance, offsetY:
  (1 - keyframes.entrance) * 32 })`.
- **View.** `view: ({ params, state, derived, generators }) => <section>…</section>`
  renders one frame. Styles use StyleX; no daisyUI or Tailwind.
- **Child timelines (compound clips).** A timeline without `prepares` nests inside another timeline's
  view as a JSX component. `<Intro start={0} duration={60} params={{ title:
  params.product }} />` plays Intro's local frames 0–59 while the parent is at
  frames 0–59; outside its window it renders nothing. `duration` defaults to
  the child's own duration.
- **Prepares.** External data is fetched before rendering through
  `Prepare.Service` lookups declared in `prepares` and frozen into
  `render.json`, so replays never touch the network:

```ts
export class ReleaseLookup extends Prepare.Service<ReleaseLookup>()("ReleaseLookup", {
  args: { releaseId: Schema.String },
  success: Schema.Struct({ product: Schema.String, headline: Schema.String }),
})

const WithData = Timeline.define({
  // ...
  params: Schema.Struct({ releaseId: Schema.String }),
  prepares: { release: { service: ReleaseLookup, args: ({ params }) => ({ releaseId: params.releaseId }) } },
}).make({
  init: () => ({}),
  view: ({ prepared }) => <h1>{prepared.release.headline}</h1>,
}).pipe(Timeline.provide(ReleaseLookup.layer))
```

- **Generators.** `Generator.make({ state, seed, init, step,
  checkpointEvery })` runs a seeded particle-style generator alongside the
  marker fold: `init` builds the state, `step` advances it one frame with a seeded
  `rng` (`next`/`range`/`int`, identical in Node and Chromium). State at frame
  f is `init` then `step` for frames 0..f, checkpointed every N frames.
- **Determinism and sample hashes.** Every frame hashes `{ frame, markers, state,
  keyframes, derived, generators }` (canonical JSON with numbers rounded to 12
  significant digits → 64-bit hex; the rounding absorbs last-bit `Math`
  differences between Node/Bun and Chromium). Freeze records one checksum per
  frame from the frozen headless bundle. Capture fails when a browser frame
  disagrees; `inspect` and `replay` re-hash every frame with the frozen
  evaluator first and fail on the first mismatch.

## Release example

`examples/release/` is the end-to-end demo: `release.timeline.tsx` (timeline),
`release.json` (params), `release.css` plus `assets/` (font, mark, license).
`examples/launch/` composes it: `intro.timeline.tsx` (a 60-frame sparks intro),
`launch.timeline.tsx` (the 165-frame composition), `launch.json` (params).

```bash
areia dev examples/release/release.timeline.tsx --params examples/release/release.json
areia render examples/release/release.timeline.tsx --params examples/release/release.json --out out/release.mp4
areia dev examples/launch/launch.timeline.tsx --params examples/launch/launch.json
areia render examples/launch/launch.timeline.tsx --params examples/launch/launch.json --out out/launch.mp4
areia inspect out/release.areia/render.json --frame 9
areia replay out/release.areia/render.json --frame 9 --out out/frame-009.png
areia replay out/release.areia/render.json --out out/release-copy.mp4
```

The release timeline's only named keyframes are `entrance`, a two-keyframe fade from 0
to 1 over frames 0–18. `LabelShown` fires at frame 24 and flips `state.label`,
swapping the non-breaking-space placeholder for the product name; a rule derives `Pulsed`
(strength 1) twelve frames later, which folds into `state.pulse` but never
reaches the view, so it affects no pixels.

`areia dev` opens the Areia viewer: play, pause, previous/next frame stepping, a
scrubber, a readout with frame, timecode and sample hash, a marker index (every
scheduled marker with its frame and source; fired markers are marked, click one to
seek), an inspector with state, keyframes, derived values, generators and clip
traces, and a region for params/preparation errors. Preparation runs on
the dev server; editing the timeline or the params file pushes a fresh snapshot
and keeps the current frame. The stage renders at the timeline's native size
(1920×1080) and the outer wrapper scales it down with a CSS transform.

`areia render` freezes the prepared input and the built bundle into the replay
directory `out/release.areia/` (a `render.json` manifest plus `bundle/`). The
directory moves as a unit: `inspect` evaluates frames in plain Node from the
frozen headless bundle without starting Chromium, and `replay` re-renders a
single PNG or the full MP4 from the saved manifest without touching the source
project.

The `Areia Demo` font face in `release.css` loads
`assets/DejaVuSans.ttf`; the redistribution license sits next to the font at
`assets/DejaVu-LICENSE`.

### `render.json` v3 fields

```ts
{
  version: 3,
  timeline: { name, width, height, frameRate, duration },
  input: { params, prepared },   // frozen JSON: params plus one entry per prepare lookup
  checksums: string[],          // one sample hash per frame, from the frozen headless bundle
  entries: { html: "bundle/index.html", js: "bundle/headless.mjs" },
  files: [{ path, sha256 }],    // sorted, relative to the .areia dir
  renderer: { areia, playwright, chromium, capture: { ... } },
  encoding: { ffmpeg, codec: "libx264", pixelFormat: "yuv420p", frameRate, width, height, frames },
}
```

The entry file must end in `.timeline.tsx` or `.timeline.ts` and default-export a
timeline. The manifest id is the sha256 of the exact `render.json` bytes.

## Testing with `areia/testing`

`VideoStory.make` builds a story around a timeline; `seek` moves to a frame,
`expectDerived` asserts on derived values, `Locator.text` finds rendered text,
and `VideoStory.check` runs the story headlessly:

```tsx
import { VideoStory, Locator } from "areia/testing"

const story = VideoStory.make(Release, { product: "Areia", headline: "Videos, from typed frames" })
await story.seek(0)
story.expectDerived({ opacity: 0 })
await story.seek(24)
await Locator.text("Areia").waitFor(story)
await VideoStory.check(story)
```

## Strict JSX rules

Views use strict ilha-style JSX (`areia/dom/jsx-runtime`): every element needs
a closed tag, attributes are per-tag typed with `aria-*`/`data-*` template
keys, and event props are removed — `onclick` on any tag is a type error.
`style` accepts a string or a `Record<string, string | number | null |
undefined>`; both `class` and `className` are accepted.
