// Generate a sample still (no binary assets committed) so `npm run sample`
// works on a fresh clone. Produces a 2000x1333 gradient with a soft vignette
// and a grid, which makes the Ken Burns motion easy to see.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const out = join(HERE, "..", "examples", "sample.png");

const filter =
  "gradients=s=2000x1333:c0=0x1b2a4a:c1=0x0b1020:x0=0:y0=0:x1=2000:y1=1333," +
  "drawgrid=w=100:h=100:t=1:c=white@0.06," +
  "vignette=PI/4";

const args = [
  "-y", "-loglevel", "error",
  "-f", "lavfi", "-i", filter,
  "-frames:v", "1", out,
];

const p = spawn("ffmpeg", args, { stdio: ["ignore", "inherit", "inherit"] });
p.on("close", (code) => {
  if (code === 0) console.log(`Wrote ${out}`);
  else { console.error(`ffmpeg failed (code ${code})`); process.exit(code ?? 1); }
});
