{
const $ = id => document.getElementById(id), LIVE = document.documentElement.dataset.mode === 'live';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const usd = n => '$' + Number(n || 0).toLocaleString('en-US');
const title = c => [c.year, c.make, c.model].filter(Boolean).join(' ');
const total = c => c.price + settings.docFee + settings.filingFee;
const SHAPES = ['suv', 'boxy', 'sedan', 'coupe', 'truck'];
const art = c => c.photo ? `<img src="${esc(c.photo)}" alt="${esc(title(c))}" loading="lazy">` : `<svg viewBox="0 0 400 170" aria-hidden="true"><use href="#${SHAPES.includes(c.shape) ? c.shape : 'suv'}"/></svg>`;
const kind = c => /suv/i.test(c.body) ? 'SUV' : (c.body || 'Other');
const facts = c => [c.trim, c.miles == null ? 'mileage on request' : Number(c.miles).toLocaleString('en-US') + ' miles', c.drive].filter(Boolean).join(', ');
let cars = [], settings = { phone: '909-832-0455', email: '', docFee: 85, filingFee: 37 }, step = 0, sending = false, sent = null;
const files = { license: null, insurance: null };
const FIELDS = ['car', 'name', 'phone', 'email', 'reach', 'pay', 'trade', 'note'], sets = [...document.querySelectorAll('#deal fieldset')];
const radio = n => document.querySelector(`input[name=${n}]:checked`).value;

/* pennants over the lot */
$('flags').innerHTML = (() => {
  const n = 30, at = t => [1440 * t, 6 + 80 * t * (1 - t)]; let s = '<path d="M0 6Q720 46 1440 6" fill="none" stroke="#13212d" stroke-width="2.5"/>';
  for (let i = 0; i < n; i++) { const [a, b] = at((i + .12) / n), [c, d] = at((i + .88) / n); s += `<path d="M${a} ${b}L${c} ${d}L${(a + c) / 2 - 3} ${(b + d) / 2 + 42}Z" fill="${['#c8281b', '#ffffff', '#ffc928', '#2f6fb5'][i % 4]}"/>`; }
  return s; })();

/* cars */
function drawCars() {
  const words = $('q').value.toLowerCase().split(/\s+/).filter(Boolean), type = $('type').value, max = +$('max').value || Infinity, sort = $('sort').value;
  const list = cars.filter(c => (!type || kind(c) === type) && total(c) <= max && words.every(w => [c.year, c.make, c.model, c.trim, c.body, c.drive, c.stock, c.vin].join(' ').toLowerCase().includes(w)))
    .sort((a, b) => sort === 'high' ? b.price - a.price : sort === 'new' ? b.year - a.year || a.price - b.price : a.price - b.price);
  $('count').textContent = cars.length ? `${list.length} of ${cars.length} cars` : '';
  $('grid').innerHTML = list.map(c => `<div class="car"><div class="pic">${art(c)}</div><div class="txt"><h3>${esc(title(c))}</h3><p class="fine">${esc(facts(c))}</p><p class="price">${usd(total(c))}</p><p class="fine">with dealer fees, before tax and registration</p></div><div class="row"><button class="plain" data-view="${esc(c.id)}">Details</button><button data-pick="${esc(c.id)}">Choose this car</button></div></div>`).join('') + (list.length ? '<div class="none more"><h3>Don\'t see the one you want?</h3><p>Tell me the model and your budget and I\'ll look for it.</p><button data-pick="">Tell Rico what you want</button></div>' : `<div class="none"><h3>${cars.length ? 'No car matches that search' : 'Cars are being added'}</h3><p>Tell me what you're after and I'll check the whole lot for you.</p>${cars.length ? '<button class="plain" id="clear">Clear filters</button>' : ''}<button data-pick="">Tell Rico what you want</button></div>`);
}
function view(c) {
  $('view').innerHTML = `<div class="pic">${art(c)}</div><div class="txt"><h2 id="vt">${esc(title(c))}</h2><p>${esc(facts(c))}</p>
    <dl class="money"><dt>Price</dt><dd>${usd(c.price)}</dd><dt>Document fee</dt><dd>${usd(settings.docFee)}</dd><dt>Electronic filing fee</dt><dd>${usd(settings.filingFee)}</dd><dt class="t">Total before tax and registration</dt><dd class="t">${usd(total(c))}</dd></dl>
    <dl><dt>Body</dt><dd>${esc(c.body || 'Ask Rico')}</dd><dt>Stock number</dt><dd>${esc(c.stock || 'Ask Rico')}</dd><dt>VIN</dt><dd>${esc(c.vin || 'Ask Rico')}</dd></dl>
    ${c.photo ? '' : '<p class="fine">The drawing shows the body style, not the actual car or its color.</p>'}${/^https:\/\//.test(c.url) ? `<p><a href="${esc(c.url)}" target="_blank" rel="noopener">See photos on the dealership's listing</a></p>` : ''}
    <div class="nav"><button class="plain" data-close>Close</button><button data-pick="${esc(c.id)}">Choose this car</button></div></div>`;
  $('view').showModal();
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (e.target === $('view')) $('view').close(); if (!b) return;
  if (b.dataset.view) view(cars.find(c => c.id === b.dataset.view));
  if ('close' in b.dataset) $('view').close();
  if (b.id === 'clear') { $('q').value = $('type').value = $('max').value = ''; drawCars(); }
  if ('pick' in b.dataset) { if ($('view').open) $('view').close(); if (sent) restart(); $('car').value = b.dataset.pick; go(0); $('start').scrollIntoView(); $('name').focus({ preventScroll: true }); }
  if (b.dataset.drop) { files[b.dataset.drop] = null; $(b.dataset.drop).value = ''; drawFile(b.dataset.drop); }
  if (b.id === 'again') restart();
});
for (const id of ['q', 'type', 'max', 'sort']) $(id).addEventListener('input', drawCars);
$('find').addEventListener('submit', e => { e.preventDefault(); drawCars(); $('cars').scrollIntoView(); });

/* purchase form */
function drawSum() {
  const c = cars.find(x => x.id === $('car').value), cash = $('pay').value === 'Cash';
  $('gapbox').classList.toggle('off', cash); $('gapcash').hidden = !cash; for (const i of ['g1', 'g2']) $(i).disabled = cash; if (cash) $('g0').checked = true;
  $('sum').innerHTML = c ? `<div class="pic">${art(c)}</div><h3>${esc(title(c))}</h3><p class="fine">${esc(facts(c))}</p><p class="price">${usd(total(c))}</p><p class="fine">with dealer fees, before tax and registration</p>` : '<h3>No car picked yet</h3><p>That\'s fine. Send your info and I\'ll help you find one.</p>';
  $('review').innerHTML = [['Car', c ? title(c) : 'Help me choose'], ['Name', $('name').value], ['Reach me by', $('reach').value + ' at ' + ($('reach').value === 'Email' ? $('email').value : $('phone').value)], ['Paying by', $('pay').value], ['Trade-in', $('trade').value || 'None'],
    ["Driver's license", files.license ? files.license.name : 'Bringing it in'], ['Insurance', files.insurance ? files.insurance.name : 'Bringing it in'], ['Extended warranty', radio('warranty')], ['GAP', radio('gap')]].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}
function go(n) {
  step = n; $('err').textContent = ''; sets.forEach((f, i) => f.hidden = i !== n);
  $('tabs').innerHTML = sets.map((f, i) => `<li class="${i <= n ? 'on' : ''}"${i === n ? ' aria-current="step"' : ''}>${f.dataset.t}</li>`).join('');
  $('back').style.visibility = n ? '' : 'hidden'; $('next').textContent = n === 3 ? 'Send to Rico' : n === 1 && !files.license && !files.insurance ? 'Skip for now' : 'Continue'; drawSum();
}
function problem(n) {
  if (n === 0) {
    if (!$('name').value.trim()) return ['name', 'Please enter your name.'];
    if ($('phone').value.replace(/\D/g, '').length < 10) return ['phone', 'Please enter a phone number with area code.'];
    if ($('email').value && !/^\S+@\S+\.\S+$/.test($('email').value.trim())) return ['email', "That email address doesn't look right."];
    if ($('reach').value === 'Email' && !$('email').value) return ['email', 'Please enter an email address, or pick text or call.'];
  }
  if (n === 3 && !$('consent').checked) return ['consent', 'Please tick the box to agree before sending.'];
}
function drawFile(k, msg) {
  const f = files[k], got = $('drop-' + k).querySelector('.got'), old = got.querySelector('img'); if (old) URL.revokeObjectURL(old.src);
  $('drop-' + k).classList.toggle('has', !!f);
  got.innerHTML = msg ? `<strong role="alert">${esc(msg)}</strong>` : f ? `${f.type.startsWith('image/') ? `<img alt="Your photo" src="${URL.createObjectURL(f)}">` : ''}<strong>${esc(f.name)}</strong><button type="button" class="plain" data-drop="${k}">Remove</button>` : '';
  if (step === 1) go(1);
}
function take(k, f) {
  if (!f) return; const ok = ['image/jpeg', 'image/png', 'application/pdf'].includes(f.type), small = f.size <= 12 * 1024 * 1024;
  files[k] = ok && small ? f : null; if (!files[k]) $(k).value = '';
  drawFile(k, !ok ? 'Please use a JPG or PNG photo, or a PDF.' : !small ? 'That file is over 12 MB. Try a smaller photo.' : '');
}
for (const k of ['license', 'insurance']) {
  const d = $('drop-' + k); $(k).addEventListener('change', e => take(k, e.target.files[0]));
  for (const t of ['dragover', 'dragleave', 'drop']) d.addEventListener(t, e => { e.preventDefault(); d.classList.toggle('over', t === 'dragover'); if (t === 'drop') take(k, e.dataTransfer.files[0]); });
}
$('deal').addEventListener('input', () => { $('err').textContent = ''; drawSum(); });
$('back').addEventListener('click', () => step && !sending && go(step - 1));
$('deal').addEventListener('submit', async e => {
  e.preventDefault(); if (sending) return;
  const bad = problem(step); if (bad) { $('err').textContent = bad[1]; return $(bad[0]).focus(); }
  if (step < 3) { go(step + 1); return $('start').scrollIntoView(); }
  if (!LIVE) return finish({ preview: true });
  sending = true; $('next').disabled = $('back').disabled = true; $('next').textContent = 'Sending…'; $('err').textContent = '';
  try {
    const v = Object.fromEntries(FIELDS.map(f => [f, $(f).value])); Object.assign(v, { warranty: radio('warranty'), gap: radio('gap'), consent: $('consent').checked });
    const lead = await api('POST', '/api/leads', JSON.stringify(v)); await finish({ ...lead, failed: await sendDocs(lead) });
  } catch (x) { $('err').textContent = x.message; } finally { sending = false; $('next').disabled = $('back').disabled = false; if (!sent) $('next').textContent = 'Send to Rico'; }
});
async function api(method, url, body, headers) {
  let r; try { r = await fetch(url, { method, body, headers }); } catch { throw new Error("That didn't go through. Check your connection and try again."); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.'); return d;
}
async function sendDocs(lead, only = ['license', 'insurance']) {
  const failed = []; for (const k of only) if (files[k]) { $('next').textContent = `Sending ${k}…`; try { await api('PUT', `/api/leads/${lead.id}/${k}`, files[k], { 'X-Upload-Token': lead.token }); files[k] = null; } catch (x) { failed.push([k, x.message]); } } return failed;
}
const digits = () => settings.phone.replace(/[^\d+]/g, '');
function details() {
  const c = cars.find(x => x.id === $('car').value);
  return [`Hi Rico, this is ${$('name').value.trim()}.`, c ? `I'm interested in the ${title(c)} ${c.trim} (stock ${c.stock}).` : "I'd like help finding a car.", `Paying by: ${$('pay').value}`, $('trade').value && `Trade-in: ${$('trade').value}`, `Extended warranty: ${radio('warranty')}`, `GAP: ${radio('gap')}`, $('note').value && `Note: ${$('note').value}`, `Best way to reach me: ${$('reach').value}, ${$('reach').value === 'Email' ? $('email').value : $('phone').value}`].filter(Boolean).join('\n');
}
function finish(r) {
  sent = r; $('deal').hidden = true; $('done').hidden = false; const first = $('name').value.trim().split(/\s+/)[0];
  $('done').innerHTML = r.preview ? `<h3>One more step: text Rico</h3><p>This page can't send the form or your documents yet. Text these details to <strong style="white-space:nowrap">${esc(settings.phone)}</strong> and bring your license and insurance card with you.</p><p style="white-space:pre-line" id="details">${esc(details())}</p><div class="nav"><a class="btn" href="sms:${esc(digits())}?&body=${encodeURIComponent(details())}">Text Rico</a><button class="plain" id="copy">Copy details</button></div><button class="plain" id="again">Start over</button>`
    : `<h3>Got it, ${esc(first)}</h3><p>Your confirmation number is <strong>${esc(r.ref)}</strong>. I'll confirm the car is available and get back to you.</p>${r.failed.map(([k, m]) => `<p><strong>Your ${k} didn't upload.</strong> ${esc(m)}</p>`).join('')}${r.failed.length ? '<button id="retry">Try the upload again</button>' : ''}
      ${digits() ? `<p><a class="btn" href="sms:${esc(digits())}?&body=${encodeURIComponent(`Hi Rico, I just sent request ${r.ref} on your site.`)}">Text Rico that it's in</a></p>` : ''}<button class="plain" id="again">Send another request</button>`;
  $('copy')?.addEventListener('click', async e => { try { await navigator.clipboard.writeText(details()); e.target.textContent = 'Copied'; } catch { getSelection().selectAllChildren($('details')); e.target.textContent = 'Selected, now copy'; } });
  $('retry')?.addEventListener('click', async e => { e.target.disabled = true; e.target.textContent = 'Uploading…'; finish({ ...r, failed: await sendDocs(r, r.failed.map(f => f[0])) }); });
  $('done').focus(); $('start').scrollIntoView();
}
function restart() { sent = null; $('deal').reset(); for (const k in files) { files[k] = null; drawFile(k); } $('deal').hidden = false; $('done').hidden = true; go(0); }

/* start */
async function load() {
  try {
    if (LIVE) { const d = await api('GET', '/api/site'); cars = d.cars; settings = d.settings; }
    else { const r = await fetch('cars.json'); if (!r.ok) throw 0; cars = await r.json(); }
  } catch { $('count').textContent = ''; $('grid').innerHTML = '<div class="none"><h3>The cars didn\'t load</h3><p>Refresh the page to try again, or send your info below and I\'ll help you.</p></div>'; return; }
  $('type').innerHTML += [...new Set(cars.map(kind))].sort().map(k => `<option>${esc(k)}</option>`).join('');
  $('car').innerHTML += [...cars].sort((a, b) => a.price - b.price).map(c => `<option value="${esc(c.id)}">${esc(title(c))} ${esc(c.trim)}, ${usd(total(c))}</option>`).join('');
  $('pricenote').textContent = `Prices include a ${usd(settings.docFee)} document fee and a ${usd(settings.filingFee)} electronic filing fee. Tax, title and registration are extra. Rico will confirm price and availability.`;
  if (!cars.length) $('pricenote').textContent = '';
  drawCars();
}
function drawContact() {
  const t = digits(), m = settings.email;
  $('reachme').innerHTML = (t ? `<a class="btn" href="tel:${esc(t)}">Call ${esc(settings.phone)}</a><a class="btn" href="sms:${esc(t)}">Text Rico</a>` : '') + (m ? `<a class="btn" href="mailto:${esc(m)}">${esc(m)}</a>` : '') || '<p>Send your info and tell me how you like to be reached. I\'ll get back to you.</p><a class="btn" href="#start">Send your info</a>';
}
const boot = async d => {
  if (!LIVE) $('docnote').textContent = "This page can't send documents yet, so please bring your license and insurance card with you.";
  go(0); await load(); drawContact();
  if (d?.v) { for (const f in d.v) if ($(f)) $(f).value = d.v[f]; for (const i of d.r || []) if ($(i)) $(i).checked = true; drawCars(); go(Math.min(d.step || 0, 3)); }
};
window.claude?.hot?.snapshot?.(() => ({ step, v: Object.fromEntries([...FIELDS, 'q', 'type', 'max', 'sort'].map(f => [f, $(f).value])), r: [...document.querySelectorAll('input[type=radio]:checked')].map(i => i.id) }));
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data);
}
