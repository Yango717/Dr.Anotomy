# -*- coding: utf-8 -*-
"""从系统解剖学教材PDF提取插图与图注，按章节归档到 staging。

用法: python scripts/extract_atlas.py
输出: scripts/atlas_staging/<chapter>_<fig>.jpg + index.json
"""
import json, os, re, sys
import fitz  # PyMuPDF

BASE = r"D:\NEW FOR COPETITION\系统解剖学 第十版(1)\系统解剖学 第十版"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "atlas_staging")
os.makedirs(OUT, exist_ok=True)

# 章节 -> 内部编号(用于文件名前缀)
CHAPTERS = {
    "第一章 运动系统.pdf": "c01",
    "第二章 消化系统.pdf": "c02",
    "第三章 呼吸系统.pdf": "c03",
    "第四章 泌尿系统.pdf": "c04",
    "第五章 生殖系统.pdf": "c05",
    "第六章 内分泌系统.pdf": "c06",
    "第七章 脉管系统.pdf": "c07",
    "第八章 感觉器.pdf": "c08",
    "第九章 神经系统.pdf": "c09",
}

CAPTION_RE = re.compile(r"^图\s*(\d+)\s*[-—–]\s*(\d+)\s*(.*)$")
# 页眉/页脚/装饰性文本过滤
NOISE = re.compile(r"^(目录|前言|第一章|第二章|第三章|第四章|第五章|第六章|第七章|第八章|第九章|第\s*\d+\s*页|复习思考题|本章重点)")

def line_to_segments(line):
    """把一行拆成 (fig, title, x_center) 段，支持 '图2-25 A 图2-26 B' 多个图注。"""
    segs = []
    # 按出现位置分割
    matches = list(re.finditer(r"图\s*(\d+)\s*[-—–]\s*(\d+)\s*([^图]*?)(?=图\s*\d+\s*[-—–]|$)", line))
    # 用 spans 估计每段 x 中心
    for m in matches:
        fig = f"{m.group(1)}-{m.group(2)}"
        title = m.group(3).strip()
        segs.append({"fig": fig, "title": title})
    return segs

def extract_chapter(pdf_path, prefix):
    doc = fitz.open(pdf_path)
    results = []
    for pno in range(len(doc)):
        page = doc[pno]
        # 1) 按行(span级)抓图注 —— 支持一行多个图注
        captions = []
        d = page.get_text("dict")
        for block in d.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                line_text = "".join(s.get("text", "") for s in spans).strip()
                if not line_text or NOISE.search(line_text):
                    continue
                # 该行内所有图注匹配。
                # 注意：标题段不能用 [^图]* 排除"图"字——标题常以"模式图/示意图"结尾。
                # 用 .*? + 前瞻到下一个图注或行尾。
                ms = list(re.finditer(r"图\s*(\d+)\s*[-—–]\s*(\d+)\s*(.*?)(?=\s*图\s*\d+\s*[-—–]|$)", line_text))
                if not ms:
                    continue
                # 计算每个匹配段的 x 中心（按字符比例分摊行宽）
                total = len(line_text)
                x0 = line["bbox"][0]; x1 = line["bbox"][2]
                for m in ms:
                    start, end = m.start(), m.end()
                    cx = x0 + (x1 - x0) * ((start + end) / 2 / total)
                    captions.append({
                        "fig": f"{m.group(1)}-{m.group(2)}",
                        "title": m.group(3).strip(),
                        "bbox": (x0, line["bbox"][1], x1, line["bbox"][3]),
                        "cx": cx,
                    })
        if not captions:
            continue
        # 2) 图片信息
        img_infos = page.get_image_info(xrefs=True)
        for cap in captions:
            # 找 caption 上方的图片，取中心x最近、面积最大的一个
            best = None
            for im in img_infos:
                bbox = im["bbox"]
                if bbox[3] <= cap["bbox"][1] + 5 and bbox[3] >= cap["bbox"][1] - 250:
                    dist = abs((bbox[0] + bbox[2]) / 2 - cap.get("cx", (cap["bbox"][0] + cap["bbox"][2]) / 2))
                    w = bbox[2] - bbox[0]
                    if w < 40:
                        continue
                    if best is None or dist < best[0] or (abs(dist - best[0]) < 1 and w > best[1]):
                        best = (dist, w, im)
            if not best:
                continue
            im = best[2]
            bbox = im["bbox"]
            xref = im["xref"]
            fn = f"{prefix}_{cap['fig']}.jpg"
            try:
                pix = fitz.Pixmap(doc, xref)
                # 统一转 RGB：处理 CMYK/索引色/带 alpha 等无法直接存 JPEG 的情形
                if not (pix.colorspace and pix.colorspace.name == "DeviceRGB" and not pix.alpha):
                    pix = fitz.Pixmap(fitz.csRGB, pix)
                pix.save(os.path.join(OUT, fn), jpg_quality=88)
            except Exception:
                # 兜底：内联图/异常 xref -> 渲染页面该区域
                try:
                    clip = fitz.Rect(bbox)
                    clip = clip + (-6, -6, 6, 6)
                    pm = page.get_pixmap(clip=clip, matrix=fitz.Matrix(1.5, 1.5))
                    pm.save(os.path.join(OUT, fn), jpg_quality=88)
                except Exception as e2:
                    print(f"  ! 保存图片失败 {cap['fig']}: {e2}")
                    continue
            results.append({
                "pdf": os.path.basename(pdf_path),
                "page": pno + 1,
                "fig": cap["fig"],
                "title": cap["title"],
                "file": fn,
                "w": round(bbox[2] - bbox[0]),
                "h": round(bbox[3] - bbox[1]),
            })
    doc.close()
    return results

all_results = []
for fn, prefix in CHAPTERS.items():
    path = os.path.join(BASE, fn)
    if not os.path.exists(path):
        print(f"跳过(不存在): {fn}")
        continue
    print(f"处理 {fn} ...")
    res = extract_chapter(path, prefix)
    print(f"  提取 {len(res)} 张图")
    all_results.extend(res)

with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
    json.dump(all_results, f, ensure_ascii=False, indent=1)

print(f"\n共提取 {len(all_results)} 张图 -> {OUT}")
