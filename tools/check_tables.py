#!/usr/bin/env python3
"""复核固定 R 工况的 CSV，仅读取指定目录，不调用 JS 或求解器。

在项目目录运行 python3 tools/check_tables.py results/R [--json]。
检查公共采样、汇总与比较口径。原生事件和峰值依赖冻结的 RC2 数值参考，
120 Hz 表本身不能重建积分步之间的轨迹，亦不能证明实艇或连续真解的精度。
"""
import argparse
import csv
import json
import math
from pathlib import Path
import sys

SPEEDS = (2.60, 2.64, 2.80)
GRID = (480, 960, 1920, 3840, 7680, 15360)
RATE, DURATION = 120, 40
N = RATE * DURATION + 1
CH = "roll pitch height u minGap rate pitchRate w travel lift buoy ballast".split()
EVENTS = "firstDry recontact first confirmed".split()
PAIRS = list(zip(GRID, GRID[1:])) + [(GRID[0], h) for h in GRID[2:]]
COUNTS = {"C": 400, "Z": 400, "F": 400, "A": 4800}

# 来源为冻结 RC2 的 research/src/craft.js、study.js。在另一次 Node 执行中，
# 对每个 speed、H 调用 Study.run({case:'R', speed, H}, callback)，其他值
# 全用默认，包括 40 s、RK4、C=Z=F=10、A=120。callback 遍历原生步。
# 按 GRID 顺序，每项为首次 dry 的步号、首次回触的步号、首次 flight
# 持续 H 点时的起始步号、max(minGap) 和 max(height)，后两者单位 m。
# 三种测试的完整参考序列分别为无事件、仅离水后回触、仅离水后进入翼航。
# 均未越界。对其他条件或模型版本不可套用此参考。
REF = {
    2.60: [
        (None, None, None, -.0043694373746230265, -.0037900043104150383),
        (None, None, None, -.004369437285174872, -.0037900041826124807),
        (None, None, None, -.00436943731539395, -.0037900041785267073),
        (None, None, None, -.0043694373096936105, -.0037900041681013566),
        (None, None, None, -.0043694373089981685, -.003790004167781427),
        (None, None, None, -.004369437308696874, -.0037900041666672434),
    ],
    2.64: [
        (8890, 11310, None, .0023504724774001612, .005790941762254237),
        (17779, 22620, None, .002350472256011553, .005790941832455314),
        (35557, 45239, None, .002350472325024779, .005790941902803009),
        (71113, 90478, None, .0023504723206028335, .005790941909990558),
        (142225, 180956, None, .0023504723317946947, .0057909419177263445),
        (284449, 361912, None, .002350472331464388, .005790941919903017),
    ],
    2.80: [
        (7550, None, 8460, .10822940183507088, .11309457819507868),
        (15100, None, 16920, .1082294019121055, .11309458063422664),
        (30200, None, 33839, .10822940201974095, .11309458065021437),
        (60399, None, 67677, .10822940216682186, .11309458090043589),
        (120797, None, 135354, .10822940216735451, .11309458090060254),
        (241593, None, 270708, .10822940216741497, .113094580900839),
    ],
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def number(value, name):
    try:
        x = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{name} 应为数字，读到 {value!r}") from None
    require(math.isfinite(x), f"{name} 出现非有限数 {value}")
    return x


def boolean(value, name):
    require(value in ("true", "false"), f"{name} 布尔量不合法 {value!r}")
    return value == "true"


def check_numeric(row, key, expect, *, atol=1e-12, rtol=0):
    if expect is None:
        require(row[key] == "", f"{key} 应为空，读到 {row[key]!r}")
        return
    x = number(row[key], key)
    require(math.isclose(x, expect, rel_tol=rtol, abs_tol=atol),
            f"{key} 表中 {x!r}，复核 {expect!r}")


def records(file, columns):
    with file.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f, strict=True)
        names = reader.fieldnames or []
        require(len(names) == len(set(names)), f"{file.name} 有重复列")
        missing = set(columns) - set(names)
        require(not missing, f"{file.name} 缺少列 {sorted(missing)}")
        for row in reader:
            require(None not in row and None not in row.values(),
                    f"{file.name} 第 {reader.line_num} 行列数不符")
            yield row


def index(file, keys, columns, wanted):
    result = {}
    for row in records(file, keys + columns):
        key = tuple(number(row[k], k) for k in keys)
        require(key in wanted, f"{file.name} 多余工况 {key}")
        require(key not in result, f"{file.name} 工况重复 {key}")
        result[key] = row
    require(len(result) == len(wanted), f"{file.name} 缺少工况 {sorted(wanted-set(result))}")
    return result


