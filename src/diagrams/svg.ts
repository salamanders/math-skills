import type { DiagramSpec } from '../bank/types';
import { escapeHtml, renderMathText } from '../utils/mathRender';

function stripTexForSvg(label: string): string {
  return label
    .replace(/\$/g, '')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\theta/g, 'θ')
    .replace(/\\pi/g, 'π')
    .replace(/\^\\circ/g, '°')
    .replace(/\\circ/g, '°')
    .replace(/\\sqrt\{([^}]*)\}/g, '√$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .trim();
}

function renderCoordPlot(spec: Extract<DiagramSpec, { kind: 'coord_plot' }>): string {
  const W = 280;
  const H = 220;
  const pad = 26;
  const [xMin, xMax] = spec.xRange;
  const [yMin, yMax] = spec.yRange;

  const toX = (x: number) => pad + ((x - xMin) / (xMax - xMin)) * (W - 2 * pad);
  const toY = (y: number) => H - pad - ((y - yMin) / (yMax - yMin)) * (H - 2 * pad);

  const gridLines: string[] = [];
  const xStep = xMax - xMin <= 12 ? 1 : 2;
  const yStep = yMax - yMin <= 12 ? 1 : 2;

  for (let x = Math.ceil(xMin); x <= Math.floor(xMax); x += xStep) {
    const px = toX(x).toFixed(1);
    gridLines.push(
      `<line x1="${px}" y1="${pad}" x2="${px}" y2="${H - pad}" class="svg-grid-line" />`,
    );
    if (x !== 0 && x % (xStep * 2) === 0) {
      const axisY = Math.min(H - pad + 12, Math.max(pad + 12, toY(0) + 13));
      gridLines.push(
        `<text x="${px}" y="${axisY.toFixed(1)}" text-anchor="middle" class="svg-tick-label">${x}</text>`,
      );
    }
  }

  for (let y = Math.ceil(yMin); y <= Math.floor(yMax); y += yStep) {
    const py = toY(y).toFixed(1);
    gridLines.push(
      `<line x1="${pad}" y1="${py}" x2="${W - pad}" y2="${py}" class="svg-grid-line" />`,
    );
    if (y !== 0 && y % (yStep * 2) === 0) {
      const axisX = Math.max(pad - 6, Math.min(W - pad - 6, toX(0) - 6));
      gridLines.push(
        `<text x="${axisX.toFixed(1)}" y="${(Number(py) + 3.5).toFixed(1)}" text-anchor="end" class="svg-tick-label">${y}</text>`,
      );
    }
  }

  const axes: string[] = [];
  if (xMin <= 0 && xMax >= 0) {
    const x0 = toX(0).toFixed(1);
    axes.push(`<line x1="${x0}" y1="${pad - 4}" x2="${x0}" y2="${H - pad + 4}" class="svg-axis" />`);
  }
  if (yMin <= 0 && yMax >= 0) {
    const y0 = toY(0).toFixed(1);
    axes.push(`<line x1="${pad - 4}" y1="${y0}" x2="${W - pad + 4}" y2="${y0}" class="svg-axis" />`);
  }

  const clipId = `plot-clip-${Math.random().toString(36).slice(2, 8)}`;
  const curveEls: string[] = [];

  for (const curve of spec.curves) {
    const cls = curve.accent ? 'svg-curve svg-curve-accent' : 'svg-curve';
    const dash = curve.dashed ? ' stroke-dasharray="5 4"' : '';

    if (curve.type === 'line') {
      const y1 = curve.m * xMin + curve.b;
      const y2 = curve.m * xMax + curve.b;
      curveEls.push(
        `<line x1="${toX(xMin).toFixed(1)}" y1="${toY(y1).toFixed(1)}" x2="${toX(xMax).toFixed(1)}" y2="${toY(y2).toFixed(1)}" class="${cls}"${dash} />`,
      );
    } else if (curve.type === 'parabola' || curve.type === 'abs') {
      const samples = 70;
      const pts: string[] = [];
      for (let i = 0; i <= samples; i++) {
        const xv = xMin + (i / samples) * (xMax - xMin);
        const yv =
          curve.type === 'parabola'
            ? curve.a * Math.pow(xv - curve.h, 2) + curve.k
            : curve.a * Math.abs(xv - curve.h) + curve.k;
        pts.push(`${toX(xv).toFixed(1)},${toY(yv).toFixed(1)}`);
      }
      curveEls.push(`<polyline points="${pts.join(' ')}" fill="none" class="${cls}"${dash} />`);
    } else if (curve.type === 'polyline') {
      const pts = curve.points.map(([x, y]) => `${toX(x).toFixed(1)},${toY(y).toFixed(1)}`).join(' ');
      if (curve.closed) {
        curveEls.push(`<polygon points="${pts}" class="${cls} svg-poly-fill" />`);
      } else {
        curveEls.push(`<polyline points="${pts}" fill="none" class="${cls}" />`);
      }
    } else if (curve.type === 'circle') {
      const cx = toX(curve.h).toFixed(1);
      const cy = toY(curve.k).toFixed(1);
      const rx = ((curve.r / (xMax - xMin)) * (W - 2 * pad)).toFixed(1);
      const ry = ((curve.r / (yMax - yMin)) * (H - 2 * pad)).toFixed(1);
      curveEls.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" class="${cls}" />`);
    }
  }

  const pointEls: string[] = [];
  for (const pt of spec.points ?? []) {
    const px = toX(pt.x);
    const py = toY(pt.y);
    const dotClass = pt.open ? 'svg-point-open' : 'svg-point';
    pointEls.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" class="${dotClass}" />`);
    if (pt.label) {
      const lx = px + (px > W * 0.68 ? -8 : 8);
      const anchor = px > W * 0.68 ? 'end' : 'start';
      const ly = py - 8 < pad + 8 ? py + 15 : py - 7;
      pointEls.push(
        `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" class="svg-math-label">${escapeHtml(stripTexForSvg(pt.label))}</text>`,
      );
    }
  }

  return `<figure class="diagram-figure">
    <svg role="img" viewBox="0 0 ${W} ${H}" class="diagram-svg">
      <title>${escapeHtml(spec.alt)}</title>
      <defs>
        <clipPath id="${clipId}">
          <rect x="${pad}" y="${pad}" width="${W - 2 * pad}" height="${H - 2 * pad}" />
        </clipPath>
      </defs>
      ${gridLines.join('')}
      ${axes.join('')}
      <g clip-path="url(#${clipId})">${curveEls.join('')}</g>
      ${pointEls.join('')}
    </svg>
  </figure>`;
}

