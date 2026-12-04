"""Convert both source workbooks into one atomic D1 import."""
import argparse
from datetime import date, datetime, timezone
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from zipfile import ZipFile

import openpyxl


def workbook_data(path, board, category_top3=False, new_category_limit=3):
    release_top50 = category_top3 and board == "new" and new_category_limit == 50
    with ZipFile(path) as archive:
        if not release_top50 and not any(name.startswith("xl/media/") for name in archive.namelist()):
            raise ValueError(f"{path.name} has no embedded pictures")
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        rows = workbook.worksheets[0].iter_rows(min_row=4, values_only=True)
        columns = next(rows)[1:]
        if list(columns[:4]) != ["完整类目路径", "排名", "ASIN", "商品名称"]:
            raise ValueError(f"Incorrect workbook layout: {path.name}")
        products = []
        keys = set()
        for row in rows:
            if not any(value is not None for value in row[1:]):
                continue
            category, rank, asin, title = row[1:5]
            if not category or (not title and not release_top50) or type(rank) is not int or not re.fullmatch(r"[A-Z0-9]{10}", str(asin)):
                raise ValueError(f"Invalid product: {category!r}, {rank!r}, {asin!r}")
            key = (category, rank)
            # Multiple category IDs occasionally have the same display path.
            if "类目ID" in columns:
                key += (row[columns.index("类目ID") + 1],)
            if key in keys:
                raise ValueError(f"Duplicate rank: {key}")
            keys.add(key)
            products.append([value.isoformat() if isinstance(value, (date, datetime)) else value
                             for value in row[1:]])
        if category_top3:
            rank_limit = new_category_limit if board == "new" else 3
            category_column = columns.index("类目ID")
            source_column = columns.index("官网榜单")
            source_kind = r"(?:bestsellers|zgbs)" if board == "best" else r"(?:new-releases|zgnr)"
            for row in products:
                category = str(row[0]).split(" → ")
                node = str(row[category_column])
                source = urlsplit(str(row[source_column]))
                source_department = r"[a-z0-9-]+" if board == "new" else "home-garden"
                if (len(category) != 3 or category[0] != "Home & Kitchen" or not all(category)
                    or not 1 <= row[1] <= rank_limit or not node.isdecimal()
                    or source.scheme != "https" or source.hostname != "www.amazon.com"
                    or not re.search(rf"/{source_kind}/{source_department}/{node}(?:/|$)", source.path)):
                    raise ValueError(f"Expected Amazon third-level category and original ranks 1–{rank_limit}: {path.name}")
        if not category_top3 and board == "new" and sorted(row[1] for row in products) != list(range(1, 101)):
            raise ValueError("New Releases must contain ranks 1 through 100")
        if not products or (board == "best" and any(row[1] not in (1, 2, 3) for row in products)):
            raise ValueError(f"Incorrect rankings: {path.name}")
        packed = json.dumps({"columns": columns, "rows": products}, ensure_ascii=False,
                            separators=(",", ":"), allow_nan=False).encode()
        return len(products), gzip.compress(packed, compresslevel=5, mtime=0)
    finally:
        workbook.close()


def sql_string(value):
    return "'" + value.replace("'", "''") + "'"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--best", type=Path, required=True)
    parser.add_argument("--new", type=Path, required=True)
    parser.add_argument("--day", type=date.fromisoformat, required=True)
    parser.add_argument("--issues", type=int, default=0)
    parser.add_argument("--category-top3", action="store_true")
    parser.add_argument("--new-category-limit", type=int, choices=(3, 50), default=3)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    assets = {}
    counts = {}
    for board in ("best", "new"):
        path = getattr(args, board)
        counts[board], assets[f"{board}.json"] = workbook_data(path, board, args.category_top3, args.new_category_limit)
        assets[f"{board}.xlsx"] = path.read_bytes()
    digest = sha256(str(args.day).encode())
    for asset in assets.values():
        digest.update(asset)
    snapshot = digest.hexdigest()[:24]
    names = [sql_string(value) for value in (snapshot, str(args.day), datetime.now(timezone.utc).isoformat())]
    names += [str(counts["best"]), str(counts["new"]), str(args.issues)]
    names += [sql_string(args.best.name), sql_string(args.new.name)]
    with args.output.open("w", encoding="utf-8") as output:
        output.write("INSERT OR IGNORE INTO amazon_rankings_snapshots VALUES (" + ",".join(names) + ");\n")
        for name, data in assets.items():
            # D1 limits each SQL statement to 100 KB.
            width = 40_000
            for part, offset in enumerate(range(0, len(data), width)):
                chunk = data[offset:offset + width].hex()
                output.write(f"INSERT OR IGNORE INTO amazon_rankings_parts VALUES "
                             f"('{snapshot}','{name}',{part},X'{chunk}');\n")
    print(json.dumps({"id": snapshot, "day": str(args.day), "counts": counts, "issues": args.issues,
                      "sizes": {name: len(value) for name, value in assets.items()}}))


if __name__ == "__main__":
    main()
