#!/usr/bin/env node
/**
 * Holds app screens to the shared UI kit (src/ui/components): flags raw `<input>`/`<select>` or
 * shared-component CSS classes written outside `src/ui/components`. Excuse an intentional raw line
 * with `ui-raw: <reason>` on the same line or the line above.
 *
 *   npm run check:ui            check every .tsx under src/
 *   node tools/check-ui.mjs <files...>
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const COMPONENTS = join(SRC, 'ui', 'components');

const ELEMENTS = [
  [/<input\b/, 'TextField, NumberField, HexField, EditableField, Switch, Slider or PaletteSearch'],
  [/<select\b/, 'ListableField or ChoiceField'],
];

const CLASSES = [
  [/^badge$/, 'Badge or TypeBadge'],
  [/^type-badge-group$|^object-type-icon$/, 'TypeBadge or TypeLead'],
  [/^ui-button$|^text-button$/, 'Button'],
  [/^ui-chip$/, 'ToggleChip'],
  [/^ui-card/, 'Card'],
  [/^tree-slab|^tree-children$/, 'TreeSlab, TreeDisclosure, TreeAction or TreeChildren'],
  [/^ref-pill$/, 'RefPill'],
  [/^device-tile$/, 'DeviceTile'],
  [/^form-field-control$|^form-select-control$|^form-row$|^form-grid$/, 'TextField, SelectField, FormRow or FormGrid'],
  [/^adorned-field-wrap$|^editable-field|^listable-field|^dd(-|$)/, 'EditableField or ListableField'],
  [/^switch(-|$)/, 'Switch'],
  [/^segmented-switch$/, 'SegmentedSwitch'],
  [/^option-menu/, 'OptionMenu and MenuOption'],
  [/^palette-search/, 'PaletteSearch'],
  [/^palette-section/, 'PaletteSectionHeader'],
  [/^panel-header$/, 'PanelHeader'],
  [/^field-(label|note|error)/, 'FieldLabel or FieldError'],
  [/^number-field/, 'NumberField'],
  [/^hex-field/, 'HexField'],
  [/^ui-error-toast/, 'ErrorToastProvider and useErrorToast'],
  [/^ui-page-shell|^ui-page-inner/, 'PageShell'],
  [/^ui-action-row/, 'ActionRow'],
  [/^ui-screen-note/, 'ScreenNote'],
  [/^ui-disclosure/, 'DisclosureSection'],
  [/^ui-progress/, 'ProgressBar'],
];

const CLASS_ATTR = /className=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\}|\{'([^']*)'\}|\{"([^"]*)"\})/g;

export function checkSource(source) {
  const lines = source.split(/\r?\n/);
  const findings = [];
  lines.forEach((line, index) => {
    if (/ui-raw:/.test(line) || /ui-raw:/.test(lines[index - 1] ?? '')) return;
    for (const [pattern, use] of ELEMENTS) {
      if (pattern.test(line)) {
        findings.push({ line: index + 1, text: `${line.match(pattern)[0]}…> : use ${use}` });
      }
    }
    for (const match of line.matchAll(CLASS_ATTR)) {
      const words = (match.slice(1).find((g) => g !== undefined) ?? '')
        .replace(/\$\{[^}]*\}/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
      for (const word of words) {
        const rule = CLASSES.find(([pattern]) => pattern.test(word));
        if (rule) findings.push({ line: index + 1, text: `class "${word}": use ${rule[1]}` });
      }
    }
  });
  return findings;
}

const norm = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
export const isCheckedUiFile = (file) =>
  file.endsWith('.tsx') &&
  norm(file).startsWith(norm(SRC) + sep) &&
  !norm(file).startsWith(norm(COMPONENTS) + sep);

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

export function checkUi(files = walk(SRC)) {
  return files
    .filter(isCheckedUiFile)
    .flatMap((file) =>
      checkSource(readFileSync(file, 'utf8')).map((finding) => ({
        file: relative(ROOT, file).split(sep).join('/'),
        ...finding,
      }))
    );
}

export const formatFindings = (findings) =>
  findings.map(({ file, line, text }) => `${file}:${line}: ${text}`).join('\n');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const findings = checkUi(args.length ? args.map((a) => resolve(a)) : undefined);
  if (findings.length) {
    console.error(formatFindings(findings));
    process.exit(1);
  }
  console.log('check-ui: every screen uses the shared UI parts');
}
