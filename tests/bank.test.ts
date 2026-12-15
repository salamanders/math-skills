import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { ALL_ITEMS } from '../src/bank';
import { renderDiagram } from '../src/diagrams/svg';
import { CLUSTERS } from '../src/engine/graph';

/** Every `$...$` / `$$...$$` segment, ignoring escaped `\$` currency. */
function mathSegments(text: string): string[] {
  const normalized = text.replace(/\\\$/g, '');
  const out: string[] = [];
  for (const m of normalized.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g)) {
    out.push(m[1] ?? m[2]);
  }
  return out;
}

function katexErrors(where: string, text: string | undefined): string[] {
  if (!text) return [];
  const errs: string[] = [];
  const normalized = text.replace(/\\\$/g, '');
  const dollarCount = (normalized.match(/\$/g) ?? []).length;
  if (dollarCount % 2 !== 0) errs.push(`${where}: unbalanced $ delimiters`);
  for (const tex of mathSegments(text)) {
    try {
      katex.renderToString(tex, { throwOnError: true, strict: 'ignore' });
    } catch (e) {
      errs.push(`${where}: ${(e as Error).message.slice(0, 90)}`);
    }
  }
  return errs;
}

describe('Question bank rendering integrity', () => {
  it('every item stem, choice, note, and solution parses cleanly in KaTeX', () => {
    const errors: string[] = [];
    for (const it of ALL_ITEMS) {
      errors.push(...katexErrors(`${it.id}.stem`, it.stem));
      errors.push(...katexErrors(`${it.id}.solution`, it.solutionSteps));
      it.choices.forEach((c, i) => {
        errors.push(...katexErrors(`${it.id}.choice${i}`, c.text));
        errors.push(...katexErrors(`${it.id}.note${i}`, c.diagnosticNote));
      });
      if (it.diagram?.kind === 'data_table') {
        const d = it.diagram;
        [d.caption, ...d.headers, ...d.rows.flat()].forEach((cell, i) =>
          errors.push(...katexErrors(`${it.id}.table${i}`, cell)),
        );
      }
    }
    for (const c of CLUSTERS) {
      errors.push(...katexErrors(`${c.id}.title`, c.title));
      errors.push(...katexErrors(`${c.id}.summary`, c.summary));
      errors.push(...katexErrors(`${c.id}.exampleQuestion`, c.exampleQuestion));
      c.checklist.forEach((b, i) => errors.push(...katexErrors(`${c.id}.check${i}`, b)));
    }
    expect(errors).toEqual([]);
  });

  it('every diagram renders to SVG/table markup without NaN coordinates', () => {
    const bad: string[] = [];
    for (const it of ALL_ITEMS) {
      if (!it.diagram) continue;
      const html = renderDiagram(it.diagram);
      if (!html || html.includes('NaN') || html.includes('undefined') || html.includes('Infinity')) {
        bad.push(it.id);
      }
    }
    expect(bad).toEqual([]);
  });

  it('contains no raw unrendered Markdown delimiters outside KaTeX math', () => {
    const rawMd = /\*\*|\*(?=\S)|`/;
    const stripMath = (s: string) =>
      s.replace(/\\\$/g, '').replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, ' ');
    const bad: string[] = [];
    const check = (where: string, text: string) => {
      if (rawMd.test(stripMath(text))) bad.push(where);
    };
    for (const c of CLUSTERS) {
      check(`${c.id}.title`, c.title);
      check(`${c.id}.summary`, c.summary);
      check(`${c.id}.exampleQuestion`, c.exampleQuestion);
      c.checklist.forEach((b, i) => check(`${c.id}.check${i}`, b));
    }
    for (const it of ALL_ITEMS) {
      check(`${it.id}.stem`, it.stem);
      check(`${it.id}.solution`, it.solutionSteps);
      it.choices.forEach((ch, i) => {
        check(`${it.id}.choice${i}`, ch.text);
        check(`${it.id}.note${i}`, ch.diagnosticNote);
      });
    }
    expect(bad).toEqual([]);
  });
});
