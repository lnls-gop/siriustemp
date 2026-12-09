#!/usr/bin/env python3
"""Regenerate temperature_dashboard/pv_config.py from data/PVS.xlsx.

If data/EXCLUIR.xlsx exists, its PV rows are excluded from the generated
hierarchy before the dashboard counts are frozen.
"""

import os
from collections import Counter, OrderedDict
from itertools import chain
from pprint import pformat

import openpyxl

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SOURCE = os.path.join(ROOT, "data", "PVS.xlsx")
EXCLUSION_SOURCE = os.path.join(ROOT, "data", "EXCLUIR.xlsx")
OUTPUT = os.path.join(ROOT, "temperature_dashboard", "pv_config.py")
MAIN_ORDER = ("LI", "TB", "BO", "TS", "SI", "IA", "PULSED SYSTEMS", "INFRA", "RF")


def _normalize_label(value):
    if value is None:
        return None
    return " ".join(str(value).strip().upper().split())


def load_exclusions(path):
    if not os.path.exists(path):
        return {}, 0

    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = ws.iter_rows(values_only=True)
    try:
        header = next(rows)
    except StopIteration:
        return {}, 0

    header = tuple(_normalize_label(cell) or "" for cell in header)
    selection_idx = 0
    pv_idx = 1 if len(header) > 1 else 0
    for idx, name in enumerate(header):
        if name in ("SISTEMA/SUBISTEMA", "SISTEMA/SUBSISTEMA", "SELECTION", "SELECAO"):
            selection_idx = idx
        elif name == "PV":
            pv_idx = idx

    exclusions = {}
    total = 0
    for row in rows:
        if row is None:
            continue
        selection = row[selection_idx] if selection_idx < len(row) else None
        pvname = row[pv_idx] if pv_idx < len(row) else None
        if not selection or not pvname:
            continue
        selection = str(selection).strip()
        pvname = str(pvname).strip()
        parts = selection.split("::", 1)
        main = _normalize_label(parts[0])
        secondary = _normalize_label(parts[1]) if len(parts) == 2 else None
        exclusions.setdefault((main, secondary), set()).add(pvname)
        total += 1
    return exclusions, total


def load_tree(path, exclusions=None):
    exclusions = exclusions or {}
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    if "Planilha2" not in wb.sheetnames:
        raise RuntimeError("PVS.xlsx must contain sheet 'Planilha2'")
    ws = wb["Planilha2"]
    tree = OrderedDict((name, {"pvs": [], "secondary": OrderedDict()}) for name in MAIN_ORDER)
    for row in ws.iter_rows(min_row=2, values_only=True):
        main, secondary, pv = row[:3]
        if not main or not pv:
            continue
        main = str(main).strip()
        secondary = str(secondary).strip() if secondary else None
        pv = str(pv).strip()
        main_key = _normalize_label(main)
        secondary_key = _normalize_label(secondary) if secondary else None
        if pv in exclusions.get((main_key, secondary_key), ()) or pv in exclusions.get((main_key, None), ()):  # pragma: no branch
            continue
        if main not in tree:
            tree[main] = {"pvs": [], "secondary": OrderedDict()}
        if secondary:
            tree[main]["secondary"].setdefault(secondary, []).append(pv)
        else:
            tree[main]["pvs"].append(pv)
    frozen = {}
    for main, cfg in tree.items():
        frozen[main] = {
            "pvs": tuple(cfg["pvs"]),
            "secondary": {name: tuple(values) for name, values in cfg["secondary"].items()},
        }
    return frozen


TEMPLATE = '''"""Embedded temperature-PV hierarchy generated from data/PVS.xlsx."""\n\nfrom itertools import chain\n\nPV_TREE = {tree}\n\nDEFAULT_LIMITS = {{\n    "major_high": None,\n    "minor_high": None,\n    "minor_low": None,\n    "major_low": None,\n    "top_limit": None,\n    "bottom_limit": None,\n    "setpoint": None,\n    "thermal_min": None,\n    "thermal_max": None,\n}}\n\nMAIN_BLOCKS = tuple(PV_TREE)\n\ndef secondary_blocks(main):\n    return tuple(PV_TREE[main]["secondary"])\n\ndef has_secondary(main):\n    return bool(PV_TREE[main]["secondary"])\n\ndef pvs_for_selection(main, secondary=None):\n    cfg = PV_TREE[main]\n    if secondary is not None:\n        return tuple(cfg["secondary"][secondary])\n    if cfg["secondary"]:\n        raise ValueError("secondary block required for {{}}".format(main))\n    return tuple(cfg["pvs"])\n\ndef pvs_for_main(main):\n    cfg = PV_TREE[main]\n    parts = [tuple(cfg["pvs"])]\n    parts.extend(tuple(values) for values in cfg["secondary"].values())\n    return tuple(chain.from_iterable(parts))\n\ndef all_pvs():\n    return tuple(chain.from_iterable(pvs_for_main(main) for main in MAIN_BLOCKS))\n\ndef unique_pvs():\n    # Preserve first appearance while monitoring each EPICS channel once.\n    return tuple(dict.fromkeys(all_pvs()))\n\ndef selection_key(main, secondary=None):\n    return main if secondary is None else "{{}}::{{}}".format(main, secondary)\n\ndef monitorable_keys():\n    keys = []\n    for main in MAIN_BLOCKS:\n        secondaries = secondary_blocks(main)\n        if secondaries:\n            keys.extend(selection_key(main, secondary) for secondary in secondaries)\n        else:\n            keys.append(selection_key(main))\n    return tuple(keys)\n\nPV_COUNT = len(all_pvs())\nUNIQUE_PV_COUNT = len(unique_pvs())\n'''  # noqa: E501


def _format_tree(tree):
    """Pretty-format while remaining compatible with CPython 3.6."""
    try:
        return pformat(tree, width=110, sort_dicts=False)
    except TypeError:
        # ``sort_dicts`` does not exist in Python 3.6. CPython 3.6 preserves
        # insertion order in dict repr, which is sufficient for this generator.
        return repr(tree)


def main():
    exclusions, raw_exclusion_count = load_exclusions(EXCLUSION_SOURCE)
    tree = load_tree(SOURCE, exclusions)
    text = TEMPLATE.format(tree=_format_tree(tree))
    with open(OUTPUT, "w", encoding="utf-8") as stream:
        stream.write(text)

    configured = tuple(
        pv
        for cfg in tree.values()
        for pv in chain(cfg["pvs"], *cfg["secondary"].values())
    )
    counts = Counter(configured)
    duplicates = {name: count for name, count in counts.items() if count > 1}
    print(
        "Generated {} with {} configured PV entries ({} unique EPICS channels)".format(
            OUTPUT, len(configured), len(counts)
        )
    )
    if raw_exclusion_count:
        print(
            "Applied {} exclusion rows from {}".format(
                raw_exclusion_count, os.path.relpath(EXCLUSION_SOURCE, ROOT)
            )
        )
    if duplicates:
        print("Repeated PV placements (monitored once, rendered in each graph):")
        for name, count in sorted(duplicates.items()):
            print("  {}x {}".format(count, name))


if __name__ == "__main__":
    main()
