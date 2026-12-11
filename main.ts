// Token Launch Radar v5 — entrypoint (Node 22, standard library only).
//
// Pipeline: read the sealed DefiLlama snapshot, score every pre-token
// protocol with the fitted model in lib/model.ts (Huber size-curve value
// times fitted 12-month launch odds), then write the ranked board, the
// dashboard's data script, the static dashboard and screenshots, and
// finally the dossier the judge reads.
//
// The snapshot path is /input/snapshot.json inside the grader, or
// --input <snapshot.json|directory> anywhere else; the output directory
// is /output, or --output <dir>, or $MAKEFUN_OUTPUT_DIR. The dashboard
// is static (no framework, no network): it reads data.js, which this
// program writes from the same board object, so page and board agree.
//
// The run is deterministic — the same snapshot always writes the same
// bytes — so the grader's two runs match.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** Directory this file lives in, so dashboard/ and screenshots/ resolve. */
const repoRoot = fileURLToPath(new URL('.', import.meta.url));

/** Scorer caps from the reference gate: text cap shapes the bytes. */
const TEXT_CAP_BYTES = 65_536;
const SHOT_CAPS = { max: 4, max_bytes: 524_288 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Read `--name value` or `--name=value` from the arguments, else `fallback`. */
function flag(name: string, fallback: string): string {
  const key = `--${name}`;
  const idx = process.argv.indexOf(key);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const joined = process.argv.find((a) => a.startsWith(`${key}=`));
  return joined === undefined ? fallback : joined.slice(key.length + 1);
}

/** Copy a directory's regular files (dot-files skipped) into `dest`. Returns the copied names. */
function copyDir(src: string, dest: string): string[] {
  if (!existsSync(src)) return [];
  mkdirSync(dest, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(src)) {
    if (name.startsWith('.')) continue;
    const srcPath = join(src, name);
    if (!statSync(srcPath).isFile()) continue;
    copyFileSync(srcPath, join(dest, name));
    names.push(name);
  }
  return names;
}

/** Fail with a message on stderr and the given exit code. */
function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

function main(): void {
  const inputArg = flag('input', '/input');
  const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
  if (!existsSync(snapshotPath)) {
    fail(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
  }
  const outDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

  const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`, 1);

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(outDir, 'data.js'), dataScript(radar));

  copyDir(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
  const shots = copyDir(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
  if (shots.length < 3) {
    fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`, 1);
  }
  for (const name of shots) {
    if (!SHOT_NAME.test(name)) {
      fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
    }
  }

  // Dossier last: the scorer rebuilds it from this output and compares bytes.
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: TEXT_CAP_BYTES, screenshots: SHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} beyond the watchlist, ${radar.live_size} live set aside)\n` +
      `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (3 files), ${join(outDir, 'screenshots')} (${shots.length} images) and ${join(outDir, 'dossier.json')}\n`,
  );
}

main();
