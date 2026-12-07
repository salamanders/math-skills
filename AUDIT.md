# Candid Efficacy Audit: ACT Math Gap Finder

**The question:** will a 16-year-old (who was in 4th–5th grade during 2020–21 remote school) get useful, actionable feedback from this quiz in a short enough time?

**Short answer:** **Mostly yes, with clear limits.** After the fixes in this audit, the quiz reliably finds the *kind* of gap a student has (Grade 4–5 foundations, rusty core topics, or the upper-level frontier) and gives a sensible "start here" list. It **cannot** fully map all 30 skills in 11–15 questions, and it is sensitive to one careless slip. Treat it as a **triage tool** that tells you where to start studying. It is not a placement test.

---

## 1. Pacing & attention budget

Estimates assume a typical 16-year-old reading math at ~120–150 words per minute. Phase-1 stems average 21 words (max 42) and Phase-2 stems average 33 words (max 64); 25 of the 120 items include a diagram or table.

| Stage | Items | Realistic time each | Subtotal |
|---|---|---|---|
| 1 · Quick mix (layered screeners) | 5 | 35–60 s (setup + decimal/fraction arithmetic) | 3–5 min |
| 2 · Zooming in (fast probes) | 3–4 | 20–40 s | 1–2.5 min |
| 3 · Real ACT-style | 3–6 | 50–90 s (the real Enhanced ACT allows ~67 s per item) | 2.5–6 min |
| Escape taps ("rusty" / "never learned") | any | 4–8 s | saves time |

- **Typical student:** 7–10 min. **Overwhelmed student** (many "never learned" taps): 4–6 min. **Strong student** (does every problem, usually runs the full 15): 10–12 min.
- Simulated runs used **11 questions** (overwhelmed), **12** (rusty), **14** (high-scorer) and **15** (Swiss-cheese). Students with mixed results tend to hit the 15-question cap because the stopping rule can't settle.
- The UI used to promise "~5 min", which isn't realistic. It now says **"under 10 min · no grades, no timer"**, and the README says ~6–10 min.
- **Attention risk:** the opening five screeners are the hardest part (multi-step arithmetic using decimals or fractions), and they come first. Two screener stems used adult jargon ("automated CNC machine fabricates precision brackets", "hazardous-materials processing surcharge"). I rewrote them in teen language ("A 3D printer makes 18 phone cases…", "A concert ticket costs \$80 plus a 5% service fee…"). The numbers are unchanged, so SymPy verification still holds.

**Verdict:** this fits one sitting for a 16-year-old. It is not "5 minutes", but it is well under the 15-minute point where a teenager starts tapping at random.

---

## 2. Psychometric signal vs. noise

### What 11–15 questions *can* reliably do

1. **Classify the student's profile.** This is the most reliable output. Persona simulations (`tests/personas.test.ts`, plus a 300-run Monte Carlo) show the quiz consistently tells apart *foundation-gap*, *rusty-core*, *frontier* and *overwhelmed* students.
2. **Separate "knew the concept, slipped on the basics" from "missed the concept".** Factorized distractors do this in one tap: picking `0.6` on the triangle-area screener credits triangle area and flags decimal place value (FND2).
3. **Prune using the prerequisite graph.** "Never learned" on Exponents sharply lowers Logarithms and everything else downstream, so no questions are wasted there.
4. **Remove guessing noise.** The two escape buttons take away the 25% blind-guess rate on unknown items, and "rusty" is a useful separate signal (quick win vs. new topic).

### Monte Carlo robustness (300 runs per row; the slip column is the chance on each item of a careless miss on a known item or a lucky guess on an unknown one)

| Persona | Slip | Planted gaps recovered in Top 4 | Tier-4 topic wrongly in Top 4 |
|---|---|---|---|
| (a) Swiss-cheese (planted FND1, FND2, FND4) | 0% | 100% / 100% / 100% | 0% |
| | 10% | FND1 91%, FND2 76%, FND4 72%; ≥1 FND gap: 100% | 0% |
| | 20% | FND1 73%, FND2 58%, FND4 49%; ≥1 FND gap: 92% | 1% |
| (b) Rusty adult (Tier 2–3 Alg/Geo/Fn marked rusty) | 10% | 3–4 of the Top 4 are rusty quick wins; FND 1% | 0% |
| (c) 31+ contender | 10% | Top 4 at Tier 3+: 100%; Matrices (NQ3) 76% | n/a (wanted) |
| (d) Overwhelmed | 10% | Ratios 88%, FND1 64%, Negatives 63%, FND2 58% | **0%** |
| | 20% | FND/IES/ALG1 still dominate | **0%** (Tier 3+: 1%) |

