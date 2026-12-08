# Candid Efficacy Audit: ACT Math Gap Finder

**The question:** will a 16-year-old (who was in 4th–5th grade during 2020–21 remote school) get useful, actionable feedback from this quiz in a short enough time?

**Short answer:** **Reasonable triage heuristics, unvalidated against real students.** The prerequisite-graph design, layered screeners, and plain-language report should give a sensible "start here" list for common gaps, and `tests/personas.test.ts` checks internal consistency on synthetic answer patterns. However, diagnostic accuracy has **not** been measured with real students, 11–15 questions cannot map all 30 skills, and a single slip heavily shifts posterior probabilities. Treat it as a **rough triage tool** that suggests where to start studying—not a placement test or validated diagnosis.

---

## 1. Pacing & attention budget

Estimates assume a typical 16-year-old reading math at ~120–150 words per minute. Phase-1 stems average 21 words (max 42) and Phase-2 stems average 33 words (max 64); 25 of the 120 items include a diagram or table.

| Stage | Items | Realistic time each | Subtotal |
|---|---|---|---|
| 1 · Quick mix (layered screeners) | 5 | 35–60 s (setup + decimal/fraction arithmetic) | 3–5 min |
| 2 · Zooming in (fast probes) | 3–4 | 20–40 s | 1–2.5 min |
| 3 · Real ACT-style | 3–6 | 50–90 s (the real Enhanced ACT allows ~67 s per item) | 2.5–9 min |
| Escape taps ("rusty" / "never learned") | any | 4–8 s | saves time |

- **Typical student:** ~10–15 min (most students who attempt the problems reach the 15-question cap, because the early-stopping clarity threshold of 84 requires decisive low-probability separation across four skills).
- **Overwhelmed student** (many "never learned" taps): ~5–8 min (11 questions).
- **Strong student** (solves every problem across all 15 questions): ~12–16 min.
- Because stopping early happens rarely, both the UI (**"11–15 questions · ~10–15 min · no grades, no timer"**) and README (**"~10–15 minute"**) now reflect full 15-question pacing, while keeping `computeClarityScore` and the early-stopping check in `selector.ts` for future tuning.
- **Attention risk:** the opening five screeners involve multi-step arithmetic with decimals or fractions right at the start. Two screener stems that used adult jargon ("automated CNC machine fabricates precision brackets", "hazardous-materials processing surcharge") were rewritten in teen language ("A 3D printer makes 18 phone cases…", "A concert ticket costs \$80 plus a 5% service fee…").

**Verdict:** Still fits in a single sitting for most 16-year-olds, though it is typically ~10–15 minutes rather than 5–10 minutes.

---

## 2. Psychometric heuristics vs. limits

### What the heuristics are designed to do (unvalidated)

1. **Differentiate idealized response profiles.** In synthetic consistency tests (`tests/personas.test.ts`), the engine separates idealized *foundation-gap*, *rusty-core*, *frontier*, and *overwhelmed* answer patterns. These tests verify code self-consistency rather than real-student accuracy (the simulated personas pick distractors by inspecting item trap metadata).
2. **Separate "knew the concept, slipped on the basics" from "missed the concept".** Factorized distractors attempt this in one tap: picking `0.6` on the triangle-area screener credits triangle area and flags decimal place value (FND2).
3. **Prune using the prerequisite graph.** "Never learned" on Exponents sharply lowers Logarithms and everything else downstream, avoiding wasted questions on unreachable branches.
4. **Reduce blind guessing.** The two escape buttons offer an alternative to 25% blind guessing on unknown items and distinguish "rusty" brush-ups from unlearned topics—though if a student taps "rusty" or "never learned" on a layered screener, the engine can only split a mild prior nudge onto `secondaryClusterId` without knowing which layer blocked them.

### Honest statistical limits

- **No empirical calibration or accuracy validation.** Every log-odds step size (1.7, −1.6, 0.55…) is an expert guess, not fitted to real student data, and no real-student trial has measured classification accuracy.
- **About 15 observations for 30 hidden skills.** Each answer carries roughly 1–2 bits of information, so 15 answers cannot pin down 30 independent skills. Most of the 30-skill map is inferred from the prerequisite graph and cold-start priors rather than directly observed. Any Top-4 card with no direct evidence explicitly says *"Not asked directly. It builds on X, which looks shaky…"*.
- **One slip matters.** One careless miss moves a skill by about −1.6 logits (roughly 54% → 20%), which can swap a Top-4 recommendation. A single run should be read as "a reasonable place to start," not a definitive diagnosis.
- **Side branches go untested.** Strong students often never see Logarithms (FNC6), the Unit Circle (GEO7), or several Geometry clusters directly, so those appear only via graph inference.
- **Strong arithmetic skips direct foundation checks.** Getting screener arithmetic right boosts foundation beliefs without directly confirming `FND` items in isolation.

### Engine tuning & bug fixes applied (covered by unit/consistency tests)

