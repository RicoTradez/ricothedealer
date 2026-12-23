{
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const usd = n => '$' + Number(n || 0).toLocaleString('en-US'), F = ['year', 'make', 'model', 'trim', 'price', 'miles', 'stock', 'vin', 'body', 'drive', 'shape', 'url'];
let all = null, tab = 'leads', editing = null;
const say = t => { $('msg').textContent = t; };
async function api(method, url, body) {
  const raw = body instanceof Blob; let r;
  try { r = await fetch('/api/admin/' + url, { method, body: body === undefined || raw ? body : JSON.stringify(body) }); } catch { throw new Error('No connection. Try again.'); }
  const d = await r.json().catch(() => ({})); if (r.status === 401 && url !== 'login') show(false); if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d;
}
const attempt = async f => { try { say(''); await f(); } catch (e) { say(e.message); } };
function show(on) { $('login').hidden = on; $('tabs2').hidden = !on; for (const t of ['leads', 'cars', 'me']) $(t).hidden = !on || t !== tab; document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab)); }
async function load() { all = await api('GET', 'all'); draw(); show(true); }
function draw() {
  $('leads').innerHTML = `<h2>Requests</h2><p>Requests and documents are deleted ${all.keepDays} days after they arrive.</p>` + (all.leads.map(l => `<div class="lead ${l.done ? 'done' : ''}"><h3>${esc(l.name)}</h3><p>${esc(new Date(l.at).toLocaleString())}, number ${esc(l.ref)}</p>
    <dl>${[['Car', l.car ? `${l.car.title} (stock ${l.car.stock || 'none'}), ${usd(l.car.total)}` : l.stock ? `Stock ${l.stock} (not on your site, look it up)` : 'Wants help choosing'], ['Reach by', l.reach], ['Phone', l.phone], ['Email', l.email || 'Not given'], ['Paying by', l.pay], ['Trade-in', l.trade || 'None'], ['Extended warranty', l.warranty], ['GAP', l.gap], ['Note', l.note || 'None']].map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="acts">${['license', 'insurance'].map(k => l.docs[k] ? `<a class="btn" target="_blank" rel="noopener" href="/api/admin/leads/${l.id}/${k}">Open ${k}</a>` : `<span class="fine">No ${k} sent</span>`).join('')}<button class="plain" data-done="${l.id}">${l.done ? 'Reopen' : 'Mark done'}</button><button class="plain" data-del="lead:${l.id}">Delete</button></div></div>`).join('') || '<div class="none"><h3>No requests yet</h3><p>They show up here as soon as a customer sends one.</p></div>');
  $('carlist').innerHTML = all.cars.map(c => `<div class="item"><div><b>${esc([c.year, c.make, c.model, c.trim].filter(Boolean).join(' '))}</b><br>${usd(c.price)}, ${c.miles == null ? 'no mileage' : Number(c.miles).toLocaleString('en-US') + ' miles'}, stock ${esc(c.stock || 'none')}${c.photo ? ', has photo' : ''}</div><div class="acts"><button class="plain" aria-pressed="${c.show}" data-show="${esc(c.id)}">${c.show ? 'On site' : 'Hidden'}</button><button class="plain" data-edit="${esc(c.id)}">Edit</button><button class="plain" data-del="car:${esc(c.id)}">Delete</button></div></div>`).join('');
  for (const k in all.settings) $('s-' + k).value = all.settings[k];
}
$('login').addEventListener('submit', e => { e.preventDefault(); attempt(async () => {
  const d = await api('POST', 'login', { password: $('pw').value, code: $('code').value });
  if (d.setup) { $('secret').textContent = d.setup.match(/.{4}/g).join(' '); $('setup').hidden = false; $('code').value = ''; $('code').focus(); return say('Now enter the 6-digit code your app shows.'); }
  $('pw').value = $('code').value = ''; $('setup').hidden = true; $('secret').textContent = ''; await load();
}); });
function edit(c) { editing = c ? c.id : null; $('formtitle').textContent = c ? 'Edit car' : 'Add a car'; for (const k of F) $('f-' + k).value = c ? c[k] ?? '' : k === 'shape' ? 'suv' : ''; $('f-photo').value = ''; }
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) { tab = d.tab; attempt(load); }
  if (b.id === 'out') attempt(async () => { await api('POST', 'logout'); show(false); });
  if (d.done) attempt(async () => { await api('PUT', 'leads/' + d.done, { done: !all.leads.find(l => l.id === d.done).done }); await load(); });
  if (d.show) attempt(async () => { await api('PUT', 'cars/' + d.show, { show: !all.cars.find(c => c.id === d.show).show }); await load(); });
  if (d.edit) { edit(all.cars.find(c => c.id === d.edit)); $('formtitle').scrollIntoView(); }
  if (b.id === 'f-clear') edit(null);
  if (d.del) { if (!d.sure) { d.sure = 1; b.textContent = 'Tap again to delete'; return; } const [k, id] = d.del.split(':'); attempt(async () => { await api('DELETE', `${k}s/${id}`); if (editing === id) edit(null); await load(); }); }
});
$('carform').addEventListener('submit', e => { e.preventDefault(); attempt(async () => {
  const v = Object.fromEntries(F.map(k => [k, $('f-' + k).value.trim()])), photo = $('f-photo').files[0]; let id = editing;
  if (id) await api('PUT', 'cars/' + id, v); else { const before = new Set(all.cars.map(c => c.id)); await api('POST', 'cars', { ...v, show: false }); all = await api('GET', 'all'); id = (all.cars.find(c => !before.has(c.id)) || all.cars.find(c => (v.vin && c.vin === v.vin.toUpperCase()) || (v.stock && c.stock === v.stock)))?.id; }
  if (photo) await api('PUT', `cars/${id}/photo`, photo); edit(null); await load(); say('Saved.');
}); });
$('meform').addEventListener('submit', e => { e.preventDefault(); attempt(async () => { await api('PUT', 'settings', Object.fromEntries(['phone', 'email', 'docFee', 'filingFee'].map(k => [k, $('s-' + k).value]))); await load(); say('Saved.'); }); });

