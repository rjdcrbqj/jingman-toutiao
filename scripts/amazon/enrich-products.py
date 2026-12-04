"""Enrich verified Amazon US ranking ASINs from their public product pages."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sqlite3
import threading
import time
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
import requests

ASIN = re.compile(r"^[A-Z0-9]{10}$")
PRODUCT_PATH = re.compile(r"/(?:dp|gp/product)/([A-Z0-9]{10})(?:[/?]|$)")
FIELD = re.compile(r"^(?:date first available|(?:item )?package (?:dimensions|weight)|item weight|product dimensions|power source|batteries required|voltage|wattage|material|room type)$", re.I)
PRICE = re.compile(r"^\$\s*(\d[\d,]*(?:\.\d{2})?)$")
STAR = re.compile(r"^([0-5](?:\.\d+)?)\s+out of 5 stars?\b", re.I)
COUNT = re.compile(r"^\(?([\d,]+)(?:\s+(?:global\s+)?ratings?)?\)?$", re.I)
SOURCE = "Amazon 美国站商品详情页"
LOCAL = threading.local()
PACE = threading.Lock()
next_request = 0.0


def clean(value):
    return " ".join((value or "").translate(dict.fromkeys(map(ord, "\u200e\u200f\u202a\u202b\u202c\u202d\u202e"))).split())


def text(doc, selector):
    node = doc.select_one(selector)
    return clean(node.get_text(" ", strip=True)) if node else ""


def session():
    if not hasattr(LOCAL, "http"):
        LOCAL.http = requests.Session()
        LOCAL.http.headers.update({"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9"})
    return LOCAL.http


def reserve_request():
    global next_request
    with PACE:
        now = time.monotonic()
        start = max(now, next_request)
        next_request = start + 1 / 6
    time.sleep(max(0, start - now))


def matched(doc, requested, url):
    address = urlsplit(url)
    if address.hostname != "www.amazon.com":
        return False
    node = doc.select_one("input#ASIN")
    if node and ASIN.fullmatch(node.get("value", "")):
        return node["value"] == requested
    canonical = doc.select_one("link[rel=canonical]")
    verified = urlsplit(canonical.get("href", "")) if canonical else address
    match = PRODUCT_PATH.search(verified.path)
    return verified.hostname == "www.amazon.com" and bool(match and match[1] == requested)


def parse_page(doc, asin, url, stamp):
    title = text(doc, "#productTitle")
    if not title:
        return {"status": "Amazon 商品页无可读详情", "time": stamp}
    if not matched(doc, asin, url):
        return {"status": "ASIN 变体跳转", "time": stamp}

    fields = {}
    for node in doc.select("#prodDetails tr, #productOverview_feature_div tr, #productDetails_feature_div tr, #technicalSpecifications_feature_div tr, #detailBullets_feature_div li"):
        cells = node.find_all(["th", "td"], recursive=False)
        if len(cells) >= 2:
            raw_key, value = (clean(c.get_text(" ", strip=True)) for c in cells[:2])
        else:
            raw_key, _, value = clean(node.get_text(" ", strip=True)).partition(":")
        key = raw_key.rstrip(":").strip().lower()
        if FIELD.fullmatch(key) and value.strip():
            fields.setdefault(key, value.strip()[:300])

    offer = {}
    price = PRICE.fullmatch(text(doc, "#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen, #corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen"))
    stars = doc.select_one("#acrPopover")
    rating = STAR.search(clean(stars.get("title")) or clean(stars.get_text(" ", strip=True))) if stars else None
    count = COUNT.fullmatch(text(doc, "#acrCustomerReviewText"))
    if price:
        offer["price"] = price[1]
    if rating and float(rating[1]) <= 5:
        offer["rating"] = rating[1]
    if count:
        offer["count"] = count[1]

    shipper = text(doc, "#fulfillerInfoFeature_feature_div .offer-display-feature-text-message, #shippingInfoFeature_feature_div .offer-display-feature-text-message")
    merchant = text(doc, "#merchantInfoFeature_feature_div .offer-display-feature-text-message, #sellerProfileTriggerId")
    merchant_label = text(doc, "#merchantInfoFeature_feature_div .a-color-tertiary")
    if not shipper and re.fullmatch(r"Shipper\s*/\s*Seller", merchant_label, re.I):
        shipper = merchant
    if shipper and merchant:
        ship_amazon = bool(re.fullmatch(r"Amazon(?:\.com)?", shipper, re.I))
        sell_amazon = bool(re.fullmatch(r"Amazon(?:\.com)?", merchant, re.I))
        if ship_amazon:
            offer["fulfillment"] = "亚马逊自营" if sell_amazon else "FBA"
        elif shipper.casefold() == merchant.casefold() and not sell_amazon:
            offer["fulfillment"] = "FBM"

    image = doc.select_one("#landingImage")
    image_url = (image.get("data-old-hires") or image.get("src", "")) if image else ""
    if not re.fullmatch(r"(?:[a-z0-9-]+\.)*(?:ssl-images-amazon\.com|media-amazon\.com)", urlsplit(image_url).hostname or ""):
        image_url = ""
    return dict(status="匹配", time=stamp, title=title, image=image_url, offer=offer, fields=fields, sprite={}, bullets=[], source=SOURCE, schema_version=2)


def fetch_one(asin):
    stamp = datetime.now(timezone.utc).isoformat()
    reserve_request()
    try:
        response = session().get(f"https://www.amazon.com/dp/{asin}", timeout=(8, 15), stream=True)
        with response:
            if response.status_code != 200:
                return dict(status=f"Amazon HTTP {response.status_code}", time=stamp)
            doc = BeautifulSoup(response.content, "lxml")
            if doc.select_one('form[action*="validateCaptcha"], #captchacharacters'):
                return dict(status="Amazon 商品页要求验证", time=stamp)
            return parse_page(doc, asin, response.url, stamp)
    except requests.RequestException:
        return dict(status="Amazon 商品页连接失败", time=stamp)


def merge(current, extra):
    if not current or current.get("status") != "匹配":
        return extra
    if extra.get("status") != "匹配":
        return current
    return {**current, **extra, "fields": {**current.get("fields", {}), **extra.get("fields", {})},
            "offer": {**current.get("offer", {}), **extra.get("offer", {})},
            "sprite": current.get("sprite", {}), "bullets": current.get("bullets", [])}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--cache-only", action="store_true")
    parser.add_argument("--minutes", type=int, default=75)
    args = parser.parse_args()
    run = args.directory
    ranks = json.loads((run/"ranking.json").read_text(encoding="utf-8"))
    original = json.loads((run/"details.json").read_text(encoding="utf-8"))
    candidates = dict.fromkeys(r["asin"] for r in ranks["new"] + ranks["best"] if ASIN.fullmatch(r["asin"]))
    db = sqlite3.connect(args.cache)
    db.execute("CREATE TABLE IF NOT EXISTS products (asin TEXT PRIMARY KEY, checked REAL, payload TEXT)")
    result = dict(original)
    today = time.time()
    cached = {}
    last_checked = {}
    for asin, checked, payload in db.execute("SELECT asin, checked, payload FROM products"):
        if asin in candidates:
            data = json.loads(payload)
            if data.get("schema_version") == 2:
                last_checked[asin] = checked
            if data["status"] != "匹配" or checked < today - 20*3600:
                continue
            result[asin] = merge(original.get(asin), data)
            if data.get("schema_version") == 2:
                cached[asin] = data
    pending = [] if args.cache_only else list(set(candidates) - cached.keys())
    order = {asin:i for i,asin in enumerate(candidates)}
    pending.sort(key=lambda asin: (last_checked.get(asin, 0), order[asin]))
    if args.limit is not None:
        pending = pending[:args.limit]
    def save():
        part = run/"details.json.tmp"
        part.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
        part.replace(run/"details.json")
    deadline = time.monotonic() + args.minutes * 60
    counts = {}
    with ThreadPoolExecutor(max_workers=12) as pool:
        for offset in range(0,len(pending),24):
            if time.monotonic() >= deadline:
                break
            subset = pending[offset:offset+24]
            blocked = 0
            for asin, data in zip(subset,pool.map(fetch_one,subset)):
                status = data["status"]
                counts[status] = counts.get(status,0)+1
                result[asin] = merge(original.get(asin),data)
                if status == "匹配" or asin not in last_checked:
                    data["schema_version"] = 2
                    db.execute("INSERT OR REPLACE INTO products VALUES (?, ?, ?)",(asin,time.time(),json.dumps(data,ensure_ascii=False)))
                if status in ("Amazon HTTP 403","Amazon HTTP 429","Amazon HTTP 503","Amazon 商品页要求验证"):
                    blocked += 1
            db.commit()
            save()
            print(json.dumps(dict(checked=sum(counts.values()), matched=counts.get("匹配",0), cached=len(cached), target=len(candidates), statuses=counts),ensure_ascii=True),flush=True)
            if blocked > len(subset)//2:
                print("Amazon returned blocking or overload responses; stopping this pass.",flush=True)
                break
    save()
    db.close()


if __name__ == "__main__":
    main()

