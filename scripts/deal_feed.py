"""Provider-neutral live deal feed. Run on an always-on HTTPS host, not GitHub Pages.

The upstream authorized service must normalize permitted product data to the
documented schema. Only short-lived snapshots are held in memory.
"""
import json
import math
import os
import re
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

MAX_AGE = timedelta(hours=1)
REFRESH_SECONDS = 30 * 60
ASIN = re.compile(r"^[A-Z0-9]{10}$")
VALID_CATEGORIES = {"Home", "Kitchen"}
BASELINES = {"30-day median", "90-day median"}

def utcnow():
    return datetime.now(timezone.utc)

def timestamp(value):
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc) if dt.tzinfo else None
    except (AttributeError, ValueError, OverflowError):
        return None

def number(value):
    return type(value) in (int, float) and math.isfinite(value)

def money(value):
    return number(value) and 0 < value <= 100000

def https(value):
    if not isinstance(value, str):
        return False
    try:
        url = urlsplit(value)
        return url.scheme == "https" and bool(url.hostname) and not url.username and not url.password
    except ValueError:
        return False

def normalize(raw, now):
    if not isinstance(raw, dict):
        return None
    asin, title, category = raw.get("asin"), raw.get("title"), raw.get("category")
    if not isinstance(asin, str) or not ASIN.fullmatch(asin):
        return None
    if not isinstance(title, str) or not title.strip() or len(title) > 200:
        return None
    if not isinstance(category, str) or category not in VALID_CATEGORIES or raw.get("in_stock") is not True:
        return None
    if raw.get("currency") != "USD":
        return None
    price, reference = raw.get("price"), raw.get("reference_price")
    basis = raw.get("reference_basis")
    if not money(price) or not money(reference) or price >= reference or not isinstance(basis, str) or basis not in BASELINES:
        return None
    discount = (reference - price) / reference
    if discount + 1e-10 < 0.10:
        return None
    checked = timestamp(raw.get("checked_at"))
    if checked is None or checked > now + timedelta(minutes=1) or now - checked >= MAX_AGE:
        return None
    expires = checked + MAX_AGE
    supplied_expiry = raw.get("expires_at")
    if supplied_expiry is not None:
        provider_expiry = timestamp(supplied_expiry)
        if provider_expiry is None:
            return None
        expires = min(expires, provider_expiry)
    if expires <= now:
        return None
    # An authorized data source may supply a demand estimate in units/month.
    demand = raw.get("monthly_demand")
    demand_score = min(1, math.log10(1+max(0,demand))/5) if number(demand) else 0
    # Discount is dominant; demand is optional and never invented.
    score = 0.8 * discount + 0.2 * demand_score
    deal = {"asin":asin, "title":title.strip(), "category":category, "currency":"USD",
            "price":round(price,2), "reference_price":round(reference,2),
            "reference_basis":basis, "in_stock":True, "checked_at":checked.isoformat(),
            "expires_at":expires.isoformat()}
    # Only include an explicitly authorized display URL, never download/store it.
    if raw.get("image_display_authorized") is True and https(raw.get("image_url")):
        deal["image_url"] = raw["image_url"]
    return score, deal

def normalize_trending(raw, now):
    """Accept only a commercially usable, verified product trend, not scraped post metrics."""
    if not isinstance(raw, dict):
        return None
    trend = raw.get("trend")
    if not isinstance(trend, dict) or trend.get("commercial_use_authorized") is not True or trend.get("exact_asin_match") is not True:
        return None
    observed = timestamp(trend.get("observed_at"))
    strength = trend.get("product_rank")
    if observed is None or observed > now + timedelta(minutes=1) or now - observed > timedelta(hours=24):
        return None
    if type(strength) is not int or strength < 1 or strength > 100000:
        return None
    # Historical list prices and discounts are NOT required for trending picks.
    asin, title, category = raw.get("asin"), raw.get("title"), raw.get("category")
    if not isinstance(asin, str) or not ASIN.fullmatch(asin):
        return None
    if not isinstance(title, str) or not title.strip() or len(title) > 200:
        return None
    if not isinstance(category, str) or category not in VALID_CATEGORIES or raw.get("in_stock") is not True:
        return None
    if raw.get("currency") != "USD" or not money(raw.get("price")):
        return None
    checked = timestamp(raw.get("checked_at"))
    if checked is None or checked > now + timedelta(minutes=1) or now - checked >= MAX_AGE:
        return None
    expires = min(checked + MAX_AGE, observed + timedelta(hours=24))
    if raw.get("expires_at") is not None:
        supplied = timestamp(raw.get("expires_at"))
        if supplied is None:
            return None
        expires = min(expires, supplied)
    if expires <= now:
        return None
    deal = {"asin":asin,"title":title.strip(),"category":category,"currency":"USD",
            "price":round(raw["price"],2),"in_stock":True,
            "checked_at":checked.isoformat(),"expires_at":expires.isoformat(),
            "kind":"trending"}
    if raw.get("image_display_authorized") is True and https(raw.get("image_url")):
        deal["image_url"]=raw["image_url"]
    return strength, deal

