"use strict";
const $ = (id) => document.getElementById(id);
const node = (tag, cls, value) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = String(value);
  return el;
};
const money = new Intl.NumberFormat("en-US", {style:"currency", currency:"USD"});
const checkedLabel = (date) => new Date(date).toLocaleString("en-US", {timeZoneName:"short"});
const validHttps = (value) => {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url : null; }
  catch { return null; }
};
const ASSOCIATE_TAG = "finddeals4you-20";
const SOURCES = ["creators_api", "pa_api"];
const BASELINES = ["Amazon list price", "Amazon typical price", "Amazon reference price"];
function validatedListing(raw, tag, now = Date.now()) {
  if (tag !== ASSOCIATE_TAG || !raw || typeof raw !== "object" ||
      raw.amazon_data_authorized !== true || !SOURCES.includes(raw.price_source) ||
      !/^[A-Z0-9]{10}$/.test(raw.asin) || typeof raw.title !== "string" || !raw.title.trim() ||
      !["Kitchen","Home"].includes(raw.category) || raw.in_stock !== true || raw.currency !== "USD" ||
      !Number.isFinite(raw.price) || raw.price <= 0) return null;
  const checked = Date.parse(raw.checked_at), expires = Date.parse(raw.expires_at);
  if (!Number.isFinite(checked) || !Number.isFinite(expires) ||
      checked > now + 60000 || expires <= now || expires > checked + 3600000 ||
      now - checked >= 3600000) return null;
  if (raw.promotion_ends_at != null &&
      (!Number.isFinite(Date.parse(raw.promotion_ends_at)) || Date.parse(raw.promotion_ends_at) <= now)) return null;
  const deal = {...raw, affiliate_url: "https://www.amazon.com/dp/" + raw.asin + "/ref=nosim?tag=" + tag};
  delete deal.discount;
  if (Number.isFinite(raw.reference_price) && raw.reference_price > raw.price && BASELINES.includes(raw.reference_basis)) {
    deal.discount = Math.floor(100 * (1 - raw.price / raw.reference_price) + 1e-8);
  } else {
    delete deal.reference_price; delete deal.reference_basis;
  }
  if (raw.rating_authorized !== true || !SOURCES.includes(raw.rating_source) ||
      !Number.isFinite(raw.rating) || raw.rating < 1 || raw.rating > 5 ||
      !Number.isSafeInteger(raw.rating_count) || raw.rating_count < 1) {
    delete deal.rating; delete deal.rating_count;
  }
  return deal;
}
function validatedDeal(raw, tag, now = Date.now()) {
  const deal = validatedListing(raw, tag, now);
  return deal && deal.discount >= 10 ? deal : null;
}
function validatedTrend(raw, tag, now = Date.now()) {
  return raw?.kind === "trending" ? validatedListing(raw, tag, now) : null;
}
function renderDetails(deal) {
  const details = node("div","product-details");
  if (!deal) {
    details.append(node("p","status-line","Current price and ratings on Amazon."),
                   node("p","status-line","Offer end time: not verified."));
    return details;
  }
  if (deal.rating != null) {
    const r = node("div","product-rating");
    const stars = node("span","star-rating");
    stars.style.setProperty("--filled", (deal.rating / 5 * 100) + "%");
    stars.setAttribute("aria-hidden","true");
    r.append(stars,node("span","rating-number",deal.rating.toFixed(1)+" / 5"),
             node("span","rating-count","("+deal.rating_count.toLocaleString("en-US")+" ratings)"));
    details.append(r);
  } else details.append(node("p","status-line","Ratings on Amazon"));
  const prices = node("div","price-row");
  prices.append(node("span","card-price",money.format(deal.price)));
  if (deal.discount > 0) prices.append(node("span","discount-pill","Save "+deal.discount+"%"));
  details.append(prices);
  if (deal.reference_price != null) {
    const ref = node("div","price-reference");
    ref.append(node("s","",money.format(deal.reference_price)),
               document.createTextNode(" · "+deal.reference_basis));
    details.append(ref);
  }
  details.append(node("p",deal.promotion_ends_at?"offer-timing":"offer-timing unknown",deal.promotion_ends_at ?
      "Offer ends "+checkedLabel(deal.promotion_ends_at) : "Offer end time not provided"));
  details.append(node("p","status-line","Price checked "+checkedLabel(deal.checked_at)+" · in stock when checked."));
  return details;
}
function renderCard(deal,featured=false) {
  const el = node("article",featured?"featured":"card");
  if (validHttps(deal.image_url)) {
    const image = node("img", featured?"feat-img":"card-img");
    image.src = deal.image_url;
    image.alt = deal.title; image.loading = "lazy"; image.referrerPolicy = "no-referrer";
    if (featured) el.append(image);
    else {const wrap=node("div","card-img-wrap"); wrap.append(image); el.append(wrap);}
    image.addEventListener("error",()=>image.parentElement === el ? image.remove() : image.parentElement.remove(), {once:true});
  }
  const body = node("div", featured?"feat-body":"card-body");
  const badges=node("div","badge-row");
  badges.append(node("span","badge",deal.category));
  if(deal.kind==="trending")badges.append(node("span","badge","Trending find"));
  body.append(badges,node("h3",featured?"feat-title":"card-title",deal.title),renderDetails(deal));
  const action=node("div","shop-action");
  const a=node("a","cta","Shop on Amazon →"); a.href=deal.affiliate_url; a.rel="sponsored noopener";
  action.append(a,node("p","affiliate-note","I may earn a commission."));
  body.append(action); el.append(body); return el;
}
let config, last = [], trends=[], curated=[];
function paintCurated() {
  const byAsin=new Map(curated.map(d=>validatedListing(d,config?.affiliate_tag)).filter(Boolean).map(d=>[d.asin,d]));
  let shown=0;
  document.querySelectorAll(".archived[data-asin]").forEach(card=>{
    const details=card.querySelector("[data-price-details]");
    const deal=byAsin.get(card.dataset.asin);
    if(deal) shown++;
    details.replaceChildren(...renderDetails(deal).childNodes);
  });
  $("curated-price-disclaimer").hidden=!shown;
}
function paintTrends(message) {
  const valid=trends.map(d=>validatedTrend(d,config?.affiliate_tag??"")).filter(Boolean).slice(0,10);
  $("trend-spotlight").replaceChildren();$("trend-grid").replaceChildren();
  $("trend-status").hidden=!!valid.length;
  $("trend-status").textContent=message||"No currently verified trending products. Please check back soon.";
  $("trend-disclaimer").hidden=!valid.length;
  $("trend-count").textContent=valid.length?valid.length+" current picks":"";
  if(valid.length){$("trend-spotlight").append(renderCard(valid[0],true));for(const d of valid.slice(1))$("trend-grid").append(renderCard(d));}
}
function paint(message) {
  const valid = last.map(d => validatedDeal(d,config?.affiliate_tag ?? "")).filter(Boolean).slice(0,10);
  $("spotlight").replaceChildren(); $("active-grid").replaceChildren();
  $("feed-status").hidden = valid.length > 0;
  $("feed-status").textContent = message || "No currently verified qualifying deals. Please check back soon.";
  $("price-disclaimer").hidden = !valid.length;
  $("updated-label").textContent = valid.length ? valid.length+" verified active picks" : "";
  if (valid.length) {
    $("spotlight").append(renderCard(valid[0],true));
    for (const d of valid.slice(1)) $("active-grid").append(renderCard(d));
  }
}
async function refresh() {
  if (!config?.feed_url || !validHttps(config.feed_url) || config.affiliate_tag !== ASSOCIATE_TAG) {
    last=[];trends=[];curated=[];paintCurated();paint("Live deal updates are not connected yet. Browse earlier finds below.");paintTrends("Live trend updates are not connected yet. Browse earlier finds below."); return;
  }
  try {
    const response=await fetch(config.feed_url,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error("Feed unavailable");
    const data=await response.json();
    if (data.schema_version!==2 || !Array.isArray(data.deals)) throw new Error("Invalid feed");
    const seen=new Set();
    last=data.deals.filter(d=>d && !seen.has(d.asin) && seen.add(d.asin));
    const trendSeen=new Set();
    trends=Array.isArray(data.trending)?data.trending.filter(d=>d&&!trendSeen.has(d.asin)&&trendSeen.add(d.asin)):[];
    curated=Array.isArray(data.curated)?data.curated:[];
    paintTrends();paint();paintCurated();
  } catch {
    paint("Live deals are temporarily unavailable. Please check back soon.");paintTrends("Live trends are temporarily unavailable. Please check back soon.");paintCurated();
  }
}
let activeCat="all";
function applyFilter() {
  const q=$("search").value.trim().toLowerCase();
  const cards=Array.from(document.querySelectorAll(".archived")); let visible=0;
  for (const card of cards) {
    const show=(activeCat==="all" || card.dataset.cat===activeCat) && (!q||card.dataset.search.includes(q));
    card.classList.toggle("hidden",!show); if(show)visible++;
  }
  $("count-label").textContent=visible+" of "+cards.length+" picks";
  $("empty").classList.toggle("show",visible===0);
}
document.querySelectorAll(".chip").forEach(btn=>btn.addEventListener("click",()=>{
  document.querySelectorAll(".chip").forEach(b=>{b.classList.remove("active");b.setAttribute("aria-pressed","false");});
  btn.classList.add("active");btn.setAttribute("aria-pressed","true");activeCat=btn.dataset.cat;applyFilter();
}));
$("search").addEventListener("input",applyFilter);
(async()=>{
  try {
    const response=await fetch("deal-config.json",{cache:"no-store"});
    if(!response.ok)throw new Error("Configuration missing");
    config=await response.json();
    if(config.feed_url&&validHttps(config.feed_url)&&config.affiliate_tag===ASSOCIATE_TAG) {
      $("trending-finds").hidden=false;$("active-deals").hidden=false;
      $("archive-heading").textContent="Previously Featured Finds";
      $("hero-finds").href="#trending-finds";$("nav-finds").href="#trending-finds";
    }
    await refresh();
    const delay=Math.max(60,Math.min(300,Number(config.refresh_seconds)||180));
    setInterval(refresh,delay*1000);
    setInterval(()=>{
      const filtered=last.filter(d=>validatedDeal(d,config?.affiliate_tag ?? ""));
      if(filtered.length!==last.length){last=filtered;paint();}
      const current=trends.filter(d=>validatedTrend(d,config?.affiliate_tag??""));
      if(current.length!==trends.length){trends=current;paintTrends();}
      const activeCurated=curated.filter(d=>validatedListing(d,config?.affiliate_tag));
      if(activeCurated.length!==curated.length){curated=activeCurated;paintCurated();}
    },15000);
  } catch {paint("Live deals are temporarily unavailable. Browse earlier finds below.");paintTrends("Live trends are temporarily unavailable. Browse earlier finds below.");}
})();

