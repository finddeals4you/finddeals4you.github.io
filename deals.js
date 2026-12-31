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
function validatedDeal(raw, tag, now = Date.now()) {
  if (!raw || typeof raw !== "object" || !/^[A-Z0-9]{10}$/.test(raw.asin) ||
      typeof raw.title !== "string" || !raw.title.trim() ||
      !["Kitchen","Home"].includes(raw.category) || raw.in_stock !== true ||
      !Number.isFinite(raw.price) || raw.price <= 0 ||
      !Number.isFinite(raw.reference_price) || raw.reference_price <= raw.price ||
      !["30-day median", "90-day median"].includes(raw.reference_basis)) return null;
  const checked = Date.parse(raw.checked_at), expires = Date.parse(raw.expires_at);
  if (!Number.isFinite(checked) || !Number.isFinite(expires) ||
      checked > now + 60000 || expires <= now || expires > checked + 3600000 ||
      now - checked > 3600000) return null;
  const discount = Math.floor(100 * (1 - raw.price / raw.reference_price) + 1e-8);
  if (discount < 10) return null;
  return {...raw, discount, affiliate_url: "https://www.amazon.com/dp/" + raw.asin + "?tag=" + encodeURIComponent(tag)};
}
function validatedTrend(raw,tag,now=Date.now()) {
  if(!raw || raw.kind!=="trending" || !/^[A-Z0-9]{10}$/.test(raw.asin) ||
     typeof raw.title!=="string" || !raw.title.trim() ||
     !["Kitchen","Home"].includes(raw.category) || raw.in_stock!==true ||
     !Number.isFinite(raw.price) || raw.price<=0) return null;
  const checked=Date.parse(raw.checked_at),expires=Date.parse(raw.expires_at);
  if(!Number.isFinite(checked)||!Number.isFinite(expires)||checked>now+60000||
     expires<=now||expires>checked+3600000||now-checked>3600000)return null;
  return {...raw,affiliate_url:"https://www.amazon.com/dp/"+raw.asin+"?tag="+encodeURIComponent(tag)};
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
  else badges.append(node("span","badge sale",deal.discount+"% below "+deal.reference_basis));
  body.append(badges,node("h3",featured?"feat-title":"card-title",deal.title));
  const prices=node("div","price-row");
  prices.append(node("span",featured?"price-now":"card-price",money.format(deal.price)));
  if(deal.kind!=="trending")prices.append(node("span","status-line","vs. "+money.format(deal.reference_price)+" "+deal.reference_basis));
  body.append(prices,node("p","status-line","Checked "+checkedLabel(deal.checked_at)+" · in stock when checked."));
  const a=node("a","cta","Shop on Amazon (paid link) →"); a.href=deal.affiliate_url; a.rel="sponsored noopener";
  body.append(a); el.append(body); return el;
}
let config, last = [], trends=[];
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
  if (!config?.feed_url || !validHttps(config.feed_url) || !/^[a-zA-Z0-9_-]+-20$/.test(config.affiliate_tag)) {
    last=[];trends=[];paint("Live deal updates are not connected yet. Browse earlier finds below.");paintTrends("Live trend updates are not connected yet. Browse earlier finds below."); return;
  }
  try {
    const response=await fetch(config.feed_url,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error("Feed unavailable");
    const data=await response.json();
    if (data.schema_version!==1 || !Array.isArray(data.deals)) throw new Error("Invalid feed");
    const seen=new Set();
    last=data.deals.filter(d=>d && !seen.has(d.asin) && seen.add(d.asin));
    const trendSeen=new Set();
    trends=Array.isArray(data.trending)?data.trending.filter(d=>d&&!trendSeen.has(d.asin)&&trendSeen.add(d.asin)):[];
    paintTrends();paint();
  } catch {
    paint("Live deals are temporarily unavailable. Please check back soon.");paintTrends("Live trends are temporarily unavailable. Please check back soon.");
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
    if(config.feed_url&&validHttps(config.feed_url)&&/^[a-zA-Z0-9_-]+-20$/.test(config.affiliate_tag)) {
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
    },15000);
  } catch {paint("Live deals are temporarily unavailable. Browse earlier finds below.");paintTrends("Live trends are temporarily unavailable. Browse earlier finds below.");}
})();