### Honest statistical limits

- **About 15 observations for 30 hidden skills.** Each answer gives roughly 1–2 bits of information, so 15 answers can't pin down 30 independent yes/no skills. The engine leans on the prerequisite graph and cold-start priors to fill gaps, which means **most of the 30-skill map is inferred, not measured**. The report now says this out loud: any Top-4 card with no direct evidence reads *"Not asked directly. It builds on X, which looks shaky…"* instead of the old *"High-frequency Enhanced ACT topic near your current learning frontier…"*.
- **One slip matters.** One careless miss moves a skill by about −1.6 logits (roughly 54% → 20%). At 10% noise, any one planted gap is recovered only 72–91% of the time. **A single run should be read as "start here", not "this is definitely your gap."** The retake button (which serves fresh questions) is the right fix, and the report points students to it.
- **Side branches go untested.** A strong student typically never sees Logarithms (FNC6), the Unit Circle (GEO7) or most of Geometry. In simulation the 31+ persona was never asked about logs or trig graphs, so those can only show up through inference.
- **The weights are hand-tuned, not fitted to data.** Every log-odds step size (1.7, −1.6, 0.55…) is an expert guess. Nothing has been calibrated against real student responses. The next real improvement would be logging anonymous responses (opt-in) and fitting the step sizes.
- **The rusty adult never gets an FND check.** That's by design: getting the screener arithmetic right is strong evidence. But it does mean there is no direct confirmation of the foundations for that student.

### Engine tuning I applied (all covered by tests)

