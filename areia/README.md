# Areia

Areia makes videos from a typed composition and a StyleX DOM view. You declare
a composition (`Composition.make`) with a props schema, named animation tracks,
and a pure `sample` function; a `defineDomView` view renders each sampled frame
to the DOM, and the CLI captures frames in Chromium and encodes them with
FFmpeg.

Supported Node: `>=24` (developed on 24.22).

Chromium comes from Playwright, not the system browser:

```bash
bunx playwright install chromium
```

FFmpeg must provide `libx264`, and `ffprobe` must be installed alongside it.

Pinned versions: effect 4.1.7, alchemy and @alchemy.run/domain 2.0.0-beta.87,
@stylexjs/stylex and @stylexjs/unplugin 0.19.2, vite 8.4.0, playwright 1.65.1,
typescript 7.0.2.

## Release example

`examples/release/` is the end-to-end demo: `release.video.ts` (composition),
`release.view.tsx` (view), `release.json` (props), `release.css` plus
`assets/` (font, mark, license).

```bash
areia dev examples/release/release.view.tsx --props examples/release/release.json
areia render examples/release/release.view.tsx --props examples/release/release.json --out out/release.mp4
areia inspect out/release.areia/render.json --frame 9
areia replay out/release.areia/render.json --frame 9 --out out/frame-009.png
areia replay out/release.areia/render.json --out out/release-copy.mp4
```

The composition's only named track is `entrance`, a two-keyframe fade from 0 to
1 over frames 0–18. The destination keyframe carries `ease: "outCubic"`, so the
ease name on the second keyframe shapes the whole 0→18 segment (frame 9 samples
exactly 0.875); the view turns that value into opacity and a 32px rise.

`areia dev` opens a preview: play, pause, previous/next frame stepping, a
scrubber, a frame-number readout, a `<pre>` with the named track values and
sampled output, and a region for props/preparation validation errors. The stage
renders at the composition's native size (1920×1080) and the outer wrapper
scales it down with a CSS transform so it fits the page.

`areia render` freezes the prepared input and the built bundle into the replay
directory `out/release.areia/` (a `render.json` manifest plus `bundle/`). The
directory moves as a unit: `inspect` reads the manifest and re-samples frames
in plain Node without starting Chromium, and `replay` re-renders a single PNG
or the full MP4 from the saved manifest without touching the source project.

The `Areia Demo` font face in `release.css` loads
`assets/DejaVuSans.ttf`; the redistribution license sits next to the font at
`assets/DejaVu-LICENSE`.
