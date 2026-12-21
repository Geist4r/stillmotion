#!/usr/bin/env node
// stillmotion — turn a still image into a Ken Burns clip.
//
// Usage:
//   stillmotion <image> [options]
//
// Options:
//   -o, --out <file>       Output .mp4 (default: <image> with .mp4 extension)
//   -d, --duration <sec>   Clip length in seconds           (default 6)
//   -m, --motion <preset>  zoom-in | zoom-out | loop        (default zoom-in)
//   -z, --zoom <factor>    Target zoom, e.g. 1.18           (default 1.18)
//       --fps <n>          Frames per second                (default 30)
//       --size <WxH>       Output size                      (default 1920x1080)
//       --crf <n>          x264 quality, lower = better     (default 18)
//       --bw               Black & white
//       --flash            Brief opening flash
//       --no-grade         Disable the colour grade
//       --no-vignette      Disable the vignette
//       --gpu              Use the OpenCL zoom kernel (falls back to CPU)
//   -h, --help

import { basename, extname } from "node:path";
import { existsSync } from "node:fs";
import { render } from "./render.mjs";
import { PRESETS } from "./presets.mjs";

function parseArgs(argv) {
  const o = {
    input: null, output: null, duration: 6, fps: 30, width: 1920, height: 1080,
    motion: "zoom-in", zoom: 1.18, gpu: false, grade: true, vignette: true,
    bw: false, flash: false, crf: 18,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case "-h": case "--help": o.help = true; break;
      case "-o": case "--out": o.output = next(); break;
      case "-d": case "--duration": o.duration = Number(next()); break;
      case "-m": case "--motion": o.motion = next(); break;
      case "-z": case "--zoom": o.zoom = Number(next()); break;
      case "--fps": o.fps = Number(next()); break;
      case "--crf": o.crf = Number(next()); break;
      case "--size": {
        const [w, h] = String(next()).toLowerCase().split("x").map(Number);
        if (w) o.width = w; if (h) o.height = h; break;
      }
      case "--bw": o.bw = true; break;
      case "--flash": o.flash = true; break;
      case "--gpu": o.gpu = true; break;
      case "--no-grade": o.grade = false; break;
      case "--no-vignette": o.vignette = false; break;
      default:
        if (a.startsWith("-")) throw new Error(`Unknown option: ${a}`);
        if (!o.input) o.input = a;
        else throw new Error(`Unexpected argument: ${a}`);
    }
  }
  return o;
}

const HELP = `stillmotion — still image -> cinematic Ken Burns clip

Usage:
  stillmotion <image> [options]

Options:
  -o, --out <file>       Output .mp4 (default: <image>.mp4)
  -d, --duration <sec>   Clip length                (default 6)
  -m, --motion <preset>  ${PRESETS.join(" | ")}   (default zoom-in)
  -z, --zoom <factor>    Target zoom, e.g. 1.18     (default 1.18)
      --fps <n>          Frames per second          (default 30)
      --size <WxH>       Output size                (default 1920x1080)
      --crf <n>          x264 quality (lower=better)(default 18)
      --bw               Black & white
      --flash            Brief opening flash
      --no-grade         Disable colour grade
      --no-vignette      Disable vignette
      --gpu              OpenCL zoom kernel (CPU fallback)
  -h, --help

Examples:
  stillmotion photo.jpg
  stillmotion photo.jpg -m zoom-out -d 8 -z 1.25 --flash
  stillmotion portrait.png --size 1080x1920 -m loop --gpu
`;

async function main() {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message || e));
    process.exit(2);
  }

  if (o.help || !o.input) {
    console.log(HELP);
    process.exit(o.input ? 0 : 1);
  }
  if (!existsSync(o.input)) {
    console.error(`Input not found: ${o.input}`);
    process.exit(1);
  }
  if (!PRESETS.includes(o.motion)) {
    console.error(`Unknown motion "${o.motion}". Choose one of: ${PRESETS.join(", ")}`);
    process.exit(2);
  }
  if (!o.output) {
    const b = basename(o.input, extname(o.input));
    o.output = `${b}.mp4`;
  }

  const t0 = Date.now();
  const { engine } = await render(o);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n[stillmotion] ${o.output}  (${engine}, ${o.motion}, ${o.duration}s @ ${o.fps}fps, ${secs}s)`);
}

main().catch((e) => {
  console.error(String(e.message || e));
  process.exit(1);
});