function renderRightTriangle(spec: Extract<DiagramSpec, { kind: 'right_triangle' }>): string {
  const xA = 44;
  const yA = 148;
  const xB = 208;
  const yB = 148;
  const xC = 208;
  const yC = 38;
  const [v0, v1, v2] = spec.vertices ?? ['', '', ''];
  const [sHoriz, sVert, sHyp] = spec.sides.map(stripTexForSvg);

  let angleArc = '';
  if (spec.angleAt?.corner === 'bl') {
    angleArc = `<path d="M ${xA + 28} ${yA} A 28 28 0 0 0 ${xA + 23} ${yA - 15}" fill="none" class="svg-accent-stroke" />
      <text x="${xA + 36}" y="${yA - 7}" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(spec.angleAt.label))}</text>`;
  } else if (spec.angleAt?.corner === 'tr') {
    angleArc = `<path d="M ${xC - 21} ${yC + 14} A 26 26 0 0 0 ${xC} ${yC + 26}" fill="none" class="svg-accent-stroke" />
      <text x="${xC - 28}" y="${yC + 34}" text-anchor="end" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(spec.angleAt.label))}</text>`;
  }

  return `<figure class="diagram-figure">
    <svg role="img" viewBox="0 0 270 182" class="diagram-svg">
      <title>${escapeHtml(spec.alt)}</title>
      <polygon points="${xA},${yA} ${xB},${yB} ${xC},${yC}" class="svg-shape" />
      <polyline points="${xB - 14},${yB} ${xB - 14},${yB - 14} ${xB},${yB - 14}" fill="none" class="svg-axis" />
      ${angleArc}
      ${v0 ? `<text x="${xA - 12}" y="${yA + 5}" text-anchor="end" class="svg-vertex-label">${escapeHtml(v0)}</text>` : ''}
      ${v1 ? `<text x="${xB + 10}" y="${yB + 5}" class="svg-vertex-label">${escapeHtml(v1)}</text>` : ''}
      ${v2 ? `<text x="${xC + 10}" y="${yC - 2}" class="svg-vertex-label">${escapeHtml(v2)}</text>` : ''}
      ${sHoriz ? `<text x="${(xA + xB) / 2}" y="${yA + 20}" text-anchor="middle" class="svg-math-label">${escapeHtml(sHoriz)}</text>` : ''}
      ${sVert ? `<text x="${xB + 12}" y="${(yB + yC) / 2 + 4}" class="svg-math-label">${escapeHtml(sVert)}</text>` : ''}
      ${sHyp ? `<text x="${(xA + xC) / 2 - 12}" y="${(yA + yC) / 2 - 6}" text-anchor="end" class="svg-math-label">${escapeHtml(sHyp)}</text>` : ''}
    </svg>
  </figure>`;
}