1. **Screener coverage & tier balance.** Screener selection prioritizes trapping all five Tier-1 Grade 3–8 foundations (`FND1`–`FND4` + `IES1`) across all five Tier-2 core domains (`FNC`, `GEO`, `IES`, `ALG`, `STP`) on Run 1 (`FNC2-P1-1`, `GEO2_P1_1`, `IES2-P1-1`, `ALG1-P1-1`, `STP2_P1_1`), catching common denominators/clearing fractions and parentheses/PEMDAS grouping up front instead of serving Tier-3 rational expressions or fractional exponents.
2. **Prevented ancestor double-crediting.** When a correct item's `secondaryClusterId` is also a prerequisite ancestor (e.g., `ALG1-P1-1` with `FND1`, `STP2_P1_1` with `FND3`), upstream propagation skips `secondaryClusterId` so it receives `+1.15` once rather than `+2.15`.
3. **Primary-concept credit without an implicated cluster.** Distractors tagged `creditsPrimaryConcept: true` with no `implicatedClusterId` (`GEO1_P1_1` choice C, `STP2_P1_2` choice B) now credit the primary concept instead of penalizing it as a concept miss.
4. **Layered screener escape attribution.** Tapping "rusty" or "never learned" on a layered screener (`screenerPillar` + `secondaryClusterId`) splits part of the downward log-odds shift onto `secondaryClusterId` without flagging it rusty/unlearned, and the quiz divider avoids steering students away from attempting problems when they remember how to start.
5. **Readiness follows the whole prerequisite chain.** Readiness averages direct prerequisites and propagates inherited readiness down the chain so Ratios/Foundations aren't outranked by Tier-4 topics for struggling students.
6. **Difficulty matching & demoting just-solved skills.** Stage-2 probes and Stage-3 confirmations aim at a target tier estimated from prior answers, and a skill whose latest direct evidence is `verified_solid` is demoted `×0.35`.
7. **Top 4 only includes real gaps & skips rusty/unlearned repeats.** Recommendations require real gap evidence (`p < 0.75`, not just solved, and either direct/implicated negative evidence or a prerequisite-driven drop below prior) so a 15/15 run shows an honest zero-gap summary instead of 4 untested topics; Stage 2/3 skip clusters already marked "rusty" or "never learned", and Stage 3 skips clusters whose Phase-2 belief is already decisive.
8. **Reload-to-reset, smart retake randomization & key-repeat guard.** Removed `localStorage` quiz persistence and the header "Start over" button so reloading the page resets cleanly, while keeping lightweight in-memory `avoidIds` + a per-run PRNG seed on **"Retake with new questions"** so retakes shuffle screener pillars, serve fresh screeners, and gently rotate near-tied variants while staying deterministic for `← Back` undo; added an `e.repeat` guard on quiz keyboard shortcuts.

---

## 3. Teenager actionability & copy verdict

### Example outputs for synthetic answer patterns

| Synthetic pattern | Example Top 4 shown | Copy & UX notes |
|---|---|---|
| Swiss-cheese (`FND1`, `FND2`, `FND4` traps) | Fractions · Decimals/place value · Units/time · Linear/polynomial gaps. Badge: "Basic skill slip" | Evidence explains *"Your setup was right, but this basic step tripped you up: …"* with a 3-bullet practice list. |
| Rusty adult (Tier 2–3 Alg/Geo/Fn marked rusty) | Angles/triangles · Function notation · Area/similarity · Quadratics. Badge: "Quick win · just rusty" | Clearly frames recommendations as quick brush-ups rather than new material. |
| 31+ contender (misses Tier 3–4 ACT items) | Exponential growth · Circles · Domain/range · Matrices/complex numbers | Surfaces upper-level topics, though untested side branches (logs/trig) can only appear via priors/inference. |
| Overwhelmed (blank past Grade 6) | Fractions · Decimals · Factors/multiples · Negative numbers | Encouraging framing without surfacing Tier-4 topics ahead of arithmetic basics. |

**Remaining UX limits (not fixed):**
- Checklist bullets average 113 characters and many trap explanations run 130–240 characters—accurate, though dense on a phone screen.
- There are no links to external practice resources (excluded by design choice Q8).

### Copy & code simplifications shipped

- Progress bar: `"Results clarity: 8%"` → **`"Percent Complete: 0%"`** (monotonic with answered questions; internal clarity score kept only for early stopping).
- Timing & ground rules: updated to **`"~10–15 min · no grades, no timer, no calculator"`** with a Question 1 scratch-paper / no-calculator tip strip, and de-jargoned the remaining `fnd_ies.json` word problems into everyday teen scenarios.
- Stages & escape hints: plain-English labels (**"Quick mix / Zooming in / Real ACT-style"**, **"Don't remember how to start? Skip guessing — tap one of these"**).
- Report copy: softened unverified accuracy claims (`"Based on your answers, these look like the 4 highest-value math skills to review first."`), added honest `0`-gap and `1–3`-gap headings/empty-state card, and wired **"Retake with new questions"** to smart in-memory randomization.
- Skill map & walkthroughs: plain titles instead of internal codes, **"Builds on / Leads to"**, **"~63% sure you know it"**, and **"What went wrong:"** callouts (plus fixed two raw Markdown `*` strings).

---

## Bottom line

As a ~10–15 minute triage tool, the quiz pairs an ACT prerequisite graph with misconception-mapped items and plain-language explanations to suggest 4 starting points for study. Its main caveat is that **diagnostic accuracy has not been tested against real students**: existing tests check bank math keys (`verify_bank.py`), rendering (`bank.test.ts`, `ui.test.ts`), and consistency on synthetic answer patterns (`personas.test.ts`), not real-world student outcomes.