/* CSV: quoted fields, commas and line breaks inside quotes */
function parse(t) { const rows = [[]]; let f = '', q = false; t = t.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { rows.at(-1).push(f); f = ''; } else if (c === '\n') { rows.at(-1).push(f.replace(/\r$/, '')); f = ''; rows.push([]); } else f += c; }
  rows.at(-1).push(f); return rows.filter(r => r.some(x => x.trim())); }
const NAMES = { year: /^(model )?year$/, make: /^make$/, model: /^model$/, trim: /^(trim|series)$/, price: /^((internet|selling|list|asking|sale)\s?)?price$/, miles: /^(miles|mileage|odometer)$/, stock: /^stock\s?(#|no\.?|number)?$/, vin: /^vin(\s?(#|number))?$/, body: /^body(\s?(style|type))?$/, drive: /^drive(\s?(train|type))?$/, url: /^(url|link|(listing|vehicle|vdp)\s?(url|link))$/ };
const shapeOf = c => /wrangler|bronco|defender/i.test(c.model) ? 'boxy' : /truck|pickup|crew|cab/i.test(c.body) ? 'truck' : /coupe|convertible|2d/i.test(c.body) && !/utility|suv/i.test(c.body) ? 'coupe' : /sedan|4d(?!.*(utility|suv))/i.test(c.body) ? 'sedan' : 'suv';
$('csv').addEventListener('change', e => { const file = e.target.files[0]; if (!file) return; attempt(async () => {
  const [head, ...rows] = parse(await file.text()), at = {}; for (const k in NAMES) at[k] = head.findIndex(h => NAMES[k].test(h.trim().toLowerCase().replace(/_/g, ' ')));
  const missing = ['year', 'make', 'model', 'price'].filter(k => at[k] < 0); if (missing.length) throw new Error('This file has no column named ' + missing.join(', ') + '.');
  const known = c => all.cars.find(o => (c.vin && o.vin === c.vin.toUpperCase()) || (c.stock && o.stock === c.stock));
  const cars = rows.map(r => { const c = Object.fromEntries(Object.keys(at).filter(k => at[k] >= 0).map(k => [k, (r[at[k]] || '').trim()])), o = known(c); return { ...o, ...c, price: String(c.price).replace(/\.\d+$/, ''), shape: o?.shape || shapeOf({ model: '', body: '', ...c }), show: o?.show || false }; });
  const d = await api('POST', 'cars', { cars }); await load(); say(`${d.added} added, ${d.updated} updated.${d.skipped.length ? ` Skipped rows ${d.skipped.join(', ')}: year, make, model or price is missing.` : ''} New cars stay hidden until you turn them on.`);
}).finally(() => { e.target.value = ''; }); });
fetch('/api/admin/all').then(r => r.ok ? load() : show(false)).catch(() => show(false));
}