def rank_trends(items, now=None):
    now = now or utcnow()
    by_asin = {}
    for raw in items:
        result = normalize_trending(raw, now)
        if result:
            rank_number, deal = result
            asin = deal["asin"]
            if asin not in by_asin or rank_number < by_asin[asin][0]:
                by_asin[asin] = (rank_number,deal)
    return [deal for _,deal in sorted(by_asin.values(),key=lambda pair:(pair[0],pair[1]["asin"]))[:10]]

def rank(items, now=None):
    now = now or utcnow()
    best = {}
    for raw in items:
        result = normalize(raw, now)
        if result:
            score, deal = result
            key = deal["asin"]
            if key not in best or score > best[key][0]:
                best[key] = (score, deal)
    return [deal for _,deal in sorted(best.values(), key=lambda pair:(-pair[0],pair[1]["asin"]))[:10]]

def load_source():
    url = os.environ.get("AUTHORIZED_DEALS_FEED", "")
    if not https(url):
        raise RuntimeError("Set an authorized HTTPS source endpoint.")
    headers = {"Accept":"application/json", "User-Agent":"FindDeals4You/1"}
    token = os.environ.get("AUTHORIZED_DEALS_TOKEN")
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request,timeout=15) as response:
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("Source response too large.")
    payload = json.loads(raw)
    if not isinstance(payload,dict) or not isinstance(payload.get("products"),list):
        raise ValueError("Feed must contain a products list.")
    return payload["products"]

class Cache:
    def __init__(self):
        self.lock=threading.Lock()
        self.data=[]
        self.trending=[]
        self.healthy=False
    def update(self):
        try:
            source=load_source()
            trending=rank_trends(source)
            ranked=rank(source)
        except Exception:
            # No source credentials, URLs, or response data in logs.
            print("Source refresh failed; previously verified items will expire.",flush=True)
            return
        with self.lock:
            self.data=ranked
            self.trending=trending
            self.healthy=True
        print(f"Source refresh complete: {len(trending)} trending products, {len(ranked)} qualifying deals.",flush=True)
    def current(self):
        now=utcnow()
        with self.lock:
            return (self.healthy, [d for d in self.data if timestamp(d["expires_at"])>now],
                    [d for d in self.trending if timestamp(d["expires_at"])>now])

cache=Cache()
def refresh_loop():
    while True:
        cache.update()
        time.sleep(REFRESH_SECONDS)

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in ("/deals.json","/health"):
            self.send_error(404)
            return
        healthy, items, trending=cache.current()
        if self.path=="/health":
            status=200 if healthy else 503
            payload={"configured":bool(os.environ.get("AUTHORIZED_DEALS_FEED")),"source_loaded":healthy,"active_deals":len(items),"trending_products":len(trending)}
        else:
            status=200 if healthy else 503
            payload={"schema_version":1,"deals":items,"trending":trending}
        data=json.dumps(payload,separators=(",",":")).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin",os.environ.get("STOREFRONT_ORIGIN","https://finddeals4you.github.io"))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def log_message(self,fmt,*args):
        pass

if __name__=="__main__":
    threading.Thread(target=refresh_loop,daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0",int(os.environ.get("PORT","8080"))),Handler).serve_forever()