function renderParallelTransversal(
  spec: Extract<DiagramSpec, { kind: 'parallel_transversal' }>,
): string {
  const y1 = 56;
  const y2 = 132;
  const rad = (spec.angleDeg * Math.PI) / 180;
  const cot = 1 / Math.tan(rad);
  const cx1 = 152;
  const cx2 = cx1 - (y2 - y1) * cot;
  const topX = cx1 + 36 * cot;
  const botX = cx2 - 36 * cot;
  const [l1, l2] = spec.lineLabels ?? ['ℓ₁', 'ℓ₂'];

  const placeAngles = (
    ix: number,
    iy: number,
    angles?: Partial<Record<'tl' | 'tr' | 'bl' | 'br', string>>,
  ) => {
    if (!angles) return '';
    const els: string[] = [];
    if (angles.tr) {
      els.push(
        `<text x="${(ix + 18).toFixed(1)}" y="${iy - 9}" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(angles.tr))}</text>`,
      );
    }
    if (angles.tl) {
      els.push(
        `<text x="${(ix - 14).toFixed(1)}" y="${iy - 9}" text-anchor="end" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(angles.tl))}</text>`,
      );
    }
    if (angles.br) {
      els.push(
        `<text x="${(ix + 14).toFixed(1)}" y="${iy + 19}" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(angles.br))}</text>`,
      );
    }
    if (angles.bl) {
      els.push(
        `<text x="${(ix - 18).toFixed(1)}" y="${iy + 19}" text-anchor="end" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(angles.bl))}</text>`,
      );
    }
    return els.join('');
  };

  return `<figure class="diagram-figure">
    <svg role="img" viewBox="0 0 280 186" class="diagram-svg">
      <title>${escapeHtml(spec.alt)}</title>
      <line x1="28" y1="${y1}" x2="252" y2="${y1}" class="svg-curve" />
      <line x1="28" y1="${y2}" x2="252" y2="${y2}" class="svg-curve" />
      <polyline points="222,${y1 - 5} 229,${y1} 222,${y1 + 5}" fill="none" class="svg-axis" />
      <polyline points="222,${y2 - 5} 229,${y2} 222,${y2 + 5}" fill="none" class="svg-axis" />
      <line x1="${topX.toFixed(1)}" y1="20" x2="${botX.toFixed(1)}" y2="168" class="svg-curve svg-curve-accent" />
      <text x="20" y="${y1 + 4}" text-anchor="end" class="svg-tick-label">${escapeHtml(stripTexForSvg(l1))}</text>
      <text x="20" y="${y2 + 4}" text-anchor="end" class="svg-tick-label">${escapeHtml(stripTexForSvg(l2))}</text>
      ${placeAngles(cx1, y1, spec.topAngles)}
      ${placeAngles(cx2, y2, spec.bottomAngles)}
    </svg>
  </figure>`;
}