1. **Screener coverage bug, the biggest fix.** On a first run, the five opening screeners **never trapped FND1 (fraction common denominators)**, the flagship COVID-era gap. Before the fix, the Swiss-cheese persona's FND1 gap was found in **0%** of runs. Screener choice is now *coverage-greedy*: for each pillar it serves the item whose traps hit the most skills not yet covered. The first-run set now traps all of FND1, FND2 and FND4 (and touches FND3), and FND1 recovery went from 0% to 100% clean and 91% at 10% noise.
2. **Readiness now follows the whole prerequisite chain.** It used to multiply only the direct prerequisites, so Ratios (3 prerequisites) could rank *below* Matrices/Logs/Unit Circle (1–2 prerequisites) for an overwhelmed student. That broke the "no Matrices before ratios" rule, and the new persona test (d) caught it. It is now an average of the direct prerequisites times inherited readiness.
3. **Difficulty matching.** Stage-2 probes (strongly) and Stage-3 confirmations (weakly) now aim at a target tier set by the student's ability so far. Aced screeners climb into Tier 3–4 (the 31+ persona now gets ALG5 → GEO6 → NQ3 as probes, where before it got three Tier-2 probes). Blank screeners stay at Tier 1.
4. **Don't recommend what the student just proved.** A skill whose most recent direct result was a correct answer is demoted ×0.35. Before, the Swiss-cheese persona solved an FNC2 ACT-style question and still got FNC2 as Priority #4.
5. **The Top 4 only includes real gaps** (estimated mastery below 75%). Before, `ranked.slice(0,4)` could show an already-solid skill (the rusty persona got "ALG1, 87% mastered" as card #4). If fewer than 4 gaps exist, the report says *"Only N clear gaps showed up — nice work."*
6. **Weaker downward push from foundation misses.** Missing a 4th-grade fraction item now pushes high-school descendants down half as hard. Before, it dragged untested topics like STP2 into the Top 4.
7. **No repeat confirmations once the answer is clear.** An overwhelmed student no longer gets a second ACT-style fractions problem right after already missing one.

---

## 3. Teenager actionability verdict

**Does the Top-4 list tell a 16-year-old what to study tonight?** After this pass: **yes, for the main use case.** Here are the four persona outcomes as a student would see them:

| Persona | Top 4 shown | Would a teen know what to do? |
|---|---|---|
| Swiss-cheese | #1 Fractions · #2 Decimals/place value · #3 Units & time conversion · #4 Polynomials. Badge: "Basic skill slip" | **Yes.** The evidence reads "Your setup was right, but this basic step tripped you up: …", followed by a concrete 3-bullet practice list. |
| Rusty adult | Angles/triangles · Function notation · Slope/coordinate plane · Area/similarity. Badge: "Quick win · just rusty" | **Yes.** It says clearly that these are brush-ups, not new learning. |
| 31+ contender | Transformations · Exponential growth · Circles · Matrices/complex numbers | **Mostly.** It points at real upper-level topics, but cannot comment on logs or trig, which were never tested. |
| Overwhelmed | Fractions · Decimals · Negative numbers · Ratios/percent | **Yes.** It is encouraging rather than crushing, with no "study matrices" message. "Never learned / No idea" is framed as "totally fine". |

**Remaining weaknesses (not fixed):**
- Checklist bullets average 113 characters and many trap explanations run 130–240 characters. They are accurate but wordy for a phone screen. A copy-editing pass on the bank (with SymPy re-verification) would help most.
- There are no links to free practice resources (excluded by design choice Q8). A teen still has to find practice material for "Fractions" on their own.
- The "Results clarity %" bar climbs slowly (single digits through Q5) because it is tied to entropy. That is honest, but it may feel stuck; the stage label ("Part 1 of 3 · Quick mix") now carries the sense of progress.

### Simplifications shipped

**Copy (teen-readable):**
- Stages: "Broad Cross-Domain Screener / Isolating Root Skill / ACT-Style Confirmation" → **"Quick mix / Zooming in / Real ACT-style"**.
- Escape-button hints: **"I've seen this, just forgot how"** and **"Haven't learned this yet — totally fine"**.
- Badges: "High-Leverage Foundation Fix / Foundation Unlock / Quick Win • Rusty Refresher / New Topic Gap / Core Concept Focus" → **"Basic skill slip / Building block / Quick win · just rusty / New topic / Core ACT topic"**.
- Section labels: "Evidence Spotted" → **"Why it's on your list"**; "What to Review Before Test Day" → **"What to practice"**.
- Impact line: "~0.9 direct ACT questions • unlocks +1.2 downstream pts" → **"≈1 ACT question · also helps with ≈1 more"**.
- Skill map: internal codes (FND-1, ALG-3) replaced with plain titles. "Prerequisites / Directly Unlocks" → **"Builds on / Leads to"**. "Est. Mastery 63%" → **"~63% sure you know it"**.
- Walkthrough callouts: "Layered Screener Signal…" → **"Good setup — just a basic-step slip:"**, and "Why this choice is a trap" → **"What went wrong:"**.
- Header and footer: "Reset Run" → "Start over"; footer jargon ("Client-side Bayesian Prerequisite-Graph Diagnostic • SymPy-Verified Bank") → "Runs entirely in your browser — no login, nothing uploaded. Every answer key is computer-checked."
- Two screener stems de-jargoned (CNC machine → 3D printer, lab surcharge → concert ticket fee).

**Code:**
- Fixed a `tsc` build break (`accent` missing on `abs` curves) by giving all curve types a shared `CurveStyle`.
- Removed 4 `AnsweredRecord` fields and the `conceptCreditedCount` belief field, which were written but never read.
- `codec.ts` now reuses `createAnswerRecord`.
- One `reachable()` BFS replaces two copy-pasted ancestor/descendant loops.
- Added a `propagateDown` helper and shared `impactText`/`renderChecklist` helpers.
- Merged the duplicated shared-report and finished-report branches in `main.ts`.
- Removed the dead `.chip-code` CSS rule.

**New tests:**
- `bank.test.ts`: every `$…$` segment in all 120 items and 30 clusters parses strictly in KaTeX; every diagram renders without NaN/undefined.
- `personas.test.ts`: the 4 mandated personas, screener foundation coverage, "never recommend what you just aced", and seeded 10%-noise robustness.
- `ui.test.ts`: jsdom end-to-end render of the quiz and report.

---

## Bottom line

For the target user (a 16-year-old with COVID-era holes in fractions, decimals and units), the quiz now **finds those holes reliably and says so in plain language** within about 10 minutes. It credits the high-school concepts the student does know, so the message is "you're closer than you think." Its biggest risk is **over-trusting a single run**: one slip can swap a card. The fix is cheap and already built in: take the fresh-question retake a few days later, and study the skills that show up on both runs.
