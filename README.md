# ACT Math Gap Finder — Reactive Bayesian Diagnostic

An accessible, short (~10–15 minute, 11–15 question), zero-backend **reactive diagnostic quiz** that suggests a student's **Top 4 highest-payoff math focus areas** when preparing for the **Enhanced ACT Math** test (45 questions, 4 choices `A`–`D`, 41 scored items).

Rather than relying on a brittle static decision tree ($2^N$ branching explosion) or live LLM calls per turn (latency, API keys, and potential algebra hallucinations), this app uses a **Client-Side Bayesian Prerequisite-Graph Engine** inspired by Knowledge Space Theory and Item Response Theory, backed by an **offline AI-curated and SymPy-verified 120-item bank** spanning **30 Grade 4–12 skill clusters**.

---

## Key Capabilities

- **3-Stage Adaptive Funnel (11–15 Questions Total):**
  1. **Stage 1 — 5 Broad Cross-Domain Layered Screeners:** Pair core ACT concepts with embedded Grade 4–8 fundamentals (fractions, decimal place-value, negative signs, multiplicative scaling, units/area vs. perimeter) using **factorized distractors** that separate *"knows the advanced ACT setup, stumbled on an underlying fundamental"* from *"clean arithmetic, missed the ACT concept."*
  2. **Stage 2 — Reactive Isolation Probes (~3–5 items):** Decouple any fundamental vs. conceptual ambiguity spotted in Stage 1, step down to find a student's true mastery floor, or climb into Tier 3–4 topics (Logarithms, Unit Circle Trig, Matrices/Complex Numbers) when screeners are aced.
  3. **Stage 3 — Realistic Enhanced-ACT Confirmations (~3–4 items):** Verify the top candidate gaps under authentic 4-choice Enhanced ACT framing.
- **Anti-Guessing Single-Tap Mechanics:** Every card pairs 4 misconception-mapped math choices (`A`–`D`) with two stigma-free escape buttons—**"Familiar, just rusty"** and **"Never learned / No idea"**—eliminating 25% blind-guess noise and separating quick brush-ups from unlearned material.
- **Expected ACT Score ROI Ranking:** Ranks all 30 clusters by `Gap Probability × (Direct ACT Weight + Downstream Unlock Value) × Prerequisite Readiness × Quick-Win Modifiers` so students focus on the 4 highest-return topics they are ready to fix right now.
- **100% Symbolic Math Verification (`scripts/verify_bank.py`):** Every item's correct answer and all 3 distractors are verified for exact mathematical accuracy and pairwise distinctness via Python + SymPy, alongside DAG acyclicity and blueprint weight checks.
- **Zero-Login `localStorage` & Shareable Report URLs:** Auto-saves in-progress runs locally, clears saved state on reset, uses lightweight in-memory seeded randomization on retakes so fresh screeners and variants appear, and encodes completed reports into compact `?r=v1_...` links (plus a clean `@media print` PDF stylesheet) for tutors or parents.

---

## Quick Start & Commands

```bash
# Install dependencies
npm install

# Run Python + SymPy verification across all 30 DAG clusters & 120 items
npm run verify:bank

# Run Vitest (Bayesian propagation, 3-stage routing, URL codec, KaTeX/SVG bank rendering,
# and 4 synthetic persona consistency tests)
npm test

# Start local Vite dev server
npm run dev

# Full CI check (SymPy bank verification + Vitest + TypeScript/Vite production build)
npm run check
```

---

## Design Interview Q&A (Specification Prompt Log)

The specification below preserves the complete design interview Questions & Answers used to architect this project. **To alter any product or algorithmic behavior and regenerate in the future**, modify the desired `Selected Answer` below and prompt an AI coding agent to reconcile the codebase and SymPy-verified bank with the updated specification.

### Original Prompt
> Use AI to create the best shortest "reactive" quiz possible that identifies gaps in math knowledge when preparing for the ACT standardized test. This isn't about "can you remember the details of whatever math process X" and more about "using this short questionaire we have narrowed down gaps in your knowledge to these 4 places, which is where you should focus before the test". I'm not sure if we can build a static decision-tree style quiz, or if this would have to be backed by Gemini API calls, or some third solution...

