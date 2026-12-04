"""Build the next two picture-embedded workbooks from ego's ranking evidence."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from io import BytesIO
import json
import posixpath
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import urlopen
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import openpyxl
from PIL import Image
import xlsxwriter

BEIJING = timezone(timedelta(hours=8))
IMAGE = "主图来源链接"
PACKAGE_SOURCE = "包装数据来源"
PACKAGE_WEIGHT = "整件包装重量（磅）"
LEGACY_PACKAGE_WEIGHT = "实际包装重（磅）"
SPRITE_STATUS = "卖家精灵读数状态"
DATE = "上架日期（见核对状态）"
DATE_SOURCE = "上架日期核对状态"
STATUS = "详情页补充字段"
REVIEW = "详情核对时间（北京时间）"
METRICS = {
    "品牌": "卖家精灵品牌", "卖家": "卖家精灵卖家", "配送": "配送方式（插件）",
    "近30天销量(父体)": "父体近30天销量（插件估算）",
    "近30天销量(子体)": "子体近30天购买量提示",
    "销售额": "近30天销售额（插件估算，美元）",
    "均价": "均价（插件，美元）", "FBA费用": "FBA费用（插件，美元）",
    "毛利率": "毛利率（插件估算）", "变体数": "变体数（插件）",
    "全部流量词": "全部流量词（插件）", "搜索推荐词": "搜索推荐词（插件）",
    "自然搜索词": "自然搜索词（插件）", "广告流量词": "广告流量词（插件）",
}
SHEET_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RICH_NS = "{http://schemas.microsoft.com/office/spreadsheetml/2017/richdata}"
OFFICE_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def number(value):
    match = re.match(r"\s*\$?([0-9][0-9,]*(?:\.\d+)?)", str(value or ""))
    if not match:
        return None
    value = float(match[1].replace(",", ""))
    return int(value) if value.is_integer() else value


def dimensions(value):
    match = re.match(r'\s*([\d.]+)\s*["′]?\s*[DWLH]?\s*[x×]\s*([\d.]+)\s*["′]?\s*[DWLH]?\s*[x×]\s*([\d.]+)\s*(?:in|英寸|"|cm|厘米)', value or "", re.I)
    if not match:
        return None
    values = tuple(float(value) for value in match.groups())
    if not all(values):
        return None
    scale = 2.54 if re.search(r"cm|厘米", match[0]) else 1
    return tuple(round(value / scale, 4) for value in values)


def weight(value):
    match = re.match(r"\s*([\d.,]+)\s*(pounds?|lbs?\.?|磅|ounces?|oz\.?|盎司|kg|千克|kilograms?|g\b|grams?|克)", value or "", re.I)
    if not match:
        return None
    unit = match[2].lower().strip(".")
    scale = 16 if unit in {"ounce", "ounces", "oz", "盎司"} else (
        0.45359237 if unit in {"kg", "kilogram", "kilograms", "千克"} else
        453.59237 if unit in {"g", "gram", "grams", "克"} else 1)
    return round(float(match[1].replace(",", "")) / scale, 5)


def first_date(value):
    for layout, length in (("%Y-%m-%d", 10), ("%B %d, %Y", None), ("%b %d, %Y", None)):
        try:
            return datetime.strptime(value[:length], layout).date().isoformat()
        except (ValueError, TypeError):
            continue
    return None


def photo_key(url):
    path = urlsplit(url).path
    match = re.search(r"/images/I/([^/.]+)", path)
    return match[1] if match else sha256(url.encode()).hexdigest()


def embedded_photos(archive):
    if "xl/richData/richValueRel.xml" not in archive.namelist():
        return {}
    def xml(name):
        return ET.fromstring(archive.read(name))
    metadata = xml("xl/metadata.xml").find(f"{SHEET_NS}valueMetadata")
    values = xml("xl/richData/rdrichvalue.xml")
    relationships = xml("xl/richData/richValueRel.xml")
    targets = {item.attrib["Id"]: item.attrib["Target"] for item in xml("xl/richData/_rels/richValueRel.xml.rels")}
    result = {}
    sheet = archive.read("xl/worksheets/sheet1.xml")
    for cell, reference in re.findall(rb'<c r="A(\d+)"[^>]*\bvm="(\d+)"', sheet):
        index = int(metadata[int(reference) - 1][0].attrib["v"])
        link = relationships[int(values[index].find(f"{RICH_NS}v").text)].attrib[f"{OFFICE_NS}id"]
        result[int(cell)] = posixpath.normpath(posixpath.join("xl/richData", targets[link]))
    return result


def cache_image(path, content):
    with Image.open(BytesIO(content)) as source:
        photo = source.convert("RGB")
        photo.thumbnail((144, 118), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (144, 118), "white")
        canvas.paste(photo, ((144 - photo.width) // 2, (118 - photo.height) // 2))
        canvas.save(path, quality=84, optimize=True)


def read_previous(paths, images=None, category_top3=False):
    prior = {}
    headers = None
    board_counts = {}
    for board, file in paths.items():
        workbook = openpyxl.load_workbook(file, read_only=True, data_only=True)
        try:
            rows = workbook.worksheets[0].iter_rows(min_row=4, values_only=True)
            headers = list(next(rows))
            with ZipFile(file) as archive:
                embedded = embedded_photos(archive) if images else {}
                board_rows = []
                for index, row in enumerate(rows, start=5):
                    row = dict(zip(headers, row))
                    asin = row.get("ASIN")
                    if not asin:
                        continue
                    board_rows.append(row)
                    entry = prior.setdefault(asin, {})
                    for key, value in row.items():
                        if value not in (None, ""):
                            entry.setdefault(key, value)
                    url = row.get(IMAGE)
                    if url and index in embedded:
                        cache = images / (photo_key(url) + ".jpg")
                        if not cache.is_file():
                            cache_image(cache, archive.read(embedded[index]))
                if category_top3:
                    board_rows = [row for row in board_rows if len(str(row.get("完整类目路径") or "").split(" → ")) == 3]
                board_counts[board] = len(board_rows)
                if board == "best":
                    board_counts["nodes"] = len({row.get("类目ID") for row in board_rows})
        finally:
            workbook.close()
    return headers, prior, board_counts


def check_cache(prior):
    def timestamp(value):
        try:
            if not value:
                return 0
            return int(datetime.fromisoformat(str(value)).replace(tzinfo=BEIJING).timestamp() * 1000)
        except ValueError:
            return 0
    result = {}
    for asin, row in prior.items():
        stamp = timestamp(row.get(REVIEW))
        complete = row.get(DATE) and all(row.get(key) for key in ("包装边1（英寸）", "包装边2（英寸）", "包装边3（英寸）")) and (row.get(PACKAGE_WEIGHT) or row.get(LEGACY_PACKAGE_WEIGHT))
        result[asin] = {"checked": stamp, "complete": stamp if complete else 0}
    return result


def with_detail(row, info):
    if not info:
        return row
    state = info.get("status")
    row[REVIEW] = datetime.fromisoformat(info["time"]).astimezone(BEIJING).isoformat(timespec="seconds")[:19]
    if state != "匹配":
        row[STATUS] = state + (" · 沿用同 ASIN 历史资料" if row.get(DATE) or row.get(PACKAGE_SOURCE) else "")
        return row
    official, sprite = info["fields"], info["sprite"]
    row[STATUS] = "Amazon 官网同 ASIN 已核对" + (" · 卖家精灵面板已读取" if sprite else " · 本次未读到卖家精灵面板")

    def choose(names, label, parse):
        for name in names:
            raw = official.get(name, "")
            value = parse(raw)
            if value is not None:
                return value, "Amazon 官网 · " + name, raw
        raw = sprite.get(label, "")
        value = parse(raw)
        return value, "卖家精灵 · " + label if value is not None else "", raw

    date, source, _ = choose(["date first available"], "上架时间", first_date)
    if date:
        row[DATE], row[DATE_SOURCE] = date, source
    elif not row.get(DATE):
        row[DATE_SOURCE] = "同 ASIN 已核对，本次两处均未读到日期"
    package_dims, dims_source, _ = choose(["package dimensions", "item package dimensions"], "包装尺寸", dimensions)
    package_weight, weight_source, _ = choose(["package weight", "item package weight"], "包装重量", weight)
    previous_source = row.get(PACKAGE_SOURCE)
    dimension_keys = ["包装边1（英寸）", "包装边2（英寸）", "包装边3（英寸）"]
    if package_dims:
        row.update(zip(dimension_keys, sorted(package_dims, reverse=True)))
    if package_weight is not None:
        row[PACKAGE_WEIGHT] = package_weight
        if LEGACY_PACKAGE_WEIGHT in row:
            row[LEGACY_PACKAGE_WEIGHT] = package_weight
    if dims_source or weight_source:
        sources = [source for source in (dims_source, weight_source) if source]
        if previous_source and (not dims_source or not weight_source):
            sources.append("其余沿用历史资料 · " + str(previous_source))
        row[PACKAGE_SOURCE] = "；".join(sources)[:420]

    item_dims, item_source, raw = choose(["product dimensions", "item dimensions l x w x h", "item dimensions d x w x h"], "商品尺寸", dimensions)
    if item_dims:
        row.update(zip(["商品尺寸边1（英寸）", "商品尺寸边2（英寸）", "商品尺寸边3（英寸）"], item_dims))
        row["商品尺寸原值"] = raw + " · " + item_source
    item_weight, item_source, raw = choose(["item weight"], "商品重量", weight)
    if item_weight is not None:
        row["商品重量（磅）"], row["商品重量原值"] = item_weight, raw + " · " + item_source

    specs = [row.get(key) for key in dimension_keys]
    pounds = row.get(PACKAGE_WEIGHT) or row.get(LEGACY_PACKAGE_WEIGHT)
    if all(isinstance(edge, (int, float)) and edge > 0 for edge in specs) and isinstance(pounds, (int, float)) and pounds > 0:
        long, middle, short = sorted(specs, reverse=True)
        volumetric = long * middle * short / 139
        if long <= 15 and middle <= 12 and short <= .75 and pounds <= 1:
            row["FBA尺寸档位"], row["尺寸门槛"] = "小号标准", "通过"
        elif long <= 18 and middle <= 14 and short <= 8 and max(pounds, volumetric) <= 20:
            row["FBA尺寸档位"], row["尺寸门槛"] = "大号标准", "通过"
        else:
            row["FBA尺寸档位"], row["尺寸门槛"] = "超出大号标准", "超限"
    for key, label in METRICS.items():
        if key not in sprite:
            continue
        raw = sprite[key]
        if key in {"品牌", "卖家", "配送", "近30天销量(子体)"}:
            value = raw
        elif key == "毛利率":
            percentage = number(raw)
            value = percentage / 100 if percentage is not None else None
        else:
            value = number(raw)
        if value is not None:
            row[label] = value
    delivery = info.get("offer", {}).get("fulfillment")
    if delivery:
        row["配送方式（插件）"] = delivery
        row["配送方式来源"] = "Amazon 美国站商品详情页的发货方与销售方"
    elif sprite.get("配送"):
        row["配送方式来源"] = "卖家精灵商品详情页"
    if sprite:
        row["卖家精灵指标来源"] = "卖家精灵商品页面板（同 ASIN）"
        row[SPRITE_STATUS] = "本次读取到面板字段，历史字段保留原有值"
    power = official.get("power source", "")
    if re.search(r"battery|corded|electric|usb", power, re.I):
        row["带电初筛"] = "明确带电"
    if re.search(r"\bmagnets?\b|magnetic", " ".join(info.get("bullets", [])), re.I):
        row["带磁初筛"] = "有线索"
    return row


def workbook(path, headers, rows, images, title, day, issues=None, report_missing=False):
    with xlsxwriter.Workbook(path, {"strings_to_formulas": False, "strings_to_urls": False}) as output:
        sheet = output.add_worksheet("排行榜")
        banner = output.add_format({"font_name": "微软雅黑", "bold": True, "font_color": "white", "bg_color": "#18345B", "font_size": 16})
        wrap = output.add_format({"font_name": "微软雅黑", "text_wrap": True, "valign": "vcenter"})
        sheet.merge_range(0, 0, 0, min(11, len(headers) - 1), title, banner)
        sheet.write(1, 0, f"{day} · 北京时间 · {len(rows):,} 条 · 默认显示全部")
        sheet.write(2, 0, "榜单来自 Amazon 美国站。详情和包装来源请看各字段状态列。")
        sheet.freeze_panes(4, 1)
        sheet.set_column(0, 0, 16)
        sheet.set_column(1, len(headers) - 1, 21)
        sheet.set_column(1, 1, 38, wrap)
        sheet.set_column(4, 4, 60, wrap)
        sheet.add_table(3, 0, 3 + len(rows), len(headers) - 1,
                        {"columns": [{"header": header} for header in headers], "style": "Table Style Medium 2"})
        for index, row in enumerate(rows, start=4):
            sheet.set_row(index, 58)
            for column, key in enumerate(headers):
                value = row.get(key)
                if column == 0 or value is None:
                    continue
                if isinstance(value, (datetime,)):
                    value = value.date().isoformat() if key == DATE else value.isoformat()
                if isinstance(value, str) and value.startswith("https://") and len(value) <= 2079:
                    sheet.write_url(index, column, value)
                else:
                    sheet.write(index, column, value)
            picture = images.get(row.get(IMAGE))
            if picture:
                sheet.embed_image(index, 0, str(picture), {"description": row["商品名称"] or row["ASIN"]})
        if issues:
            coverage = output.add_worksheet("类目复核")
            coverage.set_column("A:A", 20)
            coverage.set_column("B:B", 25)
            coverage.set_column("C:C", 58)
            coverage.set_column("D:D", 65)
            coverage.freeze_panes(1, 0)
            coverage.add_table(0, 0, len(issues), 3, {"columns": [{"header": header} for header in
                ("Amazon 类目 ID", "待核实的官网名次", "复核原因", "官网新品榜")]})
            for index, (node, issue) in enumerate(issues.items(), start=1):
                coverage.write_string(index, 0, node)
                coverage.write_string(index, 1, ", ".join(map(str, issue.get("missingRanks", []))))
                coverage.write_string(index, 2, issue.get("reason") or "官网没有可核实的商品")
                coverage.write_url(index, 3, issue["source"])

        if report_missing:
            requested = ("美元价格", "评分（满分5）", "评价数", DATE, "FBA尺寸档位", "配送方式（插件）")
            missing = {}
            for row in rows:
                fields = [name for name in requested if row.get(name) in (None, "")]
                if fields:
                    missing.setdefault(row["ASIN"], (fields, row.get(STATUS), row["商品链接"]))
            if missing:
                review = output.add_worksheet("商品缺失字段")
                review.set_column("A:A", 18)
                review.set_column("B:B", 57)
                review.set_column("C:C", 76)
                review.set_column("D:D", 56)
                review.freeze_panes(1, 0)
                review.add_table(0, 0, len(missing), 3, {"columns": [{"header": label} for label in
                    ("ASIN", "本次仍缺字段", "详情核对状态", "Amazon 商品页")]})
                for index, (asin, (fields, status, url)) in enumerate(missing.items(), start=1):
                    review.write_row(index, 0, (asin, "、".join(fields), status or "本次未取得详情"))
                    review.write_url(index, 3, url)


def fetch_photos(rows, directory):
    urls = set(row[IMAGE] for row in rows if row.get(IMAGE))
    def get(url):
        host = urlsplit(url).hostname or ""
        if not re.search(r"(?:^|\.)(?:ssl-images-amazon\.com|media-amazon\.com)$", host):
            return url, None
        path = directory / (photo_key(url) + ".jpg")
        if not path.is_file():
            try:
                with urlopen(url, timeout=10) as response:
                    cache_image(path, response.read(2_000_000))
            except (OSError, ValueError):
                return url, None
        return url, path
    with ThreadPoolExecutor(max_workers=4) as executor:
        return dict(executor.map(get, urls))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--previous-best", type=Path, required=True)
    parser.add_argument("--previous-new", type=Path, required=True)
    parser.add_argument("--images", type=Path, required=True)
    parser.add_argument("--day", required=True)
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--category-top3", action="store_true")
    parser.add_argument("--new-category-limit", type=int, choices=(3, 50), default=3)
    args = parser.parse_args()
    args.images.mkdir(parents=True, exist_ok=True)
    headers, prior, counts = read_previous({"best": args.previous_best, "new": args.previous_new}, args.images, args.category_top3)
    if args.prepare:
        print(json.dumps({"previous": check_cache(prior), "previousBest": counts["best"], "previousNodes": counts["nodes"], "previousNew": counts["new"]}, separators=(",", ":")))
        return
    if REVIEW not in headers:
        headers.append(REVIEW)
    if "配送方式来源" not in headers:
        headers.append("配送方式来源")
    if "评分数据来源" not in headers:
        headers.append("评分数据来源")
    ranks = json.loads((args.directory / "ranking.json").read_text(encoding="utf-8"))
    raw = json.loads((args.directory / "details.json").read_text(encoding="utf-8"))
    verified = {asin: with_detail(dict(prior.get(asin, {})), info) for asin, info in raw.items()}
    boards = {}
    issues_file = args.directory / "new-issues.json"
    issues = json.loads(issues_file.read_text(encoding="utf-8")) if issues_file.is_file() else {}
    for key in ("best", "new"):
        rows = []
        for hit in ranks[key]:
            asin = hit["asin"]
            row = dict(verified.get(asin, prior.get(asin, {})))
            fetched = raw.get(asin, {})
            detail = fetched if fetched.get("status") == "匹配" else {}
            if asin not in raw and row.get(STATUS):
                row[STATUS] = str(row[STATUS]).split(" · 本次未复核")[0] + " · 本次未复核"
            elif asin not in raw:
                row[STATUS] = "仅榜单数据 · 详情待核对"
            title = hit.get("title")
            if not title and key == "new" and args.new_category_limit == 50:
                title = detail.get("title") or row.get("商品名称")
                if not title:
                    row[STATUS] = "官网榜单仅确认名次与 ASIN · 商品标题待核对"
            row.update({"完整类目路径": hit["path"], "排名": hit["rank"], "ASIN": asin,
                        "商品名称": title, "商品链接": hit["url"], "类目ID": hit["node"],
                        IMAGE: hit.get("image") or detail.get("image") or row.get(IMAGE), "官网榜单": hit["source"],
                        "采集时间（北京时间）": datetime.fromisoformat(hit["time"]).astimezone(BEIJING).isoformat(timespec="seconds")[:19]})
            offer = detail.get("offer", {})
            for field, column in (("price", "美元价格"), ("rating", "评分（满分5）"), ("count", "评价数")):
                card_value = number(hit.get(field))
                row[column] = card_value if card_value is not None else number(offer.get(field))
            plugin = detail.get("sprite", {})
            plugin_fields = []
            for field, column in (("评分", "评分（满分5）"), ("评分数", "评价数")):
                if row[column] is None:
                    value = number(plugin.get(field))
                    if value is not None:
                        row[column] = value
                        plugin_fields.append(field)
            row["评分数据来源"] = (
                "卖家精灵（同 ASIN）· " + "、".join(plugin_fields) if plugin_fields else None
            )
            rows.append(row)
        boards[key] = rows
    photos = fetch_photos(boards["best"] + boards["new"], args.images)
    for key, rows in boards.items():
        covered = sum(bool(photos.get(row.get(IMAGE))) for row in rows)
        is_top50 = args.category_top3 and key == "new" and args.new_category_limit == 50
        with_image = sum(bool(row.get(IMAGE)) for row in rows) if is_top50 else len(rows)
        if covered < with_image * .95 and not is_top50:
            raise ValueError(f"{key}: only {covered}/{len(rows)} workbook images are available")
        sheet = "家居全层级畅销榜" if key == "best" else "家居新品榜前100"
        if args.category_top3:
            sheet = "家居三级类目畅销榜" if key == "best" else "家居三级类目新品榜"
        path = args.directory / f"Amazon美国站{sheet}_{args.day}.xlsx"
        workbook(path, headers, rows, photos, "Amazon 美国站 " + sheet + (" TOP50" if is_top50 else ""), args.day,
                 issues=issues if is_top50 else None, report_missing=is_top50)
        print(json.dumps({"file": str(path), "rows": len(rows), "images": covered}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
