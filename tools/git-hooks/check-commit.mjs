#!/usr/bin/env node
/**
 * Pre-commit checks for runit-app:
 * 1. Block direct non-merge commits on `main` (branch off `dev`).
 * 2. Enforce layer boundaries (`src/engine/` and `src/backend/` must stay UI-free).
 * 3. Enforce UI & theme rules on added lines (`@ui/components`, no hardcoded colors outside `theme.css`).
 * 4. Enforce FIRST unit-test rules (no real timers or wall-clock reads in `*.test.ts`/`*.spec.ts`/`src/test/`).
 * 5. Run `npm run typecheck` and `vitest run` when TypeScript sources changed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkUi, formatFindings } from '../check-ui.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function gitOut(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function checkBranch() {
  const branch = gitOut(['symbolic-ref', '--short', 'HEAD']);
  if (branch !== 'main') return [];
  const merge = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: ROOT, stdio: 'ignore' });
  if (merge.status === 0) return [];
  return [
    "Direct commits to 'main' are blocked. Branch off 'dev' (e.g. feature/<name>, fix/<name>) " +
      "and merge into 'dev'. (Release merges into 'main' are allowed.)",
  ];
}

function stagedFiles() {
  const out = gitOut(['diff', '--cached', '--name-only', '--diff-filter=ACMR']);
  return out
    .split(/\r?\n/)
    .map((l) => l.trim().replaceAll('\\', '/'))
    .filter(Boolean);
}

function addedLines(file) {
  const out = gitOut(['diff', '--cached', '-U0', '--', file]);
  const lines = [];
  let lineNo = 0;
  for (const raw of out.split(/\r?\n/)) {
    if (raw.startsWith('@@')) {
      const m = /\+(\d+)/.exec(raw);
      if (m) lineNo = Number(m[1]);
    } else if (raw.startsWith('+') && !raw.startsWith('+++')) {
      lines.push({ lineNo, text: raw.slice(1) });
      lineNo += 1;
    }
  }
  return lines;
}

const COLOR_RE = /(#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/;
const RAW_UI_RE = /<(input|select|button)\b/;
const ENGINE_FORBIDDEN_IMPORT = /from\s+['"](react|react-dom|@ui\/|\.\.?\/.*\/(app|backend|ui)\/)/;
const BACKEND_FORBIDDEN_IMPORT = /from\s+['"](react|react-dom|@ui\/|\.\.?\/.*\/(app|ui)\/)/;
const TEST_FILE_RE = /(\.(test|spec)\.(ts|tsx)$|^src\/test\/)/;
const FIRST_FORBIDDEN_RE = /\b(setTimeout|setInterval)\s*\(|\b(Date\.now|performance\.now)\s*\(\s*\)|\bnew\s+Date\s*\(\s*\)/;

function checkContent(files) {
  const errors = [];
  for (const f of files) {
    if (!/\.(ts|tsx|css)$/.test(f)) continue;
    const lines = addedLines(f);
    if (!lines.length) continue;

    // FIRST unit tests: no real timers or wall-clock reads
    if (TEST_FILE_RE.test(f)) {
      for (const { lineNo, text } of lines) {
        if (text.includes('first-ok')) continue;
        const code = text.replace(/\/\/.*$/, '');
        const m = FIRST_FORBIDDEN_RE.exec(code);
        if (m) {
          errors.push(
            `${f}:${lineNo}: forbidden '${m[0].trim()}' in unit test (use vi.useFakeTimers() / deterministic clock; add '// first-ok' if intentional)`
          );
        }
      }
    }

    // Layer boundaries
    if (f.startsWith('src/engine/')) {
      for (const { lineNo, text } of lines) {
        if (ENGINE_FORBIDDEN_IMPORT.test(text)) {
          errors.push(`${f}:${lineNo}: src/engine/ must stay pure TS (no React, UI, app or backend imports)`);
        }
      }
    }
    if (f.startsWith('src/backend/')) {
      for (const { lineNo, text } of lines) {
        if (BACKEND_FORBIDDEN_IMPORT.test(text)) {
          errors.push(`${f}:${lineNo}: src/backend/ must stay UI-free (no React, UI or app imports)`);
        }
      }
    }

    // Theme tokens: no hardcoded colors in UI CSS outside theme.css
    if (f.endsWith('.css') && f.startsWith('src/') && f !== 'src/ui/styles/theme.css') {
      for (const { lineNo, text } of lines) {
        if (text.includes('theme-raw')) continue;
        const code = text.replace(/\/\*.*?\*\//g, '');
        if (COLOR_RE.test(code)) {
          errors.push(
            `${f}:${lineNo}: hardcoded color outside src/ui/styles/theme.css (use CSS vars or add '/* theme-raw */')`
          );
        }
      }
    }

    // Shared UI components in screens
    if (f.startsWith('src/app/') && f.endsWith('.tsx')) {
      for (const { lineNo, text } of lines) {
        if (text.includes('ui-raw:')) continue;
        const m = RAW_UI_RE.exec(text);
        if (m) {
          errors.push(
            `${f}:${lineNo}: raw <${m[1]}> in screen (use src/ui/components or add '// ui-raw: <reason>')`
          );
        }
      }
    }
  }
  return errors;
}

function main() {
  const errors = checkBranch();
  const files = stagedFiles();
  if (!files.length) {
    if (errors.length) {
      for (const e of errors) console.error(`[pre-commit] ERROR: ${e}`);
      process.exit(1);
    }
    process.exit(0);
  }

  errors.push(...checkContent(files));
  const uiFindings = checkUi(files.map((f) => resolve(ROOT, f)));
  if (uiFindings.length) {
    errors.push(...formatFindings(uiFindings).split('\n'));
  }
  if (errors.length) {
    for (const e of errors) console.error(`[pre-commit] ERROR: ${e}`);
    process.exit(1);
  }

  const branch = gitOut(['symbolic-ref', '--short', 'HEAD']);
  const taskChecker = resolve(ROOT, '..', 'tools', 'check-tasks.mjs');
  if (branch && existsSync(taskChecker)) {
    const res = spawnSync('node', [taskChecker, '--branch', branch], { cwd: ROOT, stdio: 'inherit' });
    if (res.status !== 0) process.exit(res.status ?? 1);
  }

  if (files.some((f) => /\.(ts|tsx)$/.test(f))) {
    console.log('[pre-commit] Running npm run typecheck...');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const typecheck = spawnSync(npm, ['run', 'typecheck'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (typecheck.status !== 0) {
      console.error('[pre-commit] ERROR: Typecheck failed.');
      process.exit(typecheck.status ?? 1);
    }

    console.log('[pre-commit] Running vitest run...');
    const tests = spawnSync(npm, ['exec', '--', 'vitest', 'run'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (tests.status !== 0) {
      console.error('[pre-commit] ERROR: Unit tests failed.');
      process.exit(tests.status ?? 1);
    }
  }
}

main();