function renderGeneralTriangle(spec: Extract<DiagramSpec, { kind: 'triangle_general' }>): string {
  const [p0, p1, p2] = spec.pts;
  const cx = (p0[0] + p1[0] + p2[0]) / 3;
  const cy = (p0[1] + p1[1] + p2[1]) / 3;

  const vEls: string[] = [];
  spec.pts.forEach(([x, y], i) => {
    const vLbl = spec.vertexLabels?.[i];
    if (vLbl) {
      const dx = x - cx;
      const dy = y - cy;
      const len = Math.hypot(dx, dy) || 1;
      vEls.push(
        `<text x="${(x + (dx / len) * 14).toFixed(1)}" y="${(y + (dy / len) * 14 + 4).toFixed(1)}" text-anchor="middle" class="svg-vertex-label">${escapeHtml(stripTexForSvg(vLbl))}</text>`,
      );
    }
    const aLbl = spec.angleLabels?.[i];
    if (aLbl) {
      const ix = x + (cx - x) * 0.34;
      const iy = y + (cy - y) * 0.34;
      vEls.push(
        `<text x="${ix.toFixed(1)}" y="${(iy + 4).toFixed(1)}" text-anchor="middle" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(aLbl))}</text>`,
      );
    }
  });

  const pairs: Array<[[number, number], [number, number]]> = [
    [p0, p1],
    [p1, p2],
    [p2, p0],
  ];
  pairs.forEach(([a, b], i) => {
    const sLbl = spec.sideLabels?.[i];
    if (!sLbl) return;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const dx = mx - cx;
    const dy = my - cy;
    const len = Math.hypot(dx, dy) || 1;
    vEls.push(
      `<text x="${(mx + (dx / len) * 16).toFixed(1)}" y="${(my + (dy / len) * 16 + 4).toFixed(1)}" text-anchor="middle" class="svg-math-label">${escapeHtml(stripTexForSvg(sLbl))}</text>`,
    );
  });

  let extra = '';
  if (spec.extraSegment) {
    const { from, to, label } = spec.extraSegment;
    extra = `<line x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}" class="svg-curve svg-curve-accent" stroke-dasharray="4 3" />`;
    if (label) {
      extra += `<text x="${((from[0] + to[0]) / 2 + 8).toFixed(1)}" y="${((from[1] + to[1]) / 2 - 5).toFixed(1)}" class="svg-math-label">${escapeHtml(stripTexForSvg(label))}</text>`;
    }
  }

  return `<figure class="diagram-figure">
    <svg role="img" viewBox="0 0 270 182" class="diagram-svg">
      <title>${escapeHtml(spec.alt)}</title>
      <polygon points="${p0[0]},${p0[1]} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}" class="svg-shape" />
      ${extra}
      ${vEls.join('')}
    </svg>
  </figure>`;
}

function renderCircleSector(spec: Extract<DiagramSpec, { kind: 'circle_sector' }>): string {
  const cx = 135;
  const cy = 94;
  const r = 64;
  const rad = (spec.centralAngleDeg * Math.PI) / 180;
  const xEnd = cx + r * Math.cos(-rad);
  const yEnd = cy + r * Math.sin(-rad);
  const largeArc = spec.centralAngleDeg > 180 ? 1 : 0;
  const sectorPath = `M ${cx} ${cy} L ${cx + r} ${cy} A ${r} ${r} 0 ${largeArc} 0 ${xEnd.toFixed(1)} ${yEnd.toFixed(1)} Z`;

  return `<figure class="diagram-figure">
    <svg role="img" viewBox="0 0 270 188" class="diagram-svg">
      <title>${escapeHtml(spec.alt)}</title>
      <circle cx="${cx}" cy="${cy}" r="${r}" class="svg-shape" />
      ${spec.shadeSector !== false ? `<path d="${sectorPath}" class="svg-sector-shade" />` : ''}
      <line x1="${cx}" y1="${cy}" x2="${cx + r}" y2="${cy}" class="svg-curve" />
      <line x1="${cx}" y1="${cy}" x2="${xEnd.toFixed(1)}" y2="${yEnd.toFixed(1)}" class="svg-curve svg-curve-accent" />
      <circle cx="${cx}" cy="${cy}" r="3" class="svg-point" />
      <text x="${cx + r / 2}" y="${cy + 16}" text-anchor="middle" class="svg-math-label">${escapeHtml(stripTexForSvg(spec.radiusLabel))}</text>
      <text x="${cx + 24}" y="${cy - 10}" class="svg-math-label svg-accent-text">${escapeHtml(stripTexForSvg(spec.angleLabel))}</text>
    </svg>
  </figure>`;
}