### Q1. Core Adaptive Architecture
- **Question:** Which core architecture should power the reactive diagnostic quiz?
- **Options Considered:**
  - *(Recommended)* Use the third solution pure client-side: a Bayesian Prerequisite-Graph engine backed by an offline AI-generated & math-verified question bank (instant, \$0 runtime cost, no live API needed).
  - Use a hybrid: run the fast Bayesian Prerequisite-Graph engine for the quiz itself, then use live Gemini API calls (e.g., Firebase AI Logic) for open-ended tie-breaker probes or personalized post-quiz coaching.
  - Use live Gemini API calls throughout to dynamically generate/select questions and conversational follow-ups on every turn.
  - Use a traditional static branching decision tree with pre-wired if/then question paths.
- **Selected Answer:** Use the third solution pure client-side: a Bayesian Prerequisite-Graph engine backed by an offline AI-generated & math-verified question bank (instant, \$0 runtime cost, no live API needed).

### Q2. Diagnostic Question Style
- **Question:** What kind of questions should the student answer during the diagnostic?
- **Options Considered:**
  - *(Recommended)* Fast conceptual & setup probes (~15–25s each, clean numbers, zero arithmetic grind) where each wrong choice targets a specific structural misconception.
  - A two-phase mix: fast conceptual/setup probes first to prune the skill graph quickly, then a few realistic ACT-style problems to confirm the top suspected gaps.
  - Authentic Enhanced-ACT-style problems throughout (~60s each, full calculation and test-like framing) so execution under real ACT conditions is tested too.
  - Self-assessment + spot-check hybrid: let students quickly rate whether they know a shown problem type, periodically verifying "yes" answers with an actual problem.
- **Selected Answer:** A two-phase mix: fast conceptual/setup probes first to prune the skill graph quickly, then a few realistic ACT-style problems to confirm the top suspected gaps. *(Further refined into the 3-stage funnel in Q13 below.)*

### Q3. Uncertainty & Anti-Guessing Mechanics
- **Question:** How should each question card handle uncertainty and prevent lucky blind guesses?
- **Options Considered:**
  - *(Recommended)* Single-tap per question: 4 math choices plus two escape buttons ("Familiar, just rusty" and "Never learned / No idea") to eliminate blind guessing and separate quick brush-ups from unlearned topics.
  - 4 math choices plus one simple "Not sure / Don't guess" skip button.
  - 4 math choices, a "Skip" button, and a quick "Confident vs. Shaky" toggle when picking an answer so lucky/hesitant answers get weighted lower.
  - Strict 4-choice multiple choice only (no skip or confidence buttons, matching the real Enhanced ACT screen).
- **Selected Answer:** Single-tap per question: 4 math choices plus two escape buttons ("Familiar, just rusty" and "Never learned / No idea") to eliminate blind guessing and separate quick brush-ups from unlearned topics.

### Q4. Pre-Quiz Student Context / Priors
- **Question:** Should we collect brief student context before starting the adaptive questions?
- **Options Considered:**
  - *(Recommended)* Show a single 10-second, skippable setup card with 3 pill choices (highest math class, target ACT score band, and time until test) to seed priors and weight recommendations by score goal and timeline.
  - Ask just one quick question upfront (target ACT score band) and infer everything else from the math answers.
  - Zero upfront questions (pure cold start): drop straight into Math Question 1 and infer their level purely from responses.
- **Selected Answer:** Zero upfront questions (pure cold start): drop straight into Math Question 1 and infer their level purely from responses.

### Q5. Target Quiz Length & Stopping Rule
- **Question:** What target length and stopping rule should the quiz use?
- **Options Considered:**
  - *(Recommended)* Dynamic stopping at 10–15 questions (~5–7 minutes): ~8–10 fast probes + ~3–5 ACT-style confirmation items, stopping early as soon as the top 4 gaps lock in with high confidence.
  - Ultra-short 7–10 questions max (~3–4 minutes): optimize strictly for speed, even if some of the 4 diagnosed gaps have to stay slightly broader topics.
  - Fixed 12-question length every time (~5–6 minutes) so the student sees a completely predictable "Question X of 12" progress bar.
  - Deeper 16–22 questions (~10–12 minutes) to thoroughly sample every ACT Math category and confirm all 4 gaps with multiple items.
- **Selected Answer:** Dynamic stopping at 10–15 questions (~5–7 minutes): ~8–10 fast probes + ~3–5 ACT-style confirmation items, stopping early as soon as the top 4 gaps lock in with high confidence. *(Updated: calibrated to 11–15 questions with the 5 upfront layered screeners in Q13; most runs reach all 15 questions and take ~10–15 minutes, with the early-stopping rule retained for future tuning.)*

