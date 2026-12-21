# stillmotion

Turn a still image into a cinematic **Ken Burns** clip — an eased pan/zoom over
a blurred letterbox background, with an optional colour grade, vignette and
opening flash. A single dependency on `ffmpeg`; no framework, no service.

```bash
node src/cli.mjs photo.jpg -m zoom-out -d 8 -z 1.25 --flash
```

It's a small, self-contained extraction of the image-animation step of a larger
video pipeline, rebuilt as a standalone CLI.

---

## Why it exists

Most "Ken Burns" effects out there are a linear zoom that runs straight into the
last frame — the single biggest tell of a cheap slideshow. stillmotion fixes two
things that make it read as *produced* instead:

1. **Eased motion.** The zoom accelerates in and settles out (a smoothstep over
   the clip) instead of moving at a constant rate. See [`src/presets.mjs`](src/presets.mjs).
2. **No hard bars.** Off-ratio stills (portrait photos, screenshots) sit on a
   blurred, darkened, zoomed *cover* of themselves, not black bars — so a 9:16
   image still fills a 16:9 frame cleanly.

## The part I'm proud of: a GPU-native zoom

`ffmpeg`'s stock GPU scale/crop filters **cannot animate a zoom.** A crop's
output size is fixed at filter-init, so every "zoomed" frame comes out identical
— the motion silently disappears. The CPU `zoompan` filter *can* animate it, but
it's single-threaded and slow on large images.

So stillmotion ships a hand-written **OpenCL kernel**
([`src/kernels/kenburns.cl`](src/kernels/kenburns.cl)) run through ffmpeg's
`program_opencl` filter. For every output pixel it samples a **shrinking window**
of the source into a **fixed-size** output; as the zoom factor grows, the window
shrinks around the centre and the image appears to push in, with the GPU's
bilinear sampler doing the resampling for free. It's a genuinely GPU-native
animated zoom.

The GPU path is opt-in (`--gpu`) and **falls back to the CPU path on any
failure** — a missing OpenCL device, a driver quirk, anything — so it can only
ever make a render faster, never break one.

## Install

Requires [`ffmpeg`](https://ffmpeg.org/) on your `PATH` (8.0+ recommended; the
`--gpu` path needs an `program_opencl`-capable build and an OpenCL device).

```bash
git clone <this repo>
cd stillmotion
# no npm install needed — zero runtime dependencies
```

## Usage

```
stillmotion <image> [options]

  -o, --out <file>       Output .mp4 (default: <image>.mp4)
  -d, --duration <sec>   Clip length                 (default 6)
  -m, --motion <preset>  zoom-in | zoom-out | loop    (default zoom-in)
  -z, --zoom <factor>    Target zoom, e.g. 1.18       (default 1.18)
      --fps <n>          Frames per second            (default 30)
      --size <WxH>       Output size                  (default 1920x1080)
      --crf <n>          x264 quality (lower = better)(default 18)
      --bw               Black & white
      --flash            Brief opening flash
      --no-grade         Disable the colour grade
      --no-vignette      Disable the vignette
      --gpu              OpenCL zoom kernel (CPU fallback)
```

### Motion presets

| Preset     | Effect                                                        |
|------------|---------------------------------------------------------------|
| `zoom-in`  | Eases in from 1.0 to the target zoom.                         |
| `zoom-out` | Starts zoomed, eases back out.                               |
| `loop`     | A slow "breathing" zoom that returns to its start — loopable. |

### Try it

```bash
npm run make-sample-image   # writes examples/sample.png via ffmpeg
npm run sample              # renders examples/sample.mp4
```

## How it works

A single ffmpeg filter graph:

```
[0:v] cover  -> blur -> darken            [bg]   (background)
[0:v] contain -> pad -> animated zoom     [fg]   (foreground)
[bg][fg] overlay -> grade -> vignette -> (flash) -> yuv420p
```

The animated zoom is the only part that differs between engines: `zoompan` on
the CPU, or the OpenCL kernel on the GPU.

## Roadmap

- [ ] Pan presets (drift L→R, top→bottom), not just centre zoom.
- [ ] A focal point (`--anchor x,y`) so the zoom targets a subject, not the centre.
- [ ] Batch mode: a folder of stills → a sequence of clips, concatenated.
- [ ] Audio-reactive zoom amplitude (beat-synced "breathing").
- [ ] A tiny web preview to scrub presets before committing to a render.

## License

MIT © Jonas Lutze