def check_run(path, speed, h, row, stats):
    dry, wet, first, max_gap, max_height = REF[speed][GRID.index(h)]
    confirmed = first + h - 1 if first is not None else None
    for key, tick in zip(EVENTS, (dry, wet, first, confirmed)):
        check_numeric(row, key, None if tick is None else tick/h)
        stats["eventCells"] += 1
    for key, count in COUNTS.items():
        check_numeric(row, key, count, atol=0)
        stats["clockCells"] += 1
    # 根据参考的完整转换次序，末步若仍合格也计入该段。
    stop = DURATION*h+1
    dry_count = (stop if wet is None else wet)-dry if dry is not None else 0
    flight_count = stop-first if first is not None else 0
    edges = [name for name, tick in (("dry+", dry), ("dry-", wet), ("flight+", first)) if tick is not None]
    require(row["edgeSequence"] == " ".join(edges), "原生事件顺序不符")
    for key, count in (("rows", N), ("drySteps", dry_count), ("flightSteps", flight_count),
                       ("longest", flight_count), ("nEdges", len(edges))):
        check_numeric(row, key, count, atol=0)
    for key, count in (("dry_s", dry_count), ("qualifying_s", flight_count), ("maxBlock_s", flight_count)):
        check_numeric(row, key, count/h)
    check_numeric(row, "peakMinGap", max_gap)
    check_numeric(row, "peakHeight", max_height)
    require(not boolean(row["invalid"], "invalid"), "冻结参考未越界")
    data = {k: [] for k in CH}
    filename = path / "common" / f"{speed:.2f}_H{h}.csv"
    required = CH + ["t", "dry", "flight", "valid"]
    flight_samples = []
    for i, sample in enumerate(records(filename, required)):
        try:
            check_numeric(sample, "t", i/RATE)
            flags = {k: boolean(sample[k], k) for k in ("dry", "flight", "valid")}
            state = {k: number(v, k) for k, v in sample.items() if k not in flags}
            for k in CH:
                data[k].append(state[k])
            roll, pitch, y = abs(state["roll"]), abs(state["pitch"]), state["height"]
            gap = y - math.radians(.425*pitch + .14*roll)
            require(abs(gap-state["minGap"]) < 2e-14, "minGap 与四点几何不符")
            require(roll <= 20 and pitch <= 12 and flags["valid"], "越界或 valid 不符")
            is_dry = state["minGap"] > 0
            fly = is_dry and y > .06 and state["lift"] > .8*41.7*9.81 and roll < 20
            require(is_dry == flags["dry"] and fly == flags["flight"], "dry / flight 与瞬时条件不符")
            # 本组的冻结轨迹没有未列出的短暂切换。用整数步号投影到公共时标。
            tick = i * (h // RATE)
            require(is_dry == (dry is not None and tick >= dry and (wet is None or tick < wet)),
                    "dry 与冻结事件投影不符")
            require(fly == (first is not None and tick >= first), "flight 与冻结事件投影不符")
            require(state["buoy"] >= 0 and (not is_dry or state["buoy"] == 0), "接触与浮力不符")
            flight_samples.append(fly)
        except ValueError as exc:
            raise ValueError(f"{filename.name} 数据行 {i+1}，{exc}") from exc
    require(len(flight_samples) == N, f"{filename.name} 应有 {N} 个时刻，读到 {len(flight_samples)}")
    require(max(data["minGap"]) <= max_gap+1e-12 and max(data["height"]) <= max_height+1e-12,
            "120 Hz 峰值不应超出原生峰值")
    # 参考的末 5 s 内没有 flight 切换，因此 120 Hz 与各 H 的步末占比相等。
    tail = flight_samples[-5*RATE:]
    occupancy = sum(tail) / len(tail)
    check_numeric(row, "occupancy", occupancy)
    kind = "未形成翼航" if first is None else "持续翼航" if occupancy >= .9 else "末窗未稳定"
    require(row["type"] == kind, f"type 表中 {row['type']!r}，复核 {kind!r}")
    stats["samples"] += len(flight_samples)
    stats["runs"] += 1
    return data


def check_pair(a, b, ra, rb, pair, stats):
    bounds = {"roll": .2, "pitch": .2, "height": .001, "minGap": .001, "u": .005}
    ok = ra["type"] == rb["type"] and ra["invalid"] == rb["invalid"] == "false"
    rms_values = {}
    for k in CH:
        d = [abs(x-y) for x, y in zip(a[k], b[k])]
        peak = max(d)
        rms = math.sqrt(math.fsum(v*v for v in d) / N)
        rms_values[k] = rms
        when = d.index(peak) / RATE
        check_numeric(pair, k+"_max", peak, atol=1e-24, rtol=3e-12)
        check_numeric(pair, k+"_rms", rms, atol=1e-24, rtol=3e-12)
        check_numeric(pair, k+"_at", when)
        if k in bounds:
            ok = ok and peak <= bounds[k]
        stats["trajectoryCells"] += 3
    # 参考给出的瞬时切换在这些工况下仅为首次离水、回触、首次 flight。
    # 所有组均无 flight 结束事件，且无仅在细步之间出现的额外事件。
    edges = []
    for k in EVENTS:
        require((ra[k] == "") == (rb[k] == ""), f"{k} 事件单侧缺失")
        signed = (float(rb[k])-float(ra[k]))*1000 if ra[k] else None
        delta = abs(signed) if signed is not None else None
        check_numeric(pair, k+"_ms", delta, atol=1e-10)
        check_numeric(pair, k+"_signed_ms", signed, atol=1e-10)
        stats["signedDifferenceCells"] += 1
        if k != "confirmed" and delta is not None:
            edges.append(delta)
        ok = ok and (delta is None or delta <= 20)
        stats["eventDifferenceCells"] += 1
    check_numeric(pair, "edgeMax_ms", max(edges, default=None), atol=1e-10)
    ok = ok and ra["edgeSequence"] == rb["edgeSequence"] and max(edges, default=0) <= 20
    diff = abs(float(ra["occupancy"])-float(rb["occupancy"]))
    check_numeric(pair, "occupancy_diff", diff)
    ok = ok and diff <= .01
    require(boolean(pair["pass"], "pass") == ok, f"pass 与门槛不符，复核 {ok}")
    require(bool(pair["flags"]) != ok, "通过标志与错误提示不符")
    stats["pairs"] += 1
    return rms_values


def audit(path, stats, errors):
    wanted = {(s, h) for s in SPEEDS for h in GRID}
    wanted_pairs = {(s, h, nxt) for s in SPEEDS for h, nxt in PAIRS}
    stats_cols = "rows drySteps flightSteps longest nEdges edgeSequence dry_s qualifying_s maxBlock_s".split()
    run_cols = EVENTS + list(COUNTS) + ["invalid", "occupancy", "type", "peakMinGap", "peakHeight"]
    runs = index(path/"runs.csv", ["speed", "H"], run_cols + stats_cols, wanted)
    cols = [k+"_"+suffix for k in CH for suffix in ("max", "rms", "at", "order")]
    cols += [k+suffix for k in EVENTS for suffix in ("_ms", "_signed_ms")]
    cols += ["occupancy_diff", "pass", "flags", "comparison", "edgeMax_ms"]
    pairs = index(path/"pairs.csv", ["speed", "H", "next"], cols, wanted_pairs)
    expected_files = {f"{s:.2f}_H{h}.csv" for s, h in wanted}
    files = {p.name for p in (path/"common").glob("*.csv")}
    require(files == expected_files, f"common 文件清单不符 {sorted(files ^ expected_files)}")
    for s in SPEEDS:
        series = {}
        for h in GRID:
            try:
                series[h] = check_run(path, s, h, runs[s,h], stats)
            except (OSError, csv.Error, ValueError, OverflowError) as exc:
                errors.append(f"runs.csv {s:.2f} H{h}　{exc}")
        rms = {}
        for h, nxt in PAIRS:
            if h not in series or nxt not in series:
                stats["skippedPairs"] += 1
                continue
            try:
                p = pairs[s,h,nxt]
                expected = "adjacent" if nxt == 2*h else "base"
                require(p["comparison"] == expected, f"比较类型应为 {expected}")
                rms[h,nxt] = check_pair(series[h], series[nxt], runs[s,h], runs[s,nxt], p, stats)
            except (ValueError, OverflowError) as exc:
                errors.append(f"pairs.csv {s:.2f} H{h}→{nxt}　{exc}")
        # 表观阶只对应连续三档。最后一对、非相邻对和过小的差应留空。
        for (h, nxt), left in rms.items():
            has_triple = nxt == 2*h and nxt < GRID[-1]
            right = rms.get((nxt, 2*nxt))
            if has_triple and right is None:
                continue
            try:
                for k in CH:
                    order = None
                    if has_triple and min(left[k], right[k]) > 1e-12:
                        order = math.log2(left[k]/right[k])
                    check_numeric(pairs[s,h,nxt], k+"_order", order, atol=2e-11)
                    stats["orderCells"] += 1
            except ValueError as exc:
                errors.append(f"pairs.csv {s:.2f} H{h}→{nxt}　{exc}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, nargs="?", default=Path("results/R"))
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    stats = dict(runs=0, samples=0, clockCells=0, eventCells=0, pairs=0, trajectoryCells=0,
                 eventDifferenceCells=0, signedDifferenceCells=0, orderCells=0, skippedPairs=0)
    errors = []
    try:
        audit(args.directory, stats, errors)
    except (OSError, csv.Error, ValueError, OverflowError) as exc:
        errors.append(str(exc))
    report = {"pass": not errors, "checked": stats, "errors": errors, "physicalValidation": False}
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("FAIL" if errors else "PASS", "R CSV", " ".join(f"{k}={v}" for k,v in stats.items()),
              f"errors={len(errors)}")
        for e in errors:
            print(e, file=sys.stderr)
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