### Q6. Skill Graph Granularity & Top-4 Ranking Formula
- **Question:** How granular should the skill graph be, and how should we select the student's Top 4 focus areas?
- **Options Considered:**
  - *(Recommended)* Map Enhanced ACT Math into ~24–28 study-sized clusters (~1–2 hrs review each) and pick the Top 4 by Expected Score ROI (ACT frequency × gap probability × prerequisite readiness, boosting "rusty" quick wins).
  - Use ~12–15 broader topic buckets (e.g., "Trigonometry", "Coordinate Geometry", "Quadratics") so almost every bucket is tested directly during a 12-question run.
  - Use ~45–60 fine-grained sub-skills (specific formulas/question archetypes) so the 4 recommendations are surgical micro-topics rather than 1–2 hour chapters.
  - Rank strictly by diagnostic certainty / severity of error during the quiz, without weighting by ACT topic frequency or prerequisite readiness.
- **Selected Answer:** Map Enhanced ACT Math into ~24–28 study-sized clusters (~1–2 hrs review each) and pick the Top 4 by Expected Score ROI (ACT frequency × gap probability × prerequisite readiness, boosting "rusty" quick wins). *(Expanded to 30 clusters including 4 explicit Grade 4–5 foundational nodes + Downstream Unlock ROI weighting in Q13.)*

### Q7. Mid-Quiz Feedback UX
- **Question:** Should the quiz show right/wrong feedback during the run, or save everything for the final report?
- **Options Considered:**
  - *(Recommended)* Keep the quiz flow fast and judgment-free (show a live "Diagnostic Clarity" convergence indicator, no right/wrong popups mid-quiz), then unlock full question-by-question review and explanations at the end.
  - Show a brief subtle correct/incorrect indicator on submission without explanations, saving detailed explanations for the final report.
  - Pause after every missed/skipped question to show the worked explanation immediately so the student learns as they go.
- **Selected Answer:** Keep the quiz flow fast and judgment-free (no right/wrong popups mid-quiz), then unlock full question-by-question review and explanations at the end. *(Updated: the visible bar shows monotonic `"Percent Complete"` starting at `0%`, while the internal clarity score is used only for the early-stopping check.)*

### Q8. Post-Quiz Diagnostic Report Scope
- **Question:** What should the post-quiz diagnostic report and post-diagnosis experience include?
- **Options Considered:**
  - *(Recommended)* Diagnostic report + actionable refresher loop: Top 4 ROI-ranked focus cards (evidence spotted, key formulas/ACT traps cheat-sheet, free resource links), visual ~26-skill mastery map, missed-question walkthroughs, and an optional 3-question "Spot-Check This Gap" drill.
  - Diagnostic report only (tight scope): Top 4 focus cards (evidence spotted + brief what-to-study checklist), visual skill mastery map, and missed-question walkthroughs—no practice drills.
  - Minimalist report: just the Top 4 focus cards with "why we flagged this" and question-by-question solutions (skip the full skill-graph map and inline cheat-sheets).
- **Selected Answer:** Diagnostic report only (tight scope): Top 4 focus cards (evidence spotted + brief what-to-study checklist), visual skill mastery map, and missed-question walkthroughs—no practice drills.

### Q9. Persistence, Retake Freshness & Sharing
- **Question:** How should progress saving, retakes, and sharing results work?
- **Options Considered:**
  - *(Recommended)* Zero-login `localStorage` + URL-shareable report: auto-save mid-quiz progress and seen-question history locally (so retakes serve fresh items), plus encode the final report into a shareable link / print view for a tutor or parent.
  - Pure stateless session: no `localStorage` history or shareable links—just run the quiz in memory with a basic copy/print summary at the end.
  - Cloud persistence (Firebase Auth + Firestore): let students sign in to save multiple diagnostic runs across devices over time.
