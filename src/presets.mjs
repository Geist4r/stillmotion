// Motion presets for the Ken Burns effect.
//
// Each preset returns the `z` (zoom) expression that ffmpeg's `zoompan` filter
// evaluates once per OUTPUT frame. `on` is the output frame index (0-based),
// `T` the total frame count. We express zoom directly as a function of `on`
// instead of the usual recursive `min(zoom+inc, max)` form, because the direct
// form lets us ease the motion (accelerate in, settle out) instead of running
// it linearly into the last frame — the single biggest tell of a cheap
// "slideshow" zoom.
//
// smoothstep(p) = p*p*(3 - 2p): 0 at p=0, 1 at p=1, zero slope at both ends.

/**
 * @param {"zoom-in"|"zoom-out"|"loop"} name
 * @param {{ zoom:number, totalFrames:number, fps:number }} opts
 * @returns {{ z:string, x:string, y:string }}
 */
export function zoomExpr(name, { zoom, totalFrames, fps }) {
  const T = Math.max(2, totalFrames);
  const Z = zoom;

  // Keep the zoom anchored to the image centre regardless of zoom factor.
  const x = "iw/2-(iw/zoom/2)";
  const y = "ih/2-(ih/zoom/2)";

  // p in [0,1] across the clip, then eased.
  const p = `(on/${T - 1})`;
  const ease = `(${p}*${p}*(3-2*${p}))`;

  switch (name) {
    case "zoom-out":
      // Start zoomed in, ease back out to 1.0.
      return { z: `(${Z.toFixed(6)}-(${(Z - 1).toFixed(6)}*${ease}))`, x, y };

    case "loop": {
      // A slow "breathing" zoom that returns to its start — safe to loop.
      // Amplitude is half the zoom delta; one full cosine cycle over ~14s.
      const amp = ((Z - 1) / 2).toFixed(6);
      const period = Math.max(2, Math.round(14 * fps));
      const freq = ((2 * Math.PI) / period).toFixed(10);
      return {
        z: `(1+${amp}-${amp}*cos(${freq}*on))`,
        x,
        y,
      };
    }

    case "zoom-in":
    default:
      // Ease from 1.0 up to Z.
      return { z: `(1+(${(Z - 1).toFixed(6)}*${ease}))`, x, y };
  }
}

/**
 * The same motion as `zoomExpr`, but as a C/OpenCL float expression in terms of
 * `t` (the frame index, a float), for substitution into kernels/kenburns.cl.
 * @param {"zoom-in"|"zoom-out"|"loop"} name
 * @param {{ zoom:number, totalFrames:number, fps:number }} opts
 * @returns {string}
 */
export function kernelZoomExpr(name, { zoom, totalFrames, fps }) {
  const T = Math.max(2, totalFrames);
  const Z = zoom;
  const last = (T - 1).toFixed(1);
  const p = `(t/${last}f)`;
  const ease = `(${p}*${p}*(3.0f-2.0f*${p}))`;

  switch (name) {
    case "zoom-out":
      return `(${Z.toFixed(6)}f-${(Z - 1).toFixed(6)}f*${ease})`;
    case "loop": {
      const amp = ((Z - 1) / 2).toFixed(6);
      const period = Math.max(2, Math.round(14 * fps));
      const freq = ((2 * Math.PI) / period).toFixed(10);
      return `(1.0f+${amp}f-${amp}f*cos(${freq}f*t))`;
    }
    case "zoom-in":
    default:
      return `(1.0f+${(Z - 1).toFixed(6)}f*${ease})`;
  }
}

export const PRESETS = ["zoom-in", "zoom-out", "loop"];