function renderSolid3d(spec: Extract<DiagramSpec, { kind: 'solid_3d' }>): string {
  if (spec.shape === 'cylinder') {
    const rLbl = stripTexForSvg(spec.labels.r ?? '');
    const hLbl = stripTexForSvg(spec.labels.h ?? '');
    return `<figure class="diagram-figure">
      <svg role="img" viewBox="0 0 260 184" class="diagram-svg">
        <title>${escapeHtml(spec.alt)}</title>
        <ellipse cx="126" cy="142" rx="54" ry="16" class="svg-shape" stroke-dasharray="4 3" />
        <line x1="72" y1="46" x2="72" y2="142" class="svg-curve" />
        <line x1="180" y1="46" x2="180" y2="142" class="svg-curve" />
        <ellipse cx="126" cy="46" rx="54" ry="16" class="svg-shape" />
        <line x1="126" y1="46" x2="180" y2="46" class="svg-curve svg-curve-accent" />
        <circle cx="126" cy="46" r="2.8" class="svg-point" />
        ${rLbl ? `<text x="153" y="40" text-anchor="middle" class="svg-math-label svg-accent-text">${escapeHtml(rLbl)}</text>` : ''}
        ${hLbl ? `<text x="192" y="98" class="svg-math-label">${escapeHtml(hLbl)}</text>` : ''}
      </svg>
    </figure>`;
  }

  const lLbl = stripTexForSvg(spec.labels.l ?? '');
  const wLbl = stripTexForSvg(spec.labels.w ?? '');
  const hLbl = stripTexForSvg(spec.labels.h ?? '');
  return `<figure class="diagram-figure">
    <svg role="img" viewBox="0 0 270 184" class="diagram-svg">
      <title>${escapeHtml(spec.alt)}</title>
      <rect x="52" y="64" width="118" height="84" class="svg-shape" />
      <polygon points="52,64 88,36 206,36 170,64" class="svg-shape" />
      <polygon points="170,64 206,36 206,120 170,148" class="svg-shape" />
      ${lLbl ? `<text x="111" y="166" text-anchor="middle" class="svg-math-label">${escapeHtml(lLbl)}</text>` : ''}
      ${wLbl ? `<text x="196" y="144" class="svg-math-label">${escapeHtml(wLbl)}</text>` : ''}
      ${hLbl ? `<text x="216" y="82" class="svg-math-label">${escapeHtml(hLbl)}</text>` : ''}
    </svg>
  </figure>`;
}

function renderDataTable(spec: Extract<DiagramSpec, { kind: 'data_table' }>): string {
  const ths = spec.headers
    .map((h) => `<th scope="col">${renderMathText(h)}</th>`)
    .join('');
  const trs = spec.rows
    .map((row) => {
      const cells = row
        .map((cell, idx) =>
          idx === 0
            ? `<th scope="row">${renderMathText(cell)}</th>`
            : `<td>${renderMathText(cell)}</td>`,
        )
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `<div class="diagram-table-wrap">
    <table class="diagram-table">
      <caption>${renderMathText(spec.caption)}</caption>
      <thead><tr>${ths}</tr></thead>
      <tbody>${trs}</tbody>
    </table>
  </div>`;
}

export function renderDiagram(spec?: DiagramSpec): string {
  if (!spec) return '';
  switch (spec.kind) {
    case 'coord_plot':
      return renderCoordPlot(spec);
    case 'right_triangle':
      return renderRightTriangle(spec);
    case 'parallel_transversal':
      return renderParallelTransversal(spec);
    case 'triangle_general':
      return renderGeneralTriangle(spec);
    case 'circle_sector':
      return renderCircleSector(spec);
    case 'solid_3d':
      return renderSolid3d(spec);
    case 'data_table':
      return renderDataTable(spec);
  }
}
