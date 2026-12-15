#!/usr/bin/env python3
"""
Symbolic & Structural Verifier for the Enhanced ACT Math Diagnostic Bank.

Validates:
1. Skill Graph (src/engine/graph.json):
   - Unique cluster IDs, valid domains, Enhanced ACT weights summing to 41.0.
   - Acyclic prerequisite DAG (topological sort).
2. Question Bank (src/bank/data/*.json):
   - Every cluster has >= 2 Phase-1 probes and >= 2 Phase-2 ACT confirmation items.
   - All 5 upfront broad layered-screener pillars have >= 2 items with factorized distractors.
   - Choice structure: 4 choices (A-D), valid correctIndex, misconception tags & notes on all distractors.
   - SymPy mathematical verification:
     * choices[correctIndex] == target
     * All 4 choices are pairwise mathematically distinct (no duplicate or accidentally equivalent distractors).
"""

from __future__ import annotations

import glob
import json
import math
import os
import sys
from collections import Counter, defaultdict, deque
from typing import Any

import sympy as sp

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRAPH_PATH = os.path.join(ROOT, "src", "engine", "graph.json")
BANK_GLOB = os.path.join(ROOT, "src", "bank", "data", "*.json")

EXPECTED_PILLARS = {
    "func_signs_frac",
    "geom_dec_meas",
    "alg_factor_exp",
    "rate_prop_linear",
    "stat_pct_prob",
}


def build_symbol_locals(sym_specs: list[str] | None) -> dict[str, Any]:
    loc: dict[str, Any] = {
        "pi": sp.pi,
        "E": sp.E,
        "I": sp.I,
        "sqrt": sp.sqrt,
        "cbrt": lambda v: sp.Pow(v, sp.Rational(1, 3)),
        "Abs": sp.Abs,
        "sin": sp.sin,
        "cos": sp.cos,
        "tan": sp.tan,
        "log": sp.log,
        "Rational": sp.Rational,
        "FiniteSet": sp.FiniteSet,
        "Tuple": sp.Tuple,
        "oo": sp.oo,
    }
    for raw in sym_specs or []:
        if raw.startswith("+"):
            name = raw[1:]
            loc[name] = sp.Symbol(name, positive=True, real=True)
        else:
            loc[raw] = sp.Symbol(raw, real=True)
    return loc


def exprs_equal(a: sp.Expr, b: sp.Expr, symbols: list[sp.Symbol]) -> bool:
    try:
        diff = sp.simplify(sp.expand(a - b))
        if diff == 0:
            return True
        if sp.trigsimp(diff) == 0:
            return True
        if sp.radsimp(diff) == 0:
            return True
    except Exception:
        pass

    if not symbols:
        try:
            va = complex(a.evalf(30))
            vb = complex(b.evalf(30))
            return abs(va - vb) < 1e-12
        except Exception:
            return False

    # Multi-point numerical equivalence fallback across safe test values
    test_points = [
        sp.Rational(7, 5),
        sp.Rational(11, 4),
        sp.Rational(17, 6),
        sp.Rational(23, 7),
    ]
    matched = 0
    tested = 0
    for idx in range(len(test_points)):
        subs = {
            sym: test_points[(idx + k) % len(test_points)]
            for k, sym in enumerate(symbols)
        }
        try:
            va = complex(a.subs(subs).evalf(25))
            vb = complex(b.subs(subs).evalf(25))
            if math.isnan(va.real) or math.isnan(vb.real):
                continue
            tested += 1
            if abs(va - vb) < 1e-10:
                matched += 1
            else:
                return False
        except Exception:
            continue
    return tested >= 2 and matched == tested


