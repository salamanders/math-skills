import type { RankedCluster } from '../engine/bayesian';
import { renderMathText } from '../utils/mathRender';

export interface ReportViewProps {
  ranked: ReadonlyArray<RankedCluster>;
  isSharedView: boolean;
  onStartOwn?: () => void;
  onCopyShareLink: () => Promise<boolean>;
}

export function renderReportView(container: HTMLElement, props: ReportViewProps): void {
  const { ranked, isSharedView, onStartOwn, onCopyShareLink } = props;
  const top = ranked.filter((r) => r.status === 'priority_top4');

  const kickerHtml = isSharedView ? '<p class="report-kicker">Shared results</p>' : '';
  const heading = top.length > 0 ? 'What to review first' : 'No clear gaps found';

  let leadHtml = '';
  if (top.length > 1) {
    leadHtml = '<p class="report-lead">Start at #1 and work down.</p>';
  } else if (top.length === 0) {
    leadHtml = '<p class="report-lead">You handled everything this quiz threw at you.</p>';
  }

  const listHtml =
    top.length > 0
      ? `<ol class="gap-list" role="list">
          ${top
            .map(
              (entry, idx) => `<li class="gap-item">
                <span class="gap-num" aria-hidden="true">${idx + 1}</span>
                <div class="gap-copy">
                  <h2 class="gap-title">${renderMathText(entry.cluster.title)}</h2>
                  <p class="gap-summary">${renderMathText(entry.cluster.summary)}</p>
                  <p class="gap-example"><span class="gap-example-label">Example:</span> ${renderMathText(entry.cluster.exampleQuestion)}</p>
                </div>
              </li>`,
            )
            .join('')}
        </ol>`
      : '';

  const startOwnHtml =
    isSharedView && onStartOwn
      ? '<button type="button" class="btn-ghost" id="start-own-quiz-btn">Take it yourself</button>'
      : '';

  container.innerHTML = `
    <div class="report-shell">
      <div class="report-header">
        ${kickerHtml}
        <h1 id="main-heading" class="report-heading" tabindex="-1">${heading}</h1>
        ${leadHtml}
      </div>

      ${listHtml}

      <div class="report-actions">
        <button type="button" class="btn-primary" id="copy-share-link-btn">Copy link</button>
        ${startOwnHtml}
        <span id="share-toast" class="toast-banner" role="status"></span>
      </div>
    </div>
  `;

  if (isSharedView && onStartOwn) {
    container.querySelector('#start-own-quiz-btn')?.addEventListener('click', onStartOwn);
  }

  const copyBtn = container.querySelector<HTMLButtonElement>('#copy-share-link-btn');
  const toast = container.querySelector<HTMLElement>('#share-toast');

  if (copyBtn && toast) {
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    let lastMessage = '';
    const scheduleFrame =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb: FrameRequestCallback) => setTimeout(cb, 0);

    copyBtn.addEventListener('click', async () => {
      const ok = await onCopyShareLink();
      clearTimeout(clearTimer);
      copyBtn.removeAttribute('data-copied');
      copyBtn.removeAttribute('data-failed');
      toast.removeAttribute('data-failed');
      toast.textContent = '';

      let message = ok ? 'Copied' : 'Copy from the address bar';
      if (message === lastMessage) {
        message += '\u00A0';
      }
      lastMessage = message;

      void copyBtn.offsetWidth;
      copyBtn.setAttribute(ok ? 'data-copied' : 'data-failed', '');
      if (!ok) {
        toast.setAttribute('data-failed', '');
      }

      scheduleFrame(() => {
        toast.textContent = message;
      });

      clearTimer = setTimeout(() => {
        copyBtn.removeAttribute('data-copied');
        copyBtn.removeAttribute('data-failed');
        toast.removeAttribute('data-failed');
        toast.textContent = '';
      }, 2500);
    });
  }
}
