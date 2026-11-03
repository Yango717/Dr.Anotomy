# -*- coding: utf-8 -*-
"""定向修复：按 '行首锚定' 提取被正文假匹配干扰的缺失图注。"""
import fitz, re, os, json

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "atlas_staging")
BASE = r"D:\NEW FOR COPETITION\系统解剖学 第十版(1)\系统解剖学 第十版"

# (pdf文件名, fig编号) 需要修复
TARGETS = [
    ("第九章 神经系统.pdf", "9-118"),
]

IDX_PATH = os.path.join(OUT, "index.json")
idx = json.load(open(IDX_PATH, encoding="utf-8"))

for pdf_name, fig in TARGETS:
    path = os.path.join(BASE, pdf_name)
    doc = fitz.open(path)
    prefix = {"第二章 消化系统.pdf":"c02","第三章 呼吸系统.pdf":"c03","第七章 脉管系统.pdf":"c07",
              "第四章 泌尿系统.pdf":"c04","第五章 生殖系统.pdf":"c05","第六章 内分泌系统.pdf":"c06",
              "第八章 感觉器.pdf":"c08","第九章 神经系统.pdf":"c09"}[pdf_name]
    found = False
    for pno in range(len(doc)):
        page = doc[pno]
        d = page.get_text("dict")
        for b in d.get("blocks", []):
            if b.get("type") != 0:
                continue
            for ln in b.get("lines", []):
                t = "".join(s["text"] for s in ln["spans"]).strip()
                if not re.match(rf"^图\s*{fig.replace('-', r'\s*[-—–]\s*')}\s*\S", t):
                    continue
                # 行首锚定命中
                title = re.sub(rf"^图\s*\S*\s*[-—–]\s*\S*\s*", "", t).strip()
                title = re.split(r"[\s　]+图\d+\s*[-—–]", title)[0].strip().strip("。")
                bbox = ln["bbox"]
                best = None
                for im in page.get_image_info(xrefs=True):
                    ib = im["bbox"]
                    if ib[3] <= bbox[1] + 5 and ib[3] >= bbox[1] - 300:
                        dist = abs((ib[0]+ib[2])/2 - (bbox[0]+bbox[2])/2)
                        w = ib[2]-ib[0]
                        if w < 40: continue
                        if best is None or dist < best[0] or (abs(dist-best[0])<1 and w>best[1]):
                            best = (dist, w, im)
                if not best:
                    continue
                im = best[2]
                xref = im["xref"]
                fn = f"{prefix}_{fig}.jpg"
                try:
                    pix = fitz.Pixmap(doc, xref)
                    if not (pix.colorspace and pix.colorspace.name == "DeviceRGB" and not pix.alpha):
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    pix.save(os.path.join(OUT, fn), jpg_quality=88)
                except Exception as e:
                    try:
                        clip = fitz.Rect(im["bbox"]) + (-6,-6,6,6)
                        pm = page.get_pixmap(clip=clip, matrix=fitz.Matrix(1.5,1.5))
                        pm.save(os.path.join(OUT, fn), jpg_quality=88)
                    except Exception as e2:
                        print(f"  !! {fig} 保存失败: {e2}")
                        continue
                # 写入索引（若已有同 fig 条目则替换）
                idx = [r for r in idx if not (r["pdf"]==pdf_name and r["fig"]==fig)]
                idx.append({"pdf": pdf_name, "page": pno+1, "fig": fig, "title": title,
                            "file": fn, "w": 0, "h": 0})
                print(f"  修复 {pdf_name} {fig} p{pno+1}: {title}")
                found = True
                break
            if found: break
        if found: break
    doc.close()

with open(IDX_PATH, "w", encoding="utf-8") as f:
    json.dump(idx, f, ensure_ascii=False, indent=1)
print("修复完成")
