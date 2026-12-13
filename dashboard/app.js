'use strict';
/* Launch-readiness composite radar — renders window.RADAR (written by main.ts
   into ../data.js). No network, no framework. Filters: search, category,
   readiness band, watchlist; sorts: value, readiness, TVL, growth. Row click
   opens the detail panel with component scores and the costed farm plan.
   Deep links for screenshots/sharing: #detail=<slug>, #cat=<category>. */
const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n) => n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B'
  : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M'
  : n >= 1e3 ? '$' + (n / 1e3).toFixed(0) + 'k' : '$' + n;
const pct = (n) => (n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%');
const age = (d) => d === null ? 'unknown' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd';

$('meta').innerHTML =
  '<b>' + R.meta.board_size + ' protocols</b>snapshot ' + esc(R.meta.as_of) +
  '<br>watchlist covered ' + R.meta.watchlist_covered + '/' + R.meta.watchlist_size +
  '<br>anchor ' + R.meta.anchor_multiple + '× TVL (median of ' + R.meta.anchor_sample + ')';
$('formula').textContent =
  'Implied value = TVL × ' + R.meta.anchor_multiple +
  ' (median mcap/TVL of tokenized protocols reporting a market cap) × (0.30 + 0.70 × readiness/100).' +
  ' Rank is by implied value; readiness decides how much of the anchor a protocol keeps.';
$('funnel').innerHTML = R.funnel.map((f) =>
  '<span>' + esc(f.label) + ' <b>' + f.count + '</b></span>').join('');
$('foot').textContent = 'Source: ' + R.meta.source +
  '. Board floor $10M TVL; house watchlist floor $' + (R.meta.floor_usd / 1e6) +
  'M is covered in full and tagged. Implied value is this entry\'s claim, not a promise of a token or an airdrop.';

$('cats').innerHTML = R.categories.slice(0, 12).map((c) =>
  '<button class="cat" data-cat="' + esc(c.name) + '">' +
  '<span class="cat-name">' + esc(c.name) + '</span>' +
  '<span class="cat-bar"><i style="width:' + c.propensity_pct + '%"></i></span>' +
  '<span class="cat-num">' + c.propensity_pct.toFixed(0) + '% · ' + c.tokenized + '/' + c.peers +
  ' peers · ' + c.on_board + ' here</span></button>').join('');

const catSel = $('cat');
catSel.innerHTML = '<option value="">All categories</option>' + R.categories.map((c) =>
  '<option>' + esc(c.name) + '</option>').join('');

let selected = null;

function stack(r) {
  const seg = (v, cls) => '<i class="' + cls + '" style="width:' + v + '%"></i>';
  return '<span class="stack" title="maturity ' + r.parts.maturity + ' · scale ' + r.parts.scale +
    ' · growth ' + r.parts.growth + ' · propensity ' + r.parts.propensity + '">' +
    seg(r.parts.maturity, 'p-mat') + seg(r.parts.scale, 'p-sca') +
    seg(r.parts.growth, 'p-gro') + seg(r.parts.propensity, 'p-pro') + '</span>';
}

function visible() {
  const q = $('q').value.trim().toLowerCase();
  const cat = catSel.value;
  const band = Number($('band').value);
  const watchOnly = $('watch').checked;
  let rows = R.rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!cat || r.category === cat) &&
    (!watchOnly || r.watchlist) &&
    (band === 0 || (band === 1 ? r.readiness < 45
      : band === 45 ? (r.readiness >= 45 && r.readiness < 65)
      : r.readiness >= 65)));
  const sort = $('sort').value;
  const key = { value: (r) => r.implied_value_usd, readiness: (r) => r.readiness,
    tvl: (r) => r.tvl_usd, growth: (r) => r.growth_90d_equiv_pct ?? -999 }[sort];
  rows = [...rows].sort((a, b) => key(b) - key(a) || a.rank - b.rank);
  return rows;
}