- **Selected Answer:** Zero-login `localStorage` + URL-shareable report: auto-save mid-quiz progress locally and encode the final report into a shareable link / print view for a tutor or parent. *(Updated: persistent `localStorage` seen-question tracking was replaced by lightweight in-memory retake randomization using the previous run's item IDs and a per-run seed.)*

### Q10. Question Bank Depth, Visuals & Symbolic Verification
- **Question:** How should we construct and verify the offline question bank and math visuals?
- **Options Considered:**
  - *(Recommended)* Build ~100–120 curated items (~4 per cluster: 2 fast probes + 2 ACT-style items) with KaTeX math, clean inline SVG geometry/graph figures, and an automated Python/SymPy script verifying every answer and distractor.
  - Combine curated items with parameterized client-side generators (randomized numbers/coefficients) so students get virtually infinite fresh variations on retakes.
  - Start with a leaner ~55-item MVP bank (1 fast probe + 1 ACT-style item per cluster) with KaTeX text only (no SVG diagrams) to ship faster.
- **Selected Answer:** Build ~100–120 curated items (~4 per cluster: 2 fast probes + 2 ACT-style items) with KaTeX math, clean inline SVG geometry/graph figures, and an automated Python/SymPy script verifying every answer and distractor.

### Q11. Frontend Tech Stack
- **Question:** Which frontend stack should we use in the repository?
- **Options Considered:**
  - *(Recommended)* Vite + React + TypeScript (with KaTeX for math, Vitest for Bayesian engine tests, and a Python/SymPy build-time verification script for the question bank).
  - Vite + Vanilla TypeScript (zero UI framework dependencies, pure DOM/SVG + KaTeX + Vitest + Python/SymPy verifier).
  - Vite + Svelte + TypeScript (compact reactive bundle + KaTeX + Vitest + Python/SymPy verifier).
  - Zero-build plain HTML/CSS/JS (no Node bundler step required to run).
- **Selected Answer:** Vite + Vanilla TypeScript (zero UI framework dependencies, pure DOM/SVG + KaTeX + Vitest + Python/SymPy verifier).

### Q12. Deployment Target
- **Question:** Where should the static app be deployed?
- **Options Considered:**
  - *(Recommended)* Configure GitHub Pages deployment via a GitHub Actions workflow in `salamanders/math-skills` (zero extra cloud project needed, deploys automatically on push to `main`).
  - Deploy to Firebase Hosting (set up `firebase.json` and deploy to a new or existing Firebase Hosting site).
  - Keep it in the repository with local Vite dev/build scripts only—don't configure cloud hosting yet.
- **Selected Answer:** Configure GitHub Pages deployment via a GitHub Actions workflow in `salamanders/math-skills` (zero extra cloud project needed, deploys automatically on push to `main`).

### Q13. Wide-Net Screening & Decoupling Grade 4–8 Fundamentals from High-School Concepts
- **Follow-up Context:** *"What do you think about people who are ~16 years old, and likely have a gap around 4th and 5th grade during covid -- would this set of questions identify gaps that trace back to basic math? Like, I want the survey to cast a sufficiently wide net... I don't know where the gaps are, so focusing only on this one gap is bad. Can (or should) there be more screener broad questions up front to identify core gaps? That might correlate with 'you know this advanced thing, but stumbled on the fundamentals when doing the process'."*
- **Question:** How should the upfront screening phase work to cast a wide net across both fundamentals and ACT topics?
- **Options Considered:**
  - *(Recommended)* Yes—use the 3-stage flow (11–15 questions): ~5 upfront broad layered screeners (separating "knows concept, stumbled on fundamental" from "concept gap"), ~3–6 reactive isolation probes across a full Grade 4–12 skill graph, and ~3–4 ACT confirmations.
  - Start everyone with ~4–5 standalone core-fundamental screeners (fractions, decimals, negatives, ratios, basic algebra) first, then move up into high-school ACT topics.
  - Keep the earlier 2-phase design without dedicated upfront broad screeners.
- **Selected Answer:** Yes—use the 3-stage flow (11–15 questions): ~5 upfront broad layered screeners (separating "knows concept, stumbled on fundamental" from "concept gap"), ~3–6 reactive isolation probes across a full Grade 4–12 skill graph, and ~3–4 ACT confirmations.

---

## Editing or Regenerating the Question Bank

All skill clusters and questions live in pure JSON so they can be modified or regenerated cleanly without touching UI code:

1. **Skill Graph:** `src/engine/graph.json` — defines all 30 Grade 4–12 clusters, prerequisite DAG edges (`prereqs`), Enhanced ACT weights (`actWeight`, summing to `41.0`), and review checklists.
2. **Question Bank:** `src/bank/data/{fnd_ies,nq,alg,fnc,geo,stp}.json` — 120 items (`4` per cluster: `2` Phase-1 probes/screeners + `2` Phase-2 Enhanced ACT items), including `verification` expressions checked symbolically by SymPy.
3. **Validate After Any Edit:** Run `npm run check` (`python3 scripts/verify_bank.py && vitest run && tsc --noEmit && vite build`) to guarantee DAG acyclicity, mathematical accuracy, distractor uniqueness, and passing engine tests.
