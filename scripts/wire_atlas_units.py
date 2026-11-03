# -*- coding: utf-8 -*-
"""精确接线：按图号把 atlas 卡挂到具体的 subsection id。

WIRING[dirname][subsection_id] = [fig, ...]
卡片的 image 字段形如 "图7-3 心的位置"，按前缀图号定位卡 id。
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

WIRING = {
 "chapter-02-消化系统": {
   "sub-dig-01": ["2-1"],
   "sub-dig-02": ["2-2", "2-3"],
   "sub-dig-03": ["2-4", "2-5", "2-6"],
   "sub-dig-04": ["2-7", "2-9", "2-10"],
   "sub-dig-05": ["2-8", "2-11"],
   "sub-dig-06": ["2-12", "2-13", "2-14"],
   "sub-dig-07": ["2-15"],
   "sub-dig-08": ["2-16", "2-17"],
   "sub-dig-09": ["2-18", "2-19"],
   "sub-dig-10": ["2-20", "2-32"],
   "sub-dig-11": ["2-21", "2-24"],
   "sub-dig-12": ["2-23"],
   "sub-dig-13": ["2-22"],
   "sub-dig-14": ["2-25", "2-26"],
   "sub-dig-15": ["2-27", "2-28", "2-29", "2-30"],
   "sub-dig-16": ["2-31"],
   "sub-dig-17": ["2-33"],
 },
 "chapter-03-呼吸系统": {
   "sub-resp-01": ["3-1"],
   "sub-resp-02": ["3-2"],
   "sub-resp-03": ["3-3", "3-4"],
   "sub-resp-04": ["3-5", "3-6", "3-7", "3-8", "3-9", "3-10", "3-11"],
   "sub-resp-05": ["3-12", "3-13", "3-14"],
   "sub-resp-06": ["3-15"],
   "sub-resp-07": ["3-16", "3-17"],
   "sub-resp-08": ["3-16"],
   "sub-resp-09": ["3-18", "3-19"],
   "sub-resp-10": ["3-20", "3-21"],
   "sub-resp-11": ["3-22"],
   "sub-resp-12": ["3-23"],
   "sub-resp-13": ["3-24", "3-25", "3-26", "3-27"],
 },
 "chapter-04-循环系统": {
   "sub-circ-01": ["7-1", "7-2"],
   "sub-circ-02": ["7-3", "7-4", "7-5"],
   "sub-circ-03": ["7-6", "7-7", "7-8", "7-9", "7-12", "7-13"],
   "sub-circ-04": ["7-16", "7-17"],
   "sub-circ-05": ["7-18", "7-20", "7-21"],
   "sub-circ-06": ["7-22", "7-23"],
   "sub-circ-07": ["7-24", "7-26", "7-27"],
   "sub-circ-08": ["7-28", "7-29", "7-30", "7-31", "7-34"],
   "sub-circ-09": ["7-36", "7-38", "7-40", "7-45", "7-49"],
   "sub-circ-10": ["7-50", "7-52", "7-56"],
   "sub-circ-11": ["7-58", "7-60"],
   "sub-circ-12": ["7-62", "7-63"],
   "sub-circ-13": ["7-65", "7-66", "7-67", "7-68", "7-69"],
   "sub-circ-14": ["7-70"],
 },
 "chapter-05-泌尿生殖系统": {
   "sub-urog-01": ["4-1"],
   "sub-urog-02": ["4-2", "4-4", "4-5"],
   "sub-urog-03": ["4-6", "4-7", "4-8", "4-10"],
   "sub-urog-04": ["4-11", "4-12", "4-13"],
   "sub-urog-05": ["4-14", "4-16"],
   "sub-urog-06": ["4-17"],
   "sub-urog-07": ["5-1", "5-2", "5-3"],
   "sub-urog-08": ["5-4", "5-5"],
   "sub-urog-09": ["5-6", "5-7", "5-8", "5-9"],
   "sub-urog-10": ["5-10"],
   "sub-urog-11": ["5-11", "5-12", "5-16", "5-17"],
   "sub-urog-12": ["5-12"],
   "sub-urog-13": ["5-13"],
   "sub-urog-14": ["5-14"],
 },
 "chapter-06-神经系统": {
   "sub-nerv-01": ["9-1", "9-10"],
   "sub-nerv-02": ["9-2", "9-3", "9-4", "9-5", "9-7", "9-8", "9-9", "9-11"],
   "sub-nerv-03": ["9-12", "9-13"],
   "sub-nerv-04": ["9-14", "9-15", "9-16"],
   "sub-nerv-05": ["9-22", "9-23", "9-24", "9-25", "9-26", "9-29", "9-33", "9-37", "9-41"],
   "sub-nerv-06": ["9-51", "9-52", "9-54", "9-58"],
   "sub-nerv-07": ["9-64", "9-65", "9-67", "9-68"],
   "sub-nerv-08": ["9-70", "9-71", "9-72", "9-73", "9-80", "9-85", "9-86", "9-87"],
   "sub-nerv-09": ["9-75", "9-76", "9-77", "9-78", "9-79", "9-88"],
   "sub-nerv-10": ["9-104", "9-125"],
   "sub-nerv-11": ["9-105", "9-106", "9-107", "9-108", "9-109"],
   "sub-nerv-12": ["9-116", "9-117", "9-118", "9-119"],
   "sub-nerv-13": ["9-127", "9-131", "9-135", "9-137"],
   "sub-nerv-14": ["9-143", "9-144", "9-145"],
   "sub-nerv-15": ["9-147", "9-148"],
   "sub-nerv-16": ["9-153", "9-154"],
   "sub-nerv-17": ["9-155", "9-156", "9-157"],
   "sub-nerv-18": ["9-159", "9-160", "9-163"],
 },
 "chapter-07-感觉器": {
   "sub-sens-01": ["8-1", "8-2", "8-3", "8-4", "8-6", "8-7"],
   "sub-sens-02": ["8-5", "8-8"],
   "sub-sens-03": ["8-10", "8-12", "8-13", "8-14"],
   "sub-sens-04": ["8-16", "8-17", "8-19", "8-20", "8-21"],
   "sub-sens-05": ["8-22", "8-23", "8-24", "8-25"],
   "sub-sens-06": ["8-26"],
 },
 "chapter-08-内分泌系统": {
   "sub-endo-01": ["6-1", "6-6"],
   "sub-endo-02": ["6-3"],
   "sub-endo-03": ["6-4"],
   "sub-endo-04": ["6-5"],
   "sub-endo-05": ["6-2"],
   "sub-endo-07": ["6-7"],
 },
}

for dirname, mapping in WIRING.items():
    base = os.path.join(ROOT, "content", dirname)
    units_path = os.path.join(base, "units.json")
    atlas_path = os.path.join(base, "atlas", "atlas_cards.json")
    units = json.load(open(units_path, encoding="utf-8"))
    cards = json.load(open(atlas_path, encoding="utf-8"))

    # fig -> card id
    fig_to_id = {}
    for c in cards:
        img = c.get("image", "")
        # "图2-3 腭肌模式图" -> "2-3"
        rest = img.replace("图", "", 1).strip()
        fig = rest.split(" ", 1)[0]
        fig_to_id[fig] = c["id"]

    missing_figs = []
    count = 0
    for u in units.get("units", []):
        for s in u.get("subsections", []):
            figs = mapping.get(s["id"], [])
            ids = [fig_to_id[f] for f in figs if f in fig_to_id]
            for f in figs:
                if f not in fig_to_id:
                    missing_figs.append(f)
            if ids:
                s["atlas"] = ids
                count += len(ids)
    json.dump(units, open(units_path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    note = f"，缺 {missing_figs}" if missing_figs else ""
    print(f"{dirname}: 精确挂载 {count} 个{note}")