function render() {
  const rows = visible();
  $('count').textContent = rows.length + ' of ' + R.rows.length + ' shown';
  $('empty').hidden = rows.length > 0;
  $('rows').innerHTML = rows.map((r) =>
    '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === selected ? ' class="sel"' : '') + '>' +
    '<td>' + r.rank + '</td>' +
    '<td><span class="name">' + esc(r.name) + '</span>' +
    (r.watchlist ? '<span class="tag">watchlist</span>' : '') +
    '<br><span class="slug">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) +
    (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</span></td>' +
    '<td><span class="score"><b>' + r.readiness.toFixed(0) + '</b>' + stack(r) + '</span></td>' +
    '<td><b>' + usd(r.implied_value_usd) + '</b></td>' +
    '<td>' + usd(r.tvl_usd) + '</td>' +
    '<td class="' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
    '<td>' + age(r.age_days) + '</td>' +
    '<td>' + r.propensity_pct.toFixed(0) + '%</td></tr>').join('');
  for (const tr of $('rows').querySelectorAll('tr')) {
    tr.addEventListener('click', () => select(tr.dataset.slug));
  }
}

function partRow(label, value, max, cls) {
  return '<div class="part"><span>' + label + '</span><span class="bar">' +
    '<i class="' + cls + '" style="width:' + (value / max * 100) + '%"></i></span>' +
    '<span>' + value.toFixed(1) + ' / ' + max + '</span></div>';
}

function select(slug) {
  const r = R.rows.find((x) => x.slug === slug) || R.rows[0];
  selected = r.slug;
  $('detail').innerHTML =
    '<h2>' + esc(r.name) + (r.watchlist ? '<span class="tag">watchlist</span>' : '') + '</h2>' +
    '<span class="slug">#' + r.rank + ' · ' + esc(r.slug) + ' · ' + esc(r.category) + '</span>' +
    '<div class="kv">' +
    '<span>Readiness</span><b>' + r.readiness.toFixed(1) + ' / 100</b>' +
    '<span>Implied value</span><b>' + usd(r.implied_value_usd) + '</b>' +
    '<span>TVL</span><b>' + usd(r.tvl_usd) + '</b>' +
    '<span>7-day TVL change</span><b>' + pct(r.change_7d) + '</b>' +
    '<span>90d-equivalent growth</span><b>' + pct(r.growth_90d_equiv_pct) + '</b>' +
    '<span>Tracked since</span><b>' + (r.listed_at || 'unreported') + ' (' + age(r.age_days) + ')</b>' +
    '<span>Category peers tokenized</span><b>' + r.category_tokenized + '/' + r.category_peers +
    ' (' + r.propensity_pct.toFixed(0) + '% smoothed)</b>' +
    '<span>Chains</span><b>' + esc(r.chains.join(', ')) + '</b></div>' +
    partRow('Maturity', r.parts.maturity, 30, 'p-mat') +
    partRow('Scale', r.parts.scale, 30, 'p-sca') +
    partRow('Growth', r.parts.growth, 20, 'p-gro') +
    partRow('Propensity', r.parts.propensity, 20, 'p-pro') +
    (r.flags.length ? '<p class="flag">⚠ ' + r.flags.map(esc).join('; ') + '</p>' : '') +
    '<h2 style="margin-top:16px">How to farm it</h2><ol>' +
    r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<div class="legend"><span><i class="p-mat"></i>maturity</span>' +
    '<span><i class="p-sca"></i>scale</span><span><i class="p-gro"></i>growth</span>' +
    '<span><i class="p-pro"></i>propensity</span></div>';
  render();
}

for (const id of ['q', 'cat', 'band', 'sort', 'watch']) {
  $(id).addEventListener('input', render);
}
for (const b of $('cats').querySelectorAll('.cat')) {
  b.addEventListener('click', () => { catSel.value = b.dataset.cat; render(); });
}

/* Deep links: #cat=<category> pre-filters, #detail=<slug> opens that row. */
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('cat')) catSel.value = hash.get('cat');
if (hash.get('band')) $('band').value = hash.get('band');
const firstShown = catSel.value
  ? (R.rows.find((r) => r.category === catSel.value) || R.rows[0]) : R.rows[0];
select(hash.get('detail') || firstShown.slug);