def verify_item_math(item: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    item_id = item.get("id", "<unknown>")
    ver = item.get("verification")
    if not isinstance(ver, dict):
        return [f"[{item_id}] Missing 'verification' object"]

    mode = ver.get("mode")
    sym_specs = ver.get("symbols") or []
    loc = build_symbol_locals(sym_specs)
    symbols = [
        loc[s[1:] if s.startswith("+") else s]
        for s in sym_specs
    ]

    raw_target = ver.get("target")
    raw_choices = ver.get("choices")
    correct_idx = item.get("correctIndex")

    if not isinstance(raw_choices, list) or len(raw_choices) != 4:
        return [f"[{item_id}] verification.choices must have length 4"]

    try:
        parsed_target = sp.sympify(raw_target, locals=loc, evaluate=True)
        parsed_choices = [
            sp.sympify(c, locals=loc, evaluate=True) for c in raw_choices
        ]
    except Exception as exc:
        return [f"[{item_id}] SymPy parse failure: {exc}"]

    if mode == "expr":
        if not exprs_equal(parsed_choices[correct_idx], parsed_target, symbols):
            errors.append(
                f"[{item_id}] Correct choice index {correct_idx} ({raw_choices[correct_idx]}) "
                f"!= target ({raw_target})"
            )
        for i in range(4):
            for j in range(i + 1, 4):
                if exprs_equal(parsed_choices[i], parsed_choices[j], symbols):
                    errors.append(
                        f"[{item_id}] Choices {i} ({raw_choices[i]}) and {j} ({raw_choices[j]}) "
                        f"are mathematically equivalent!"
                    )
    elif mode in ("set", "tuple"):
        if parsed_choices[correct_idx] != parsed_target:
            errors.append(
                f"[{item_id}] Correct {mode} index {correct_idx} ({parsed_choices[correct_idx]}) "
                f"!= target ({parsed_target})"
            )
        for i in range(4):
            for j in range(i + 1, 4):
                if parsed_choices[i] == parsed_choices[j]:
                    errors.append(
                        f"[{item_id}] Duplicate {mode} choices at {i} and {j}: {parsed_choices[i]}"
                    )
    else:
        errors.append(f"[{item_id}] Unsupported verification mode '{mode}'")

    return errors


def main() -> int:
    errors: list[str] = []

    if not os.path.exists(GRAPH_PATH):
        print(f"ERROR: Missing graph file {GRAPH_PATH}", file=sys.stderr)
        return 1

    with open(GRAPH_PATH, "r", encoding="utf-8") as f:
        graph = json.load(f)

    domains = {d["id"] for d in graph.get("domains", [])}
    clusters = graph.get("clusters", [])
    cluster_map: dict[str, dict[str, Any]] = {}
    total_weight = 0.0

    for c in clusters:
        cid = c["id"]
        if cid in cluster_map:
            errors.append(f"Duplicate cluster ID: {cid}")
        cluster_map[cid] = c
        if c["domain"] not in domains:
            errors.append(f"Cluster {cid} references unknown domain {c['domain']}")
        total_weight += float(c["actWeight"])
        if not str(c.get("exampleQuestion", "")).strip():
            errors.append(f"Cluster {cid} is missing exampleQuestion")
        if len(c.get("checklist", [])) < 3:
            errors.append(f"Cluster {cid} needs at least 3 checklist bullets")

    if abs(total_weight - 41.0) > 1e-5:
        errors.append(
            f"Expected cluster actWeights to sum to 41.0 scored Enhanced ACT items, got {total_weight:.3f}"
        )

    # Verify DAG acyclicity via Kahn's algorithm
    in_degree: dict[str, int] = {cid: 0 for cid in cluster_map}
    adj: dict[str, list[str]] = defaultdict(list)
    for cid, c in cluster_map.items():
        for pre in c.get("prereqs", []):
            if pre not in cluster_map:
                errors.append(f"Cluster {cid} references unknown prereq {pre}")
            else:
                adj[pre].append(cid)
                in_degree[cid] += 1

    queue = deque([cid for cid, deg in in_degree.items() if deg == 0])
    visited = 0
    while queue:
        u = queue.popleft()
        visited += 1
        for v in adj[u]:
            in_degree[v] -= 1
            if in_degree[v] == 0:
                queue.append(v)

    if visited != len(cluster_map):
        errors.append("Prerequisite graph contains a cycle!")

    bank_files = sorted(glob.glob(BANK_GLOB))
    if not bank_files:
        errors.append(f"No bank JSON files matched {BANK_GLOB}")

    all_items: list[dict[str, Any]] = []
    for path in bank_files:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            if not isinstance(data, list):
                errors.append(f"{path} must contain a JSON array of items")
                continue
            all_items.extend(data)

    seen_ids: set[str] = set()
    phase_counts: dict[tuple[str, int], int] = Counter()
    pillar_counts: dict[str, int] = Counter()

    for item in all_items:
        iid = item.get("id", "<missing>")
        if iid in seen_ids:
            errors.append(f"Duplicate item ID: {iid}")
        seen_ids.add(iid)

        cid = item.get("clusterId")
        if cid not in cluster_map:
            errors.append(f"[{iid}] Unknown clusterId '{cid}'")
        sec = item.get("secondaryClusterId")
        if sec is not None and sec not in cluster_map:
            errors.append(f"[{iid}] Unknown secondaryClusterId '{sec}'")

        phase = item.get("phase")
        if phase not in (1, 2):
            errors.append(f"[{iid}] Invalid phase '{phase}'")
        else:
            phase_counts[(cid, phase)] += 1

        pillar = item.get("screenerPillar")
        if pillar is not None:
            if pillar not in EXPECTED_PILLARS:
                errors.append(f"[{iid}] Unknown screenerPillar '{pillar}'")
            pillar_counts[pillar] += 1
            if not sec:
                errors.append(
                    f"[{iid}] Screener item must specify secondaryClusterId for layered tracking"
                )

        choices = item.get("choices", [])
        cidx = item.get("correctIndex")
        if len(choices) != 4 or cidx not in (0, 1, 2, 3):
            errors.append(f"[{iid}] Must have 4 choices and correctIndex in 0..3")
            continue

        expected_labels = ["A", "B", "C", "D"]
        has_factorized = False
        for idx, ch in enumerate(choices):
            if ch.get("label") != expected_labels[idx]:
                errors.append(f"[{iid}] Choice {idx} label must be {expected_labels[idx]}")
            if not ch.get("text") or not ch.get("diagnosticNote"):
                errors.append(f"[{iid}] Choice {idx} missing text or diagnosticNote")
            imp = ch.get("implicatedClusterId")
            if imp is not None and imp not in cluster_map:
                errors.append(f"[{iid}] Choice {idx} unknown implicatedClusterId '{imp}'")
            if ch.get("creditsPrimaryConcept") or ch.get("creditsSecondarySkill"):
                has_factorized = True
            if idx == cidx:
                if ch.get("misconceptionTag") is not None:
                    errors.append(f"[{iid}] Correct choice must have misconceptionTag: null")
            else:
                if not ch.get("misconceptionTag"):
                    errors.append(f"[{iid}] Distractor {idx} missing misconceptionTag")

        if pillar is not None and not has_factorized:
            errors.append(
                f"[{iid}] Screener item must have at least one factorized distractor "
                f"(creditsPrimaryConcept or creditsSecondarySkill)"
            )

        if not item.get("stem") or not item.get("solutionSteps"):
            errors.append(f"[{iid}] Missing stem or solutionSteps")

        errors.extend(verify_item_math(item))

    for cid in cluster_map:
        p1 = phase_counts[(cid, 1)]
        p2 = phase_counts[(cid, 2)]
        if p1 < 2:
            errors.append(f"Cluster {cid} has only {p1} Phase-1 probes (expected >= 2)")
        if p2 < 2:
            errors.append(f"Cluster {cid} has only {p2} Phase-2 ACT items (expected >= 2)")

    for pil in EXPECTED_PILLARS:
        if pillar_counts[pil] < 2:
            errors.append(
                f"Screener pillar '{pil}' has {pillar_counts[pil]} items (expected >= 2)"
            )

    if errors:
        print(f"VERIFICATION FAILED with {len(errors)} error(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"VERIFIED OK: {len(cluster_map)} acyclic skill clusters (41.0 ACT pts), "
        f"{len(all_items)} SymPy-verified items, "
        f"{sum(pillar_counts.values())} layered upfront screeners across 5 pillars."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
