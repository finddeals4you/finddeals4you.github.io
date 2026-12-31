# FindDeals4You storefront — redesign and live-feed integration

This draft preserves the existing product links, social links, and affiliate tag, while rebuilding the storefront around a clean editorial design. The previous ten curated products live under **Previously Featured Finds**; outdated prices and claims are not reused as live deals.

## Preview
Run `python3 -m http.server 8000` in the repository root and open localhost:8000. GitHub Pages remains the static frontend. The draft is not connected to any live data or publishing accounts.

## Live deals integration

1. Confirm an authorized data provider or Amazon Associates Creators API access. The source must be authorized for public display, price history and use of any images. Do not scrape, copy social media content, or put API keys in the public repository.
2. Deploy `scripts/deal_feed.py` to an always-on Python HTTPS host. Set `AUTHORIZED_DEALS_FEED` to the provider's normalized HTTPS endpoint, optionally `AUTHORIZED_DEALS_TOKEN` as a secret, and `STOREFRONT_ORIGIN` to the production website origin. Run `python3 scripts/deal_feed.py`. The host routes HTTPS requests to the process's `PORT` (default 8080).
3. After testing, change `deal-config.json`'s `feed_url` to the deployed HTTPS endpoint ending in `/deals.json`, and confirm the existing site tag. No credentials belong in that file.
4. Test the public feed, check source licensing/disclosures, then merge and publish.

The service refreshes every 30 minutes while running, ranks genuine discounts against a verified 30- or 90-day median, excludes unavailable items, rejects stale or future prices, deduplicates ASINs, and returns at most 10 deals. All snapshots expire within one hour of provider observation or earlier if the provider says so. The browser checks the feed every three minutes and hides expired entries even when the provider fails. It never fabricates prices or qualification. The static repo does not store feed snapshots.

## Source contract

The authorized provider adapter must return an object with a `products` array. Example below is synthetic, only for demonstrating the schema; not a product or promotion.

```json
{
  "products": [
    {
      "asin": "B000000001",
      "title": "Example fixture",
      "category": "Kitchen",
      "currency": "USD",
      "price": 25.0,
      "reference_price": 50.0,
      "reference_basis": "90-day median",
      "in_stock": true,
      "checked_at": "2026-12-31T10:00:00Z",
      "monthly_demand": 25000
    }
  ]
}
```

Optional fields: `expires_at` (absolute ISO timestamp), `image_url` (HTTPS) plus `image_display_authorized: true` only if allowed to display this URL, and `monthly_demand` (authorized estimate). The provider must supply actual timestamps and data. Images are never downloaded or cached by the service. Do not publish synthetic examples.

Source adapter, rights approval, actual provider credentials, hosting, and end-to-end live data tests remain required. Social posting and deletion are not activated by this repository change.

## Tests

`python3 -m unittest discover -s tests -v`

`node --check deals.js`


## Viral-first product discovery

The storefront now accepts a separate `trending` list, ranked by an authorized commercial social-listening provider's **product-level** rank (lower is stronger), not by a made-up combined metric. A verified, in-stock Amazon product need not be discounted to appear in this section.

The upstream matching/discovery service must identify products from commercially permitted trend data, match exact Amazon ASIN/variation and supply, and normalize approved results. Attach a `trend` object to the matching source product:

```json
{"commercial_use_authorized":true,"exact_asin_match":true,"observed_at":"2026-12-31T10:00:00Z","product_rank":3}
```

This is a synthetic schema example. Only set flags when the commercial usage and exact variant match have actually been verified. Keep raw social content, creator data and platform metrics out of this public feed and repository. Never download or republish other creators' clips, never treat advertisements as proof of organic virality, and do not aggregate restricted API data into custom metrics. Trend evidence expires after 24 hours; price and stock expire within an hour. The ranker never invents a social score or displays unverified popularity numbers.

Research can begin with authorized commercial sources or manual review of public trend dashboards (e.g. TikTok Creative Center), and a permitted catalog data provider. An actual source adapter and publisher must still be configured and tested. Do not assume any Instagram or TikTok session is connected.
