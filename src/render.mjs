// Core renderer: build an ffmpeg filter graph that turns one still into a
// cinematic Ken Burns clip, and run it.
//
// The look (matching what reads as "produced" rather than "a zooming photo"):
//   • a blurred, slightly darkened, zoomed COVER of the image as a background,
//     so portrait / off-ratio stills never sit on hard black bars;
//   • the image itself, letterboxed to fit (CONTAIN), with the animated zoom;
//   • a gentle colour grade + vignette, an optional opening flash, optional b/w.
//
// Two zoom engines:
//   • CPU (default): ffmpeg's `zoompan`. Always available.
//   • GPU (--gpu): a hand-written OpenCL kernel via `program_opencl`. Faster on
//     large images; falls back to CPU automatically on ANY failure.

import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zoomExpr, kernelZoomExpr } from "./presets.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const KERNEL_PATH = join(HERE, "kernels", "kenburns.cl");

function run(cmd, args) {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, { stdio: ["ignore", "inherit", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d) => {
      const s = d.toString();
      stderr += s;
      process.stderr.write(s); // live ffmpeg progress
    });
    proc.on("close", (code) => resolve({ code: code ?? -1, stderr }));
    proc.on("error", (err) => resolve({ code: -1, stderr: String(err) }));
  });
}

/** Post chain shared by both engines: grade, optional flash / b&w, vignette. */
function postFilter({ grade, vignette, bw, flash }) {
  const parts = [];
  if (grade) parts.push("eq=saturation=0.92:gamma=1.02", "colorbalance=bs=0.04:gs=-0.02:rs=-0.01");
  if (flash) parts.push("eq=brightness='0.5*max(0\\,1-t/0.18)':eval=frame:enable='lt(t\\,0.18)'");
  if (bw) parts.push("hue=s=0");
  if (vignette) parts.push("vignette=PI/5");
  parts.push("format=yuv420p");
  return parts.join(",");
}

function backgroundFilter(w, h) {
  return [
    `scale=${w}:${h}:force_original_aspect_ratio=increase`,
    `crop=${w}:${h}`,
    "gblur=sigma=24",
    "eq=brightness=-0.06:saturation=1.05",
  ].join(",");
}

/**
 * @param {object} o
 * @param {string} o.input           source image path
 * @param {string} o.output          output .mp4 path
 * @param {number} o.duration        seconds
 * @param {number} o.fps
 * @param {number} o.width
 * @param {number} o.height
 * @param {string} o.motion          zoom-in | zoom-out | loop
 * @param {number} o.zoom            target zoom factor (e.g. 1.18)
 * @param {boolean} o.gpu
 * @param {boolean} o.grade
 * @param {boolean} o.vignette
 * @param {boolean} o.bw
 * @param {boolean} o.flash
 * @param {number} o.crf
 */
export async function render(o) {
  const totalFrames = Math.max(2, Math.round(o.duration * o.fps));
  const common = { zoom: o.zoom, totalFrames, fps: o.fps };

  if (o.gpu) {
    const ok = await renderGpu(o, totalFrames, common);
    if (ok) return { engine: "gpu" };
    console.error("\n[stillmotion] GPU path failed — falling back to CPU.\n");
  }
  await renderCpu(o, totalFrames, common);
  return { engine: "cpu" };
}

async function renderCpu(o, totalFrames, common) {
  const { z, x, y } = zoomExpr(o.motion, common);
  // Upscale 4× before zoompan so its integer-step sampling stays crisp.
  const fg = [
    `scale=${o.width}:${o.height}:force_original_aspect_ratio=decrease`,
    `pad=${o.width}:${o.height}:(ow-iw)/2:(oh-ih)/2`,
    "setsar=1",
    `scale=${o.width * 4}:${o.height * 4}`,
    `zoompan=z='${z}':x='${x}':y='${y}':d=${totalFrames}:s=${o.width}x${o.height}:fps=${o.fps}`,
  ].join(",");

  const filter =
    `[0:v]${backgroundFilter(o.width, o.height)}[bg];` +
    `[0:v]${fg}[fg];` +
    `[bg][fg]overlay=(W-w)/2:(H-h)/2:format=auto,` +
    postFilter(o) +
    `[outv]`;

  const args = [
    "-y", "-loglevel", "error", "-stats",
    "-loop", "1", "-framerate", String(o.fps), "-t", o.duration.toFixed(3), "-i", o.input,
    "-filter_complex", filter,
    "-map", "[outv]",
    "-frames:v", String(totalFrames),
    "-r", String(o.fps),
    "-c:v", "libx264", "-preset", "medium", "-crf", String(o.crf),
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    o.output,
  ];
  const { code, stderr } = await run("ffmpeg", args);
  if (code !== 0) throw new Error(`ffmpeg (CPU) failed (code ${code}): ${stderr.slice(-400)}`);
}

async function renderGpu(o, totalFrames, common) {
  const dir = mkdtempSync(join(tmpdir(), "stillmotion-"));
  try {
    const expr = kernelZoomExpr(o.motion, common);
    const kernel = readFileSync(KERNEL_PATH, "utf-8").replace("__ZOOM_EXPR__", expr);
    const clPath = join(dir, "kenburns.cl");
    writeFileSync(clPath, kernel);

    const fg =
      `scale=${o.width}:${o.height}:force_original_aspect_ratio=decrease,` +
      `pad=${o.width}:${o.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=rgba,hwupload,` +
      `program_opencl=source=${clPath.replace(/\\/g, "/")}:kernel=kenburns:size=${o.width}x${o.height},` +
      `hwdownload,format=rgba,format=yuv420p`;

    const filter =
      `[0:v]${backgroundFilter(o.width, o.height)}[bg];` +
      `[0:v]${fg}[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2:format=auto,` +
      postFilter(o) +
      `[outv]`;

    const args = [
      "-y", "-loglevel", "error", "-stats",
      "-init_hw_device", "opencl", "-filter_hw_device", "opencl0",
      "-loop", "1", "-framerate", String(o.fps), "-t", o.duration.toFixed(3), "-i", o.input,
      "-filter_complex", filter,
      "-map", "[outv]",
      "-frames:v", String(totalFrames),
      "-r", String(o.fps),
      "-c:v", "libx264", "-preset", "medium", "-crf", String(o.crf),
      "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      o.output,
    ];
    const { code } = await run("ffmpeg", args);
    return code === 0;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
