/* global __SB_URL__, __SB_KEY__, __SITE_URL__ */
import { createClient } from '@supabase/supabase-js';

// Works at littlechicknest.com/panel-admin/ and, until the move, on GitHub: the address it is opened on decides where its links go.
// Both admins share one address and one Supabase project, so the LCN/Shop switch needs no second log in.
const ON_DOMAIN = /(^|\.)littlechicknest\.com$/.test(location.hostname);
const SITE = ON_DOMAIN ? location.origin + '/' : __SITE_URL__;
const sb = createClient(__SB_URL__, __SB_KEY__, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const SHOP_ADMIN = ON_DOMAIN ? '/panel-admin/shop/' : 'https://littlechicknest.github.io/admin/';
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, r = app) => r.querySelector(s);
const $$ = (s, r = app) => [...r.querySelectorAll(s)];
const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-') || 'item';
const ytId = v => (String(v).match(/(?:v=|youtu\.be\/|embed\/|live\/)([\w-]{11})/) || String(v).match(/^([\w-]{11})$/) || [])[1] || String(v).trim();
const imgSrc = u => (!u ? '' : /^(https?:)?\/\//.test(u) ? u : SITE + u.replace(/^\//, ''));

let noteTimer;
/** Good news goes away by itself; errors, and good news with `stay`, remain until the next message. */
function note(text, ok = true, stay = false) {
  const where = $('#note'); if (!where) return;
  clearTimeout(noteTimer); where.className = 'msg ' + (ok ? 'ok' : 'err'); where.textContent = text; where.hidden = false;
  if (ok && !stay) noteTimer = setTimeout(() => (where.hidden = true), 3500);
}
addEventListener('unhandledrejection', e => { if (e.reason?.fromDb) note(e.reason.message, false); }); // a delete or "add" that failed must not fail silently
async function must(promise) { const r = await promise; if (r.error) throw Object.assign(new Error(r.error.message), { fromDb: true }); return r.data; }
/** Saves for one row go one after another, so quick changes can not arrive in the wrong order. */
const lines = {};
const inTurn = (key, job) => (lines[key] = (lines[key] || Promise.resolve()).then(job, job));
/** Ties each label to the box right after it, so screen readers can name the box. */
let boxId = 0;
const nameBoxes = () => $$('label').forEach(l => { const b = l.nextElementSibling; if (!l.control && b?.matches('input,select,textarea')) { b.id ||= 'box' + ++boxId; l.htmlFor = b.id; } });

/* ---------- pictures: shrink in the browser, upload to the public bucket ---------- */
async function shrink(file, max = 1600) {
  if (!/^image\/(jpeg|png|webp)/.test(file.type)) return file;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.84));
  return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' }) : file;
}
async function upload(file) {
  const f = await shrink(file);
  const path = `uploads/${Date.now()}-${slugify(f.name.replace(/\.\w+$/, ''))}.${f.name.split('.').pop()}`;
  await must(sb.storage.from('web-media').upload(path, f, { cacheControl: '31536000', upsert: false }));
  return sb.storage.from('web-media').getPublicUrl(path).data.publicUrl;
}
function pickFiles(multiple = false) {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = multiple; i.onchange = () => res([...i.files]); i.click(); });
}

/* ---------- settings kept as one JSON row in web_content (the website reads the same rows) ---------- */
const setting = async name => { const r = await must(sb.from('web_content').select('value').eq('key', 'setting.' + name).maybeSingle()); try { return JSON.parse(r?.value || '{}'); } catch { return {}; } };
const saveSetting = async (name, page, v) => {
  const rows = await must(sb.from('web_content').upsert({ key: 'setting.' + name, page, kind: 'setting', label: name, value: JSON.stringify(v), updated_at: new Date().toISOString() }, { onConflict: 'key' }).select('key'));
  if (!rows?.length) throw new Error('It was not saved. Please log out, log in again and retry.');
};
const toggle = (name, on, text) => `<label class="tog"><input type="checkbox" role="switch" name="${name}" ${on ? 'checked' : ''}><span class="kn" aria-hidden="true"></span><span>${text}</span></label>`;

/* ---------- shell + router ---------- */
const NAV = [['home', 'Home'], ['card', 'Home card'], ['maintenance', 'Maintenance'], ['hens', 'Hens'], ['chicks', 'Chicks'], ['gallery', 'Kids corner gallery'], ['stories', 'Notice board'], ['cams', 'Cameras'], ['content', 'Pages & links'], ['members', 'Members'], ['affiliates', 'Affiliates'], ['messages', 'Messages'], ['settings', 'Payments (Stripe)']];
function shell(active, html) {
  app.innerHTML = `<div class="shell"><nav class="side"><h1>Little Chick Nest<small>Website admin</small></h1>
    <div class="switch" role="group" aria-label="Which admin"><span aria-current="page">LCN website</span><a href="${SHOP_ADMIN}">Shop</a></div>
    ${NAV.map(([k, t]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}">${t}</a>`).join('')}
    <a class="out" href="${esc(SITE)}" target="_blank" rel="noopener">View website ↗</a><a class="out" href="#" id="logout">Log out</a></nav>
    <main class="main"><div id="note" class="msg" hidden></div>${html}</main></div>`;
  nameBoxes(); payoutBadge();
  $('#logout').onclick = async e => { e.preventDefault(); await sb.auth.signOut(); location.reload(); };
}
/** The number of people waiting for their money, next to "Affiliates" in the menu. */
async function payoutBadge() {
  const a = $('.side a[href="#/affiliates"]');
  const { count } = await sb.from('web_affiliate_payouts').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  if (!a?.isConnected || !count) return; // the page was drawn again meanwhile: that one asks for itself
  $('.num', a)?.remove(); a.insertAdjacentHTML('beforeend', ` <span class="num" aria-label="${count} waiting for a payout">${count}</span>`);
}
const ROUTES = {};
/** One page is drawn at a time: if the address changes while a slow page loads, the new page is drawn after it and wins. */
let drawing = null, again = false;
function render() {
  again = true;
  return (drawing ||= (async () => { while (again) { again = false; await drawPage(); } })().finally(() => (drawing = null)));
}
async function drawPage() {
  const [, name = 'home', arg] = location.hash.split('/');
  const fn = ROUTES[name] || ROUTES.home;
  try { await fn(arg && decodeURIComponent(arg)); } catch (e) { shell(name, `<div class="msg err">${esc(e.message)}</div>`); }
}

/* ---------- login ---------- */
function loginScreen(err = '') {
  app.innerHTML = `<form class="login"><h1>Website admin</h1><p class="hint">Log in with your admin account (the same one as the shop admin).</p>
    <label>Email</label><input name="email" type="email" autocomplete="email" required>
    <label>Password</label><input name="password" type="password" autocomplete="current-password" required>
    <p><button class="btn" style="width:100%">Log in</button></p><p><button type="button" class="btn ghost" id="g" style="width:100%">Continue with Google</button></p><div class="msg err" ${err ? '' : 'hidden'}>${esc(err)}</div></form>`;
  nameBoxes();
  $('#g').onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  $('form').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const { error } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
    error ? loginScreen('That email and password do not match.') : start();
  };
}

/* ---------- home ---------- */
ROUTES.home = async () => {
  const count = async (t, q) => { let r = sb.from(t).select('*', { count: 'exact', head: true }); if (q) r = q(r); const { count: n, error } = await r; return error ? '–' : n ?? 0; }; // not loaded is not the same as none
  const [hens, stories, cams, prem, free, msgs, subs] = await Promise.all([
    count('web_hens'), count('web_stories'), count('web_cams'), count('web_memberships', r => r.eq('tier', 'premium').or(`status.in.(active,trialing),and(status.eq.canceled,current_period_end.gt.${new Date().toISOString()})`)),
    count('profiles'), count('contact_messages', r => r.eq('is_read', false)), count('newsletter_subscribers')]);
  const maint = await setting('maintenance').catch(() => ({}));
  shell('home', `<h2>Welcome back</h2><p class="hint">Everything for littlechicknest.com in one place.</p>
    ${maint.on ? '<div class="msg err">Maintenance mode is ON: visitors cannot see the website. <a href="#/maintenance">Switch it off</a></div>' : ''}
    <div class="grid">${[['Hens', hens, 'hens'], ['Notice board posts', stories, 'stories'], ['Cameras', cams, 'cams'], ['Premium members', prem, 'members'], ['Accounts (free + premium)', free, 'members'], ['Unread messages', msgs, 'messages'], ['Newsletter sign-ups', subs, 'messages']].map(([t, n, l]) => `<a class="stat" style="text-decoration:none;color:inherit" href="#/${l}"><b>${n}</b>${t}</a>`).join('')}</div>`);
};

/* ---------- hens ---------- */
const KIND = { hen: { table: 'web_hens', list: 'hens', one: 'hen', Title: 'Hens', tag: 'Healthy Happy Hen♡' }, chick: { table: 'web_chicks', list: 'chicks', one: 'chick', Title: 'Chicks', tag: 'Little chick♡' } };
const listRoute = k => async () => {
  const K = KIND[k];
  const rows = await must(sb.from(K.table).select('*').order('sort'));
  shell(K.list, `<h2>${K.Title}</h2><p class="hint">${k === 'hen' ? 'Each hen has its own page and appears on the home slider and Our Hens.' : 'Each chick gets its own card and page. The menu count updates by itself.'}</p><p><a class="btn" href="#/${k}/new">+ Add a ${k}</a></p>
    <table><tr><th></th><th>Name</th><th>Title</th><th>Order</th><th>Shown</th><th></th></tr>${rows.map(h => `<tr><td><img class="thumb" src="${esc(imgSrc(h.image_url))}" alt=""></td><td><b>${esc(h.name)}</b></td><td>${esc(h.title)}</td><td>${h.sort}</td><td>${h.published ? '<span class="pill">Yes</span>' : '<span class="pill g">Hidden</span>'}</td><td><a class="btn sm" href="#/${k}/${h.id}">Edit</a></td></tr>`).join('') || `<tr><td colspan=6>No ${K.list} yet.</td></tr>`}</table>`);
};
ROUTES.hens = listRoute('hen'); ROUTES.chicks = listRoute('chick');
const editRoute = k => async id => {
  const K = KIND[k];
  const isNew = id === 'new';
  const h = isNew ? { name: '', title: '', tagline: K.tag, image_url: '', hero_url: '', body_html: '', gallery: [], sort: 1000, published: true } : (await must(sb.from(K.table).select('*').eq('id', id).single()));
  let gallery = [...(h.gallery || [])];
  shell(K.list, `<h2>${isNew ? 'Add a ' + k : 'Edit ' + esc(h.name)}</h2><p class="hint"><a href="#/${K.list}">← all ${K.list}</a></p><div class="card"><form id="f">
    <div class="row"><div><label>Name</label><input name="name" value="${esc(h.name)}" required></div><div><label>Short title (under the name)</label><input name="title" value="${esc(h.title)}" placeholder="Meet … – Our …"></div></div>
    <label>Line under her name on her page</label><input name="tagline" value="${esc(h.tagline)}">
    <label>Her story</label><textarea name="body_html" rows="10">${esc(h.body_html)}</textarea>
    <div class="row"><div><label>Order (smaller = first)</label><input name="sort" type="number" value="${h.sort}"></div><div><label><input type="checkbox" name="published" ${h.published ? 'checked' : ''}> Show on the website</label></div></div>
    <label>Small picture (slider and list)</label><div class="imgs" id="card"></div><button type="button" class="btn sm ghost" id="upCard">Choose picture</button>
    <label>Big picture (her page)</label><div class="imgs" id="hero"></div><button type="button" class="btn sm ghost" id="upHero">Choose picture</button>
    <label>Photo gallery</label><div class="imgs" id="gal"></div><button type="button" class="btn sm ghost" id="upGal">Add pictures</button>
    <p style="margin-top:24px"><button class="btn">${isNew ? 'Add ' + k : 'Save changes'}</button> ${isNew ? '' : '<button type="button" class="btn red" id="del">Delete</button>'}</p></form></div>`);
  const paint = () => {
    $('#card').innerHTML = h.image_url ? `<img class="thumb big" src="${esc(imgSrc(h.image_url))}">` : '<i>none</i>';
    $('#hero').innerHTML = h.hero_url ? `<img class="thumb big" src="${esc(imgSrc(h.hero_url))}">` : '<i>none</i>';
    $('#gal').innerHTML = gallery.map((g, i) => `<div class="im"><img class="thumb" src="${esc(imgSrc(g))}"><button type="button" data-i="${i}" title="Remove">×</button></div>`).join('') || '<i>none</i>';
    $$('#gal button').forEach(b => b.onclick = () => { gallery.splice(+b.dataset.i, 1); paint(); });
  };
  paint();
  const up = (btn, fn, multi) => { $(btn).onclick = async () => { const files = await pickFiles(multi); if (!files.length) return; note('Uploading…'); try { for (const f of files) fn(await upload(f)); paint(); note('Uploaded. Press Save to keep it.'); } catch (e) { note(e.message, false); } }; };
  up('#upCard', u => (h.image_url = u)); up('#upHero', u => (h.hero_url = u)); up('#upGal', u => gallery.push(u), true);
  $('#f').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const row = { name: f.name.trim(), title: f.title.trim(), tagline: f.tagline.trim(), body_html: f.body_html, sort: +f.sort || 0, published: !!f.published, image_url: h.image_url || h.hero_url, hero_url: h.hero_url || h.image_url, gallery };
    try {
      if (isNew) { row.slug = slugify(row.title || 'meet-' + row.name); await must(sb.from(K.table).insert(row)); location.hash = '#/' + K.list; }
      else { await must(sb.from(K.table).update(row).eq('id', id)); note('Saved. The website shows it within a minute.'); }
    } catch (er) { note(er.message, false); }
  };
  if (!isNew) $('#del').onclick = async () => { if (confirm(`Delete ${h.name} for good?`)) { await must(sb.from(K.table).delete().eq('id', id)); location.hash = '#/' + K.list; } };
};
ROUTES.hen = editRoute('hen'); ROUTES.chick = editRoute('chick');

/* ---------- notice board posts ---------- */
ROUTES.stories = async () => {
  const rows = await must(sb.from('web_stories').select('*').order('story_date', { ascending: false }));
  shell('stories', `<h2>Notice board</h2><p class="hint">The three newest posts show on the home page.</p><p><a class="btn" href="#/story/new">+ New post</a></p>
    <table><tr><th></th><th>Title</th><th>Date</th><th>Shown</th><th></th></tr>${rows.map(s => `<tr><td><img class="thumb" src="${esc(imgSrc(s.image_url))}" alt=""></td><td><b>${esc(s.title)}</b></td><td>${esc(s.story_date)}</td><td>${s.published ? '<span class="pill">Yes</span>' : '<span class="pill g">Hidden</span>'}</td><td><a class="btn sm" href="#/story/${s.id}">Edit</a></td></tr>`).join('')}</table>`);
};
ROUTES.story = async id => {
  const isNew = id === 'new';
  const s = isNew ? { title: '', text: '', image_url: '', story_date: new Date().toISOString().slice(0, 10), published: true } : await must(sb.from('web_stories').select('*').eq('id', id).single());
  shell('stories', `<h2>${isNew ? 'New post' : 'Edit post'}</h2><p class="hint"><a href="#/stories">← all posts</a></p><div class="card"><form id="f">
    <label>Title</label><input name="title" value="${esc(s.title)}" required><label>Text</label><textarea name="text">${esc(s.text)}</textarea>
    <div class="row"><div><label>Date</label><input type="date" name="story_date" value="${esc(s.story_date)}"></div><div><label><input type="checkbox" name="published" ${s.published ? 'checked' : ''}> Show on the website</label></div></div>
    <label>Picture</label><div class="imgs" id="im"></div><button type="button" class="btn sm ghost" id="up">Choose picture</button>
    <p style="margin-top:24px"><button class="btn">${isNew ? 'Publish' : 'Save changes'}</button> ${isNew ? '' : '<button type="button" class="btn red" id="del">Delete</button>'}</p></form></div>`);
  const paint = () => ($('#im').innerHTML = s.image_url ? `<img class="thumb big" src="${esc(imgSrc(s.image_url))}">` : '<i>none</i>'); paint();
  $('#up').onclick = async () => { const [f] = await pickFiles(); if (!f) return; try { s.image_url = await upload(f); paint(); } catch (e) { note(e.message, false); } };
  $('#f').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const row = { title: f.title.trim(), text: f.text, story_date: f.story_date, published: !!f.published, image_url: s.image_url };
    try { if (isNew) { await must(sb.from('web_stories').insert(row)); location.hash = '#/stories'; } else { await must(sb.from('web_stories').update(row).eq('id', id)); note('Saved.'); } } catch (er) { note(er.message, false); }
  };
  if (!isNew) $('#del').onclick = async () => { if (confirm('Delete this post?')) { await must(sb.from('web_stories').delete().eq('id', id)); location.hash = '#/stories'; } };
};

/* ---------- kids corner gallery (chick pictures shown on the Kids corner page) ---------- */
ROUTES.gallery = async () => {
  const rows = await must(sb.from('web_gallery').select('*').order('sort').order('created_at'));
  shell('gallery', `<h2>Kids corner gallery</h2><p class="hint">Chick pictures for the Kids corner page. Add as many as you like; visitors tap a picture to see it big. Changes save by themselves.</p>
    <p><button class="btn" id="add">+ Add pictures</button></p>
    ${rows.length ? `<table><tr><th></th><th>Words under the picture (optional)</th><th>Order</th><th>Shown</th><th></th></tr>${rows.map(r => `<tr data-id="${r.id}"><td><img class="thumb" src="${esc(r.image_url)}" alt=""></td><td><input data-f="caption" maxlength="200" value="${esc(r.caption)}" placeholder="e.g. Day 3: first wobbly steps"></td><td style="width:96px"><input data-f="sort" type="number" value="${r.sort}"></td><td><input type="checkbox" data-f="published" ${r.published ? 'checked' : ''}></td><td><button class="btn red sm" data-del>Delete</button></td></tr>`).join('')}</table>` : '<div class="card"><p>No pictures yet. Press <b>+ Add pictures</b> and pick one or more photos.</p></div>'}`);
  $('#add').onclick = async () => {
    const files = await pickFiles(true); if (!files.length) return;
    let sort = (rows.at(-1)?.sort || 0);
    try { for (const [i, f] of files.entries()) { note(`Uploading ${i + 1} of ${files.length}…`); await must(sb.from('web_gallery').insert({ image_url: await upload(f), sort: (sort += 10) })); } await render(); note('Added.'); } catch (e) { note(e.message, false); }
  };
  $$('tr[data-id]').forEach(tr => {
    const g = f => $(`[data-f=${f}]`, tr);
    $$('input', tr).forEach(i => (i.onchange = () => inTurn(tr.dataset.id, async () => { try { await must(sb.from('web_gallery').update({ caption: g('caption').value.trim(), sort: +g('sort').value || 0, published: g('published').checked }).eq('id', tr.dataset.id)); note('Saved'); } catch (e) { note(e.message, false); } })));
    $('[data-del]', tr).onclick = async () => { if (confirm('Delete this picture?')) { try { await must(sb.from('web_gallery').delete().eq('id', tr.dataset.id)); render(); } catch (e) { note(e.message, false); } } };
  });
};

/* ---------- cameras ---------- */
ROUTES.cams = async id => {
  if (id) return camTimer(id);
  const rows = await must(sb.from('web_cams').select('*').order('sort'));
  const tier = t => `<select data-f="tier">${[['public', 'Everyone (no sign-up)'], ['premium', 'Premium only']].map(([v, l]) => `<option value="${v}" ${(t === 'free' ? 'public' : t) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  shell('cams', `<h2>Cameras</h2><p class="hint">Paste a YouTube link (or its 11-letter id), or paste the embed code from another camera service. Who can watch is enforced by the database: the link is only sent to people allowed to see it. <b>Timer</b> swaps a camera for a picture and a countdown at set times every day (shown in UTC).</p>
    <table id="t"><tr><th>Name</th><th>YouTube link / id</th><th>…or embed code</th><th>Who can watch</th><th>Order</th><th>On</th><th>Timer</th><th></th></tr>${rows.map(c => `<tr data-id="${c.id}"><td><input data-f="title" value="${esc(c.title)}"></td><td><input data-f="youtube_id" value="${esc(c.youtube_id)}"></td><td><input data-f="embed_html" value="${esc(c.embed_html || '')}" placeholder="<iframe src=…>" spellcheck="false"></td><td>${tier(c.tier)}</td><td style="width:80px"><input data-f="sort" type="number" value="${c.sort}"></td><td><input type="checkbox" data-f="active" ${c.active ? 'checked' : ''}></td><td><a class="btn sm ghost" href="#/cams/${c.id}">${onTimes(c).map(b => `${esc(b.from)}–${esc(b.to)}`).join('<br>') || 'Off'}</a></td><td><a href="https://www.youtube.com/watch?v=${esc(c.youtube_id)}" target="_blank" rel="noopener">test</a> <button class="btn red sm" data-del>×</button></td></tr>`).join('')}</table>
    <p><button class="btn sec" id="add">+ Add camera</button></p>`);
  const save = async tr => {
    const g = f => $(`[data-f=${f}]`, tr); const row = { title: g('title').value.trim(), youtube_id: g('youtube_id').value.trim() ? ytId(g('youtube_id').value) : '', embed_html: g('embed_html').value.trim(), tier: g('tier').value, sort: +g('sort').value || 0, active: g('active').checked };
    g('youtube_id').value = row.youtube_id;
    try { await must(sb.from('web_cams').update(row).eq('id', tr.dataset.id)); note('Saved'); } catch (e) { note(e.message, false); }
  };
  $$('tr[data-id]').forEach(tr => { $$('input,select', tr).forEach(i => (i.onchange = () => inTurn(tr.dataset.id, () => save(tr)))); $('[data-del]', tr).onclick = async () => { if (confirm('Delete this camera?')) { await must(sb.from('web_cams').delete().eq('id', tr.dataset.id)); render(); } }; });
  $('#add').onclick = async () => { await must(sb.from('web_cams').insert({ slug: 'cam-' + Date.now().toString(36), title: 'New camera', youtube_id: '', tier: 'premium', sort: (rows.at(-1)?.sort || 0) + 10 })); render(); };
};

/* ---------- camera timer: daily rest times ---------- */
const onTimes = c => (Array.isArray(c.breaks) ? c.breaks : []).filter(b => b.on);
/** What a UTC time is on the clock in the UK today (one hour later in summer). */
const ukTime = t => { const d = new Date(); d.setUTCHours(+t.slice(0, 2), +t.slice(3), 0, 0); return d.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }); };
const REST = {
  night: { on: true, from: '22:00', to: '06:30', title: 'The hens have gone to sleep', text: 'Sweet dreams! This camera wakes up by itself in the morning.', image: '', timer: true },
  clean: { on: true, from: '09:00', to: '09:30', title: 'We are cleaning the coop', text: 'Fresh bedding for everyone. We will be back soon.', image: '', timer: true },
};
async function camTimer(id) {
  const rows = await must(sb.from('web_cams').select('*').order('sort')), cam = rows.find(c => c.id === id);
  if (!cam) { location.hash = '#/cams'; return; }
  const list = (Array.isArray(cam.breaks) ? cam.breaks : []).map(b => ({ ...b })), others = rows.filter(c => c.id !== id);
  shell('cams', `<p><a href="#/cams">← all cameras</a></p><h2>${esc(cam.title)}: timer</h2>
    <p class="hint">Every day, between these times, visitors see your picture, words and a countdown instead of the video. It switches over and back by itself. Use one time for the night and another one for cleaning if you like.</p>
    <form id="f"><div id="list"></div><p><button type="button" class="btn sec" data-add="night">+ Night time</button> <button type="button" class="btn sec" data-add="clean">+ Cleaning time</button></p>
    ${others.length ? `<details class="card"><summary>Use the same timer on other cameras</summary><p class="hint">Saving replaces the timer of every camera you tick here.</p>${others.map(c => `<label class="opt"><input type="checkbox" name="also" value="${c.id}"> ${esc(c.title)}</label>`).join('')}</details>` : ''}
    <p><button class="btn" id="save">Save timer</button></p></form>`);
  const f = $('#f');
  const paintOne = (n, card) => {
    const b = list[n], ok = b.from && b.to && b.from !== b.to;
    const mins = ok ? ((+b.to.slice(0, 2) * 60 + +b.to.slice(3)) - (+b.from.slice(0, 2) * 60 + +b.from.slice(3)) + 1440) % 1440 : 0, h = Math.floor(mins / 60), m = mins % 60;
    $('.when', card).textContent = !ok ? 'Choose two different times.' : `${[h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ')}${b.to < b.from ? ', past midnight' : ''}. UK clock today: ${ukTime(b.from)} to ${ukTime(b.to)}.`;
    $('.tog span:last-child', card).textContent = b.on ? 'On' : 'Off'; $('.rm', card).hidden = !b.image;
    $('.prev', card).innerHTML = `${b.image ? `<img src="${esc(imgSrc(b.image))}" alt=""><i></i>` : ''}<div><b>${esc(b.title || 'This camera is resting')}</b><span>${esc(b.text)}</span>${b.timer ? `<p class="cdp">${[[h, 'hours'], [m, 'min'], [0, 'sec']].map(([v, t]) => `<em>${String(v).padStart(2, '0')}<small>${t}</small></em>`).join('')}</p>` : ''}</div>`;
  };
  const draw = () => {
    $('#list').innerHTML = list.map((b, n) => `<div class="card rest" data-n="${n}"><div class="top">${toggle('on' + n, b.on, b.on ? 'On' : 'Off')}<button type="button" class="btn red sm del">Remove</button></div>
      <div class="two"><div><label>Video stops at (UTC)</label><input type="time" data-f="from" value="${esc(b.from)}" required></div><div><label>Video is back at (UTC)</label><input type="time" data-f="to" value="${esc(b.to)}" required></div></div><p class="hint when"></p>
      <label>Title</label><input data-f="title" maxlength="80" value="${esc(b.title)}"><label>Text</label><textarea data-f="text" maxlength="300" style="min-height:70px">${esc(b.text)}</textarea>
      <label class="opt"><input type="checkbox" data-f="timer" ${b.timer ? 'checked' : ''}> Show the countdown</label>
      <p><button type="button" class="btn sm ghost up">Choose background picture</button> <button type="button" class="btn sm ghost rm">No picture</button></p><div class="prev"></div></div>`).join('') || '<div class="card">No times yet: this camera always shows its video.</div>';
    $$('.rest').forEach(card => {
      const n = +card.dataset.n, b = list[n]; paintOne(n, card);
      card.oninput = () => { b.on = $('[role=switch]', card).checked; $$('[data-f]', card).forEach(i => (b[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value)); paintOne(n, card); };
      $('.del', card).onclick = () => { list.splice(n, 1); draw(); };
      $('.up', card).onclick = async () => { const [p] = await pickFiles(); if (!p) return; note('Uploading…'); try { b.image = await upload(p); paintOne(n, card); note('Uploaded. Press Save timer to keep it.'); } catch (e) { note(e.message, false); } };
      $('.rm', card).onclick = () => { b.image = ''; paintOne(n, card); };
    });
    $$('[data-add]').forEach(a => (a.disabled = list.length >= 6)); nameBoxes();
  };
  draw();
  $$('[data-add]').forEach(a => (a.onclick = () => { list.push({ ...REST[a.dataset.add] }); draw(); $('.rest:last-child').scrollIntoView({ behavior: 'smooth', block: 'center' }); }));
  f.onsubmit = async e => {
    e.preventDefault();
    if (list.some(b => b.from === b.to)) return note('Start and end can not be the same time.', false);
    const breaks = list.map(b => ({ on: !!b.on, from: b.from.slice(0, 5), to: b.to.slice(0, 5), title: b.title.trim(), text: b.text.trim(), image: b.image || '', timer: !!b.timer }));
    const also = $$('[name=also]:checked'), ids = [id, ...also.map(i => i.value)];
    const busy = also.map(i => others.find(c => c.id === i.value)).filter(c => c.breaks?.length).map(c => c.title);
    if (busy.length && !confirm(`Replace the timer of ${busy.join(', ')}?`)) return;
    $('#save').disabled = true;
    try {
      const done = await must(sb.from('web_cams').update({ breaks }).in('id', ids).select('id'));
      if (done.length !== ids.length) throw new Error('It was not saved. Please log out, log in again and retry.');
      also.forEach(i => { others.find(c => c.id === i.value).breaks = breaks; i.checked = false; });
      note(`Saved${ids.length > 1 ? ` on ${ids.length} cameras` : ''}. Visitors see it within a minute.`);
    } catch (x) { note(x.message, false); }
    $('#save').disabled = false; scrollTo(0, 0);
  };
}

/* ---------- pages & links (every link / picture / text / YouTube id on the website) ---------- */
let contentTab = 'link', contentQ = '';
const IN_CARD = new Set(['home.video.81448ad2', 'home.text.d819faa9', 'home.text.741d8529']); // edited under "Home card" now
ROUTES.content = async () => {
  let rows = await must(sb.from('web_content').select('*').order('sort').limit(2000));
  if (!rows.length) { await syncContent(); rows = await must(sb.from('web_content').select('*').order('sort').limit(2000)); }
  const KINDS = [['link', 'Links'], ['image', 'Pictures'], ['video', 'YouTube videos'], ['text', 'Words']];
  const draw = () => {
    const q = contentQ.toLowerCase();
    const list = rows.filter(r => !IN_CARD.has(r.key) && r.kind === contentTab && (!q || (r.label + ' ' + r.default_value + ' ' + r.value + ' ' + r.page).toLowerCase().includes(q)));
    const groups = {}; for (const r of list) (groups[r.page] ||= []).push(r);
    $('#list').innerHTML = Object.keys(groups).map(p => `<details ${q ? 'open' : ''}><summary>${esc(p)} <span class="pill g">${groups[p].length}</span></summary>${groups[p].map(r => `<div class="item" data-key="${esc(r.key)}"><div><div class="lab">${esc(r.label)}</div><div class="def">now on site: ${esc(r.value || r.default_value)}</div></div>
      <div>${r.kind === 'image' ? `<img class="thumb" src="${esc(imgSrc(r.value || r.default_value))}"> ` : ''}<input value="${esc(r.value || r.default_value)}" ${r.kind === 'text' ? '' : 'spellcheck="false"'}></div>
      <div>${r.kind === 'image' ? '<button class="btn sm ghost" data-up>Upload</button> ' : ''}<button class="btn sm ghost" data-reset title="Back to the original">↺</button> <span class="ok"></span></div></div>`).join('')}</details>`).join('') || '<p class="hint">Nothing found.</p>';
    $$('.item').forEach(div => {
      const r = rows.find(x => x.key === div.dataset.key), inp = $('input', div), ok = $('.ok', div);
      const put = v => inTurn(r.key, async () => {
        v = r.kind === 'video' ? ytId(v) : v.trim(); const val = v === r.default_value ? '' : v;
        try { await must(sb.from('web_content').update({ value: val, updated_at: new Date().toISOString() }).eq('key', r.key)); r.value = val; inp.value = v; ok.textContent = 'Saved ✓'; setTimeout(() => (ok.textContent = ''), 2000); } catch (e) { ok.textContent = ''; note(e.message, false); }
      });
      inp.onchange = () => put(inp.value);
      $('[data-reset]', div).onclick = () => put(r.default_value);
      $('[data-up]', div)?.addEventListener('click', async () => { const [f] = await pickFiles(); if (f) { try { await put(await upload(f)); draw(); } catch (e) { note(e.message, false); } } });
    });
  };
  shell('content', `<h2>Pages &amp; links</h2><p class="hint">Change any link, picture, YouTube video or line of text on the website. Changes show within a minute.</p>
    <div class="tabs">${KINDS.map(([k, t]) => `<button data-k="${k}" class="${contentTab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    <input id="q" placeholder="Search… e.g. shop, instagram, premium" value="${esc(contentQ)}" style="margin-bottom:16px"><div id="list"></div>
    <p><button class="btn ghost sm" id="sync">Refresh the list from the website</button></p>`);
  $$('.tabs button').forEach(b => (b.onclick = () => { contentTab = b.dataset.k; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); draw(); }));
  $('#q').oninput = e => { contentQ = e.target.value; draw(); };
  $('#sync').onclick = async () => { try { const n = await syncContent(); await render(); note(`${n} items checked.`); } catch (e) { note(e.message, false); } };
  draw();
};
async function syncContent() {
  const res = await fetch(SITE + 'content-manifest.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not read the website list. Is the website published?');
  const items = await res.json();
  // "value" (what was typed here) is left out on purpose: the database keeps it, even if somebody is editing right now
  const rows = items.map(r => ({ key: r.key, page: r.page, kind: r.kind, label: r.label, default_value: r.value.replace('%BASE%', '/'), sort: r.sort }));
  for (let i = 0; i < rows.length; i += 200) await must(sb.from('web_content').upsert(rows.slice(i, i + 200), { onConflict: 'key' }));
  return rows.length;
}

/* ---------- members ---------- */
ROUTES.members = async () => {
  const ms = await must(sb.from('web_memberships').select('*').eq('tier', 'premium').order('updated_at', { ascending: false }).limit(500));
  const ids = ms.map(m => m.user_id);
  const profs = ids.length ? await must(sb.from('profiles').select('id,email,full_name').in('id', ids)) : [];
  const by = Object.fromEntries(profs.map(p => [p.id, p]));
  const pend = await must(sb.from('web_pending_members').select('*').order('created_at', { ascending: false }));
  const events = await must(sb.from('web_subscription_events').select('*').order('at', { ascending: false }).limit(1000));
  let refs = [], affs = [], noBadges = ''; // only for the badges: this page must open without them too
  try { [refs, affs] = await Promise.all([ids.length ? must(sb.from('web_referrals').select('user_id,affiliate_id').in('user_id', ids)) : [], must(sb.rpc('web_admin_affiliates'))]); } catch (e) { noBadges = e.message; }
  const inviter = Object.fromEntries(refs.map(r => [r.user_id, r.affiliate_id])), aff = Object.fromEntries(affs.map(a => [a.user_id, a]));
  const badges = id => (inviter[id] ? `<a class="pill o" href="#/affiliates/${inviter[id]}">Invited by: ${esc(aff[inviter[id]]?.name || aff[inviter[id]]?.email || 'someone')}</a> ` : '') + (aff[id] ? `<a class="pill" href="#/affiliates/${id}">Invites: ${aff[id].signups}</a>` : '');
  const now = Date.now();
  const day = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const cash = (n, cur = 'gbp') => (n == null ? '' : new Intl.NumberFormat('en-GB', { style: 'currency', currency: (cur || 'gbp').toUpperCase() }).format(n));
  const gift = m => !m.stripe_subscription || m.source === 'admin';
  const live = m => ['active', 'trialing'].includes(m.status) || (m.status === 'canceled' && new Date(m.current_period_end) > now); // same rule as web_tier() in the database
  const how = s => ({ web: 'Paid by card', stripe: 'Paid by card', wordpress: 'Paid on old site', admin: 'Given by you' }[s] || s);
  const state = m => gift(m) ? (live(m) ? ['Given by you', ''] : ['Ended', 'g'])
    : ['past_due', 'unpaid'].includes(m.status) ? ['Payment failed', 'o'] : /^incomplete/.test(m.status) ? ['Did not finish paying', 'g']
    : live(m) ? (m.cancel_at_period_end || m.status === 'canceled' ? ['Cancelled, still has access', 'o'] : ['Paying', '']) : ['Ended', 'g'];
  const until = m => !gift(m) && !live(m) && m.status !== "canceled" ? (/^incomplete/.test(m.status) ? "" : "Paused until they pay") : !m.current_period_end ? (live(m) ? 'No end' : '') : (!live(m) ? 'Ended ' : gift(m) || m.cancel_at_period_end || m.status === 'canceled' ? 'Ends ' : 'Renews ') + day(m.ended_at && !live(m) ? m.ended_at : m.current_period_end);
  const KIND = { joined: ['Joined', ''], renewed: ['Paid again', ''], payment_failed: ['Payment failed', 'o'], cancel_requested: ['Cancelled', 'o'], cancel_undone: ['Changed their mind, staying', ''], ended: ['Premium ended', 'g'] };
  const month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const recent = events.filter(e => new Date(e.at) >= month), n = k => recent.filter(e => e.kind === k).length;
  const income = recent.filter(e => ['joined', 'renewed'].includes(e.kind) && e.currency === 'gbp').reduce((t, e) => t + Number(e.amount || 0), 0);
  const stats = [['Paying now', ms.filter(m => state(m)[0] === 'Paying').length], ['Joined this month', n('joined')], ['Cancelled this month', n('cancel_requested')], ['Paid this month', cash(income)]];
  shell('members', `<h2>Members</h2><p class="hint">Two plans: everyone with an account is Free. Premium is paid by card (Stripe keeps it up to date) or given by you here.</p>${noBadges ? `<p class="hint">Invite badges could not be loaded just now (${esc(noBadges)}).</p>` : ''}
    <div class="card"><b>Give or remove Premium</b><p class="hint">Works even if they have no account yet: they get Premium the first time they log in with this email (Google or email).</p>
    <form id="g" class="row"><div><label>Their email</label><input name="email" type="email" required placeholder="name@gmail.com"></div>
    <div><label>Premium</label><select name="what"><option value="forever">Premium, no end date</option><option value="30">Premium for 1 month</option><option value="365">Premium for 1 year</option><option value="none">Remove Premium</option></select></div><div><button class="btn">Apply</button></div></form></div>
    <div class="grid">${stats.map(([t, v]) => `<div class="stat"><b>${esc(v)}</b>${t}</div>`).join('')}</div>
    <h3>Premium members (${ms.length})</h3>
    <div class="wide"><table><tr><th>Member</th><th>Status</th><th>Joined</th><th>Last payment</th><th>Renews or ends</th><th>Cancelled on</th></tr>${ms.map(m => { const [t, c] = state(m); return `<tr><td><b>${esc(by[m.user_id]?.full_name || '')}</b><br>${esc(by[m.user_id]?.email || m.user_id)}${badges(m.user_id) ? '<br>' + badges(m.user_id) : ''}</td><td><span class="pill ${c}">${t}</span></td><td>${esc(day(m.started_at))}</td><td>${m.last_paid_at ? `${esc(day(m.last_paid_at))}<br><small>${esc(cash(m.last_amount))}</small>` : ''}</td><td>${esc(until(m))}</td><td>${esc(day(m.canceled_at))}</td></tr>`; }).join('') || '<tr><td colspan=6>No Premium members yet.</td></tr>'}</table></div>
    <h3>What happened</h3><p class="hint">Every join, payment and cancellation, newest first. It fills in by itself from Stripe. ${events.length ? '<button type="button" class="btn sm ghost" id="csv">Download list (Excel)</button>' : ''}</p>
    <div class="wide"><table><tr><th>When</th><th>Who</th><th>What</th><th>Amount</th><th>Reason</th></tr>${events.slice(0, 200).map(e => `<tr><td>${esc(new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}</td><td>${esc(e.email)}</td><td><span class="pill ${KIND[e.kind]?.[1] ?? ''}">${esc(KIND[e.kind]?.[0] ?? e.kind)}</span></td><td>${esc(cash(e.amount, e.currency))}</td><td>${esc(e.detail)}</td></tr>`).join('') || '<tr><td colspan=5>Nothing yet.</td></tr>'}</table></div>
    ${pend.length ? `<h3>Waiting for their first log in (${pend.length})</h3><table><tr><th>Email</th><th>Until</th><th>How</th><th></th></tr>${pend.map(p => `<tr><td>${esc(p.email)}</td><td>${esc(p.current_period_end?.slice(0, 10) || 'no end')}</td><td>${esc(how(p.source))}</td><td>${p.source === 'admin' ? `<button class="btn sm red" data-unpend="${esc(p.email)}">Remove</button>` : ''}</td></tr>`).join('')}</table><p class="hint">They get Premium automatically the first time they log in with this email.</p>` : ''}`);
  $('#csv')?.addEventListener('click', () => {
    // a leading = + - @ would run as a formula in Excel
    const cell = v => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const csv = [['When', 'Email', 'What', 'Amount', 'Currency', 'Reason'], ...events.map(e => [e.at.slice(0, 16).replace('T', ' '), e.email, KIND[e.kind]?.[0] ?? e.kind, e.amount, e.currency?.toUpperCase(), e.detail])].map(r => r.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'premium-members.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $$('[data-unpend]').forEach(b => (b.onclick = async () => { await must(sb.from('web_pending_members').delete().eq('email', b.dataset.unpend)); render(); }));
  $('#g').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const email = f.email.trim().toLowerCase();
    try {
      const end = f.what === 'forever' || f.what === 'none' ? null : new Date(now + +f.what * 864e5).toISOString();
      // _ and % are wildcards in a database search, so they are escaped and the answer is checked: this must never hit another person
      const p = (await must(sb.from('profiles').select('id,email').ilike('email', email.replace(/[\\%_]/g, '\\$&')).limit(20))).find(x => x.email?.toLowerCase() === email);
      let said, stay = false;
      if (f.what === 'none') {
        if (p) await must(sb.from('web_memberships').upsert({ user_id: p.id, tier: 'free', status: 'inactive', current_period_end: null, cancel_at_period_end: false, source: 'admin', updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
        await must(sb.from('web_pending_members').delete().eq('email', email));
        said = p ? 'Premium removed. If they pay by card, cancel the subscription in Stripe too, or they will still be charged.' : 'Removed.'; stay = !!p;
      } else {
        const row = { tier: 'premium', status: end ? 'canceled' : 'active', current_period_end: end, cancel_at_period_end: !!end, source: 'admin' };
        if (p) await must(sb.from('web_memberships').upsert({ user_id: p.id, ...row, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
        else await must(sb.from('web_pending_members').upsert({ email, status: row.status, current_period_end: end, cancel_at_period_end: !!end, source: 'admin' }, { onConflict: 'email' }));
        said = p ? 'Done. They have Premium now.' : 'Saved. They get Premium when they first log in with this email.';
      }
      await render(); note(said, true, stay); scrollTo(0, 0);
    } catch (er) { note(er.message, false); }
  };
};

/* ---------- affiliates ---------- */
let affShow = 'all';
const gbp = n => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(n) || 0);
const day = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const when = d => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const WAYS = { paypal: 'PayPal', stripe: 'Stripe', payoneer: 'Payoneer', bank: 'Bank transfer', card: 'Card payout' };
const via = m => WAYS[m] || m;
/** One cell of a CSV file. Text that starts like a formula is kept as text, so Excel never runs it. */
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function download(name, rows) {
  const blob = new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const ipList = ips => (ips || []).map(x => `${x.ip} (${x.times}x, last ${day(x.last)})`).join(' | ');
const REWARD = x => (!x.id ? (x.confirmed === false ? 'Email not confirmed' : 'Not paid yet') : x.status === 'clawed_back' ? 'Taken back' : x.status === 'review' ? `${gbp(x.amount)} please check` : `${gbp(x.amount)} earned`);
const KINDS = { first: 'First payment', renewal: 'Renewal', shop: 'Shop order' };
const PROG = { old: 'Old programme', new: 'New programme', none: 'No programme' };

ROUTES.affiliates = async open => {
  if (open === 'settings') return inviteSettings();
  const list = await must(sb.rpc('web_admin_affiliates'));
  const one = open && list.find(a => a.user_id === open);
  if (one) return drawer(one);
  const set = await must(sb.rpc('web_admin_invite_settings'));
  const queue = await must(sb.from('web_affiliate_payouts').select('*').eq('status', 'pending').order('created_at'));
  const SHOW = { all: ['All', () => true], pending: ['Want their money', a => Number(a.requested) > 0], top: ['Top referrers', a => a.converted > 0], flagged: ['Please check', a => a.review > 0 || a.same_ip > 0 || a.blocked || Number(a.available) < 0] };
  const rows = () => { const r = list.filter(SHOW[affShow][1]); return affShow === 'top' ? r.sort((x, y) => y.converted - x.converted) : r; };
  const status = a => (a.blocked ? ['Paused', 'r'] : Number(a.requested) > 0 ? ['Wants payout', 'o'] : a.review > 0 ? [`${a.review} to check`, 'o'] : ['Active', '']);
  shell('affiliates', `<h2>Affiliates</h2><p class="hint">You get an email for each withdrawal request: open the person, check their invites, send the money by hand, then press "Mark as paid" (they get an email too).</p>
    <div class="card inv-now"><div><b>Running now: ${set.running ? PROG[set.running] : 'nothing'}</b><p class="hint">${esc(inviteLine(set))}</p></div><a class="btn sm" href="#/affiliates/settings">Programme settings</a></div>
    ${queue.map(p => `<div class="card" style="border-color:#fb5b12"><b>${esc(p.email)} asked for ${gbp(p.amount_gbp)} by ${via(p.method)}</b><p class="hint" style="margin:4px 0 12px">On ${when(p.created_at)}. Send it to <b>${esc(p.destination)}</b></p>${p.affiliate_id ? `<a class="btn sm" href="#/affiliates/${p.affiliate_id}">Check and pay</a>` : `<button class="btn sm" data-pay="${p.id}">Mark as paid</button> <button class="btn sm ghost" data-no="${p.id}">Refuse</button> Their account was deleted.`}</div>`).join('')}
    <div class="tabs">${Object.entries(SHOW).map(([k, [t, f]]) => `<button data-k="${k}" class="${affShow === k ? 'on' : ''}">${t} (${list.filter(f).length})</button>`).join('')}</div>
    <div class="wide"><table><thead><tr><th>Affiliate</th><th>Code</th><th>Sign-ups</th><th>Paid</th><th>Renewals</th><th>Shop orders</th><th>Available</th><th>Asked for</th><th>Withdrawn</th><th>Same IP</th><th>Status</th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="card"><b>Emails</b><p class="hint" style="margin:4px 0 10px">You get an email when somebody asks for money, and they get one when you mark it as paid. Check that it works:</p><button class="btn sm sec" id="testMail">Send me a test email</button></div>`);
  const draw = () => { $('#rows').innerHTML = rows().map(a => { const [t, c] = status(a); return `<tr><td><a href="#/affiliates/${a.user_id}"><b>${esc(a.name || a.email)}</b></a><br>${esc(a.email)}</td><td>${esc(a.code)}</td><td>${a.signups}</td><td>${a.converted}</td><td>${a.renewals ?? 0}</td><td>${a.shop ?? 0}</td><td>${gbp(a.available)}</td><td>${gbp(a.requested)}</td><td>${gbp(a.withdrawn)}</td><td>${a.same_ip ? `<span class="pill r">${a.same_ip}</span>` : '0'}</td><td><span class="pill ${c}">${t}</span></td></tr>`; }).join('') || '<tr><td colspan=11>Nobody here yet.</td></tr>'; };
  draw(); payButtons();
  $$('.tabs button').forEach(b => (b.onclick = () => { affShow = b.dataset.k; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); draw(); }));
  $('#testMail').onclick = async e => {
    const b = e.currentTarget; b.disabled = true; note('Sending…', true, true);
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(`${__SB_URL__}/functions/v1/web-affiliate-notify`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: __SB_KEY__, Authorization: 'Bearer ' + session?.access_token }, body: JSON.stringify({ test: true }) });
      const j = await r.json().catch(() => ({}));
      if (j.email === 'sent') note(`Sent to ${j.to}. Look in that inbox (and in Spam).`, true, true);
      else if (j.email === 'not set up') note('Emails are not set up yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Supabase > Edge Functions > Secrets.', false);
      else note(j.error || 'The email could not be sent: ' + (j.why || 'unknown error'), false);
    } catch (er) { note(er.message, false); } finally { b.disabled = false; }
  };

  function payButtons() {
    const act = async (id, paid, ask) => {
      const n = prompt(ask, ''); if (n === null) return;
      try { await must(sb.rpc('web_admin_payout', { p_id: id, p_paid: paid, p_note: n })); await render(); note(paid ? 'Marked as paid. They get an email now.' : 'Refused. The money is back in their balance.'); } catch (e) { note(e.message, false); }
    };
    $$('[data-pay]').forEach(b => (b.onclick = () => act(b.dataset.pay, true, 'Have you sent the money? Press OK to mark it as paid. They get an email.\n\nPayment reference (optional, it goes in their email):')));
    $$('[data-no]').forEach(b => (b.onclick = () => act(b.dataset.no, false, 'The money goes back to their balance.\n\nReason (optional, it goes in their email):')));
  }

  async function drawer(a) {
    const d = await must(sb.rpc('web_admin_affiliate', { p_user: a.user_id }));
    const COM = x => [REWARD(x), !x.id ? 'g' : x.status === 'clawed_back' ? 'r' : x.status === 'review' ? 'o' : ''];
    const PAY = { pending: ['Waiting for you', 'o'], paid: ['Paid', ''], rejected: ['Refused', 'g'] };
    // the database sends one line per payment: put the payments of one person together (rewards added by hand have no person)
    const people = [...d.invited.reduce((m, x) => { const k = x.user_id || x.id, p = m.get(k) || { ...x, pays: [] }; if (x.id) p.pays.push(x); return m.set(k, p); }, new Map()).values()];
    const good = d.invited.filter(x => x.status === 'earned'), shared = people.filter(x => x.shared?.length).length;
    shell('affiliates', `<p class="hint"><a href="#/affiliates">← all affiliates</a></p><h2>${esc(a.name || a.email)}</h2><p class="hint">${esc(a.email)} · code ${esc(a.code)} · joined ${day(a.created_at)} ${a.blocked ? '<span class="pill r">Paused</span>' : ''}</p>
      <div class="grid">${[['Sign-ups', a.signups], ['Paid for Premium', a.converted], ['Renewals', a.renewals ?? 0], ['Shop orders', a.shop ?? 0], ['Available', gbp(a.available)], ['Asked for', gbp(a.requested)], ['Withdrawn', gbp(a.withdrawn)]].map(([t, v]) => `<div class="stat"><b>${esc(v)}</b>${t}</div>`).join('')}</div>
      ${d.payouts.filter(p => p.status === 'pending').map(p => `<div class="card" style="border-color:#fb5b12"><b>Asked for ${gbp(p.amount_gbp)} by ${via(p.method)} on ${when(p.created_at)}</b>${Number(a.available) < 0 ? `<p class="msg err"><b>Please refuse this one.</b> ${gbp(-a.available)} of it was taken back after they asked. They can ask again for the right amount.</p>` : ''}
        <p>1. Check their invites below, or press "Download invites and IPs". ${good.length} good reward${good.length === 1 ? '' : 's'}, ${gbp(good.reduce((t, x) => t + Number(x.amount), 0))} together. ${gbp(a.withdrawn)} paid out before.${shared ? ` <b style="color:#9b1c1c">${shared} invited ${shared === 1 ? 'person uses' : 'people use'} the same IP as them.</b>` : ''}<br>2. Send ${gbp(p.amount_gbp)} by ${via(p.method)} to <b>${esc(p.destination)}</b> with the note <b>LCN-${esc(p.id.slice(0, 8))}</b>.<br>3. Press "Mark as paid". They get an email that it is done.</p>
        <button class="btn" data-pay="${p.id}">Mark as paid</button> <button class="btn ghost" data-no="${p.id}">Refuse</button></div>`).join('')}
      <h3>People they invited (${people.length}) <button class="btn sm sec" id="csv">Download invites and IPs</button></h3>
      <p class="hint">Their own IP addresses: ${esc(ipList(d.ips)) || 'none saved yet'}</p>
      <div class="wide"><table><tr><th>Person</th><th>Signed up</th><th>IP addresses</th><th>Payments and rewards</th></tr>${people.map(x => `<tr><td><b>${esc(x.name || '')}</b><br>${esc(x.email || (x.user_id || x.kind ? 'Account deleted' : 'Added by hand'))}${x.programme ? `<br><span class="pill g">${PROG[x.programme]}</span>` : ''}${x.invited === false && x.kind === 'shop' ? '<br><span class="pill g">Shop buyer only</span>' : ''}</td><td>${day(x.at)}</td><td>${(x.ips || []).map(i => `<span ${x.shared?.includes(i.ip) ? 'class="pill r" title="The affiliate used this IP too"' : ''}>${esc(i.ip)}</span>`).join('<br>') || '<i>none saved</i>'}</td><td>${x.pays.map(y => { const [t, c] = COM(y); return `<div class="pay"><span class="pill ${c}">${t}</span> ${KINDS[y.kind] || 'By hand'}, ${day(y.paid_at)}${y.buyer_ip ? ` from ${esc(y.buyer_ip)}` : ''}${y.tx?.startsWith('in_') ? ` <a href="https://dashboard.stripe.com/invoices/${encodeURIComponent(y.tx)}" target="_blank" rel="noopener">Stripe invoice</a>` : ''}${y.note ? `<br><small>${esc(y.note)}</small>` : ''}<br>${y.status !== 'earned' ? `<button class="btn sm" data-ok="${y.id}">Approve</button> ` : ''}${y.status !== 'clawed_back' ? `<button class="btn sm red" data-bad="${y.id}">Take back</button>` : ''}</div>`; }).join('') || esc(REWARD(x))}</td></tr>`).join('') || '<tr><td colspan=4>Nobody yet.</td></tr>'}</table></div>
      <h3>Payouts</h3><div class="wide"><table><tr><th>Asked</th><th>Amount</th><th>To</th><th>Status</th><th>Paid on</th><th>Note</th></tr>${d.payouts.map(p => `<tr><td>${day(p.created_at)}</td><td>${gbp(p.amount_gbp)}</td><td>${via(p.method)}: ${esc(p.destination)}</td><td><span class="pill ${PAY[p.status][1]}">${PAY[p.status][0]}</span></td><td>${day(p.paid_at)}</td><td>${esc(p.admin_note)}</td></tr>`).join('') || '<tr><td colspan=6>None yet.</td></tr>'}</table></div>
      <p><button class="btn ${a.blocked ? 'sec' : 'red'}" id="block">${a.blocked ? 'Let them earn again' : 'Pause this affiliate'}</button></p>`);
    payButtons();
    $('#csv').onclick = () => download(`invites-${a.code}-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Who', 'Name', 'Email', 'Signed up', 'Email confirmed', 'Premium', 'Paid on', 'Payment', 'Programme', 'Reward', 'Paid from IP', 'Why', 'Same IP as the affiliate', 'IP addresses (times seen, last seen)'],
      ['AFFILIATE', a.name, a.email, day(a.created_at), '', '', '', '', '', `Available ${gbp(a.available)}, withdrawn ${gbp(a.withdrawn)}`, '', '', '', ipList(d.ips)],
      ...d.invited.map(x => ['Invited', x.name, x.email || 'Account deleted', when(x.at), x.confirmed ? 'yes' : 'no', x.premium || 'no', day(x.paid_at), x.id ? KINDS[x.kind] || 'By hand' : '', PROG[x.programme] || '', REWARD(x), x.buyer_ip, x.note, x.shared?.length ? 'YES: ' + x.shared.join(' ') : 'no', ipList(x.ips)]),
    ]);
    const run = async (fn, said) => { try { await fn(); await render(); note(said); } catch (e) { note(e.message, false); } };
    $$('[data-ok]').forEach(b => (b.onclick = () => run(() => must(sb.rpc('web_admin_commission', { p_id: b.dataset.ok, p_ok: true })), 'Approved.')));
    $$('[data-bad]').forEach(b => (b.onclick = () => confirm('Take this reward back?') && run(() => must(sb.rpc('web_admin_commission', { p_id: b.dataset.bad, p_ok: false })), 'Taken back.')));
    $('#block').onclick = () => (a.blocked || confirm('Pause this affiliate? They can not earn or withdraw until you switch them on again.')) && run(() => must(sb.rpc('web_admin_affiliate_block', { p_user: a.user_id, p_blocked: !a.blocked })), a.blocked ? 'Switched on again.' : 'Paused.');
  }
};

/* ---------- invite programme: which one runs, and every amount and rule ---------- */
const PREMIUM = 5.99;
const ukDay = d => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const ukToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
/** What the choice means in plain words. */
function inviteLine({ value: v, running }) {
  if (v.mode === 'off') return 'New friends give no reward. Friends who already pay keep theirs.';
  if (v.mode === 'old') return 'The new programme is ready but switched off.';
  const then = v.after === 'old' ? 'the old programme runs' : 'nothing runs';
  return running === 'new' ? `Until ${ukDay(v.new.end)}. After that ${then}.`
    : ukToday() < v.new.start ? `The new one starts by itself on ${ukDay(v.new.start)} at midnight UK time and ends after ${ukDay(v.new.end)}.` : `The new one ended after ${ukDay(v.new.end)}, so ${then}.`;
}
async function inviteSettings() {
  const set = await must(sb.rpc('web_admin_invite_settings')), v = set.value;
  const field = (k, label, val, attr = 'type="number" step="0.01" min="0"', hint = '') => `<div><label>${label}</label><input data-f="${k}" ${attr} value="${esc(val ?? '')}">${hint ? `<small>${hint}</small>` : ''}</div>`;
  const monthRow = (a, i) => `<div class="mrow"><span>Paid month ${i + 1}</span><span class="pound">£<input type="number" step="0.01" min="0.01" max="100" data-m value="${esc(a)}" aria-label="Reward for paid month ${i + 1}"></span><button type="button" class="btn sm ghost" data-del aria-label="Remove paid month ${i + 1}">Remove</button></div>`;
  const box = (k, p) => `<div class="card inv" data-p="${k}"><h3>${PROG[k]}</h3>
    ${k === 'new' ? `<div class="row">${field('start', 'First day', p.start, 'type="date"')}${field('end', 'Last day', p.end, 'type="date"')}<div><label>After the last day</label><select data-after><option value="old">Go back to the old programme</option><option value="off">Stop, nothing runs</option></select></div></div><p class="hint">UK days, midnight to midnight. A friend's first Premium payment must fall on one of these days.</p>` : ''}
    <h4>Reward for each paid month of a friend</h4><div class="months">${p.months.map(monthRow).join('')}</div>
    <button type="button" class="btn sm sec" data-add>+ Add a month</button>
    <div class="row">${field('later', 'Every month after that (£)', p.later, undefined, '0 = rewards stop after the last month above')}${field('shop_percent', 'Shop commission (%)', p.shop_percent, 'type="number" step="0.1" min="0" max="50"', 'Of the item price, without delivery. 0 = none')}${field('link_days', 'Link is remembered (days)', p.link_days, 'type="number" step="1" min="1" max="365"')}</div>
    <p class="sum" data-sum role="status"></p>
    <label class="opt"><input type="checkbox" data-ip ${p.ip_limit ? 'checked' : ''}>Lower reward when many friends pay from one internet connection</label>
    <div class="row" data-ipbox ${p.ip_limit ? '' : 'hidden'}>${field('ip_limit', 'Full reward for the first … people', p.ip_limit ?? 5, 'type="number" step="1" min="1" max="1000"')}${field('ip_first', 'After that, first payment gives (£)', p.ip_first ?? 0.5)}</div>
    ${field('title', k === 'new' ? 'Name of the offer (shown on the page)' : 'Name (only you see it)', p.title, 'maxlength="80"')}
    <label>Welcome text on the Invite friends page</label><textarea data-f="intro" maxlength="800">${esc(p.intro)}</textarea><small>{max} becomes the most one friend can bring. An empty line starts a new paragraph.</small>
    <label>Extra terms (optional)</label><textarea data-f="extra" maxlength="3000" class="short">${esc(p.extra)}</textarea></div>`;
  const mode = (k, t, d) => `<label class="pick"><input type="radio" name="mode" value="${k}" ${v.mode === k ? 'checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`;
  shell('affiliates', `<p class="hint"><a href="#/affiliates">← all affiliates</a></p><h2>Programme settings</h2>
    <p class="hint">Running now: <b>${set.running ? PROG[set.running] : 'nothing'}</b>. ${esc(inviteLine(set))}</p>
    <div class="card"><h3>Which programme?</h3><div class="picks">${mode('old', 'Old programme', 'No end date')}${mode('new', 'New programme', 'Between its first and last day')}${mode('off', 'Off', 'No rewards for new friends')}</div>
      <p class="hint">Friends who already pay always keep the rewards that were running at their first payment.</p></div>
    ${box('new', v.new)}${box('old', v.old)}
    <div class="card"><h3>Withdrawals</h3><div class="row"><div><label>Smallest withdrawal (£)</label><input id="wMin" type="number" step="0.01" min="1" max="500" value="${esc(v.withdraw.min)}"></div><div><label>Payout days of the month</label><input id="wDays" value="${esc(v.withdraw.days.join(', '))}"><small>Like 1, 15. Empty = no fixed days. You send the money yourself.</small></div></div>
      <p><b>Ways to be paid</b></p>${Object.entries(WAYS).map(([k, t]) => `<label class="opt"><input type="checkbox" data-way="${k}" ${v.withdraw.methods.includes(k) ? 'checked' : ''}>${t}</label>`).join('')}
      <p class="hint">Only switch on what you can really send. For card payouts people leave their email and you write to them: card numbers are never saved here.</p></div>
    <p class="inv-save"><button class="btn" id="save">Save settings</button> <a class="btn ghost" href="${esc(SITE)}invite-friends/" target="_blank" rel="noopener">See the page ↗</a></p>
    ${set.saved_by ? `<p class="hint">Last saved ${when(set.saved_at)} by ${esc(set.saved_by)}.</p>` : ''}`);
  $('[data-after]').value = v.after;
  const n = el => (el.value.trim() === '' ? null : Number(el.value));
  const read = k => {
    const b = $(`[data-p=${k}]`), f = x => $(`[data-f=${x}]`, b), ip = $('[data-ip]', b).checked;
    return { title: f('title').value, intro: f('intro').value, extra: f('extra').value, months: $$('[data-m]', b).map(n), later: n(f('later')), shop_percent: n(f('shop_percent')), link_days: n(f('link_days')), ip_limit: ip ? n(f('ip_limit')) : null, ip_first: ip ? n(f('ip_first')) : null, ...(k === 'new' && { start: f('start').value, end: f('end').value }) };
  };
  const tell = b => { // what this costs, while they type
    const p = read(b.dataset.p), el = $('[data-sum]', b), total = p.months.reduce((t, a) => t + (a || 0), 0), high = [...p.months, p.later].some(a => a > PREMIUM), many = `${p.months.length} month${p.months.length === 1 ? '' : 's'}`;
    el.className = 'sum' + (high ? ' bad' : '');
    el.textContent = high ? `Careful: a reward above ${gbp(PREMIUM)} is never paid, because it is more than the friend pays.`
      : p.later > 0 ? `One friend brings ${gbp(total)} in ${many}, then ${gbp(p.later)} every month with no end.`
      : `One friend brings at most ${gbp(total)}, out of the ${gbp(PREMIUM * p.months.length)} they pay in ${many}.`;
  };
  $$('.inv').forEach(b => {
    const rows = $('.months', b), redraw = list => { rows.innerHTML = list.map(monthRow).join(''); tell(b); };
    b.addEventListener('input', () => tell(b)); tell(b);
    b.addEventListener('click', e => {
      const list = $$('[data-m]', rows).map(i => i.value);
      if (e.target.closest('[data-add]') && list.length < 24) { redraw([...list, list[list.length - 1] || 0.5]); $$('[data-m]', rows).pop().focus(); }
      const del = e.target.closest('[data-del]'); if (!del) return;
      if (list.length === 1) return note('Keep at least one month.', false);
      list.splice($$('[data-del]', rows).indexOf(del), 1); redraw(list);
    });
    $('[data-ip]', b).onchange = e => { $('[data-ipbox]', b).hidden = !e.target.checked; };
  });
  $('#save').onclick = async () => {
    const value = { mode: $('[name=mode]:checked').value, after: $('[data-after]').value, old: read('old'), new: read('new'), withdraw: { min: n($('#wMin')), days: $('#wDays').value.split(/[^0-9]+/).filter(Boolean).map(Number), methods: $$('[data-way]:checked').map(i => i.dataset.way) } };
    if (value.mode === 'new' && value.new.end && value.new.end < ukToday() && !confirm('The last day of the new programme is already over, so it will not run. Save anyway?')) return;
    if (value.mode !== v.mode && !confirm({ old: 'Switch to the old programme?', new: `Switch to the new programme? It runs from ${ukDay(value.new.start)} to ${ukDay(value.new.end)}.`, off: 'Switch the programme off? New friends will give no reward.' }[value.mode])) return;
    $('#save').disabled = true;
    try { await must(sb.rpc('web_admin_invite_save', { p_id: set.id, p_value: value })); await render(); note('Saved. The website shows it now.'); }
    catch (e) { note(e.message, false); $('#save').disabled = false; }
    scrollTo(0, 0);
  };
}

/* ---------- the card on the home page ---------- */
const localTime = iso => { const d = new Date(iso); if (!iso || isNaN(d)) return ''; d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
ROUTES.card = async () => {
  const c = { show: true, label: '', title: '', text: '', timer: false, to: '', done: '', media: 'none', video: '', image: '', every: 5, ...(await setting('home_card')) };
  let pics = (Array.isArray(c.images) ? c.images : c.image ? [c.image] : []).filter(Boolean);
  const pick = (v, t) => `<label class="opt"><input type="radio" name="media" value="${v}" ${c.media === v ? 'checked' : ''}> ${t}</label>`;
  shell('card', `<h2>Home card</h2><p class="hint">The big card on the home page: use it for a countdown, new chicks, or any news. Leave a box empty to hide that line.</p>
    <form id="f"><div class="card">${toggle('show', c.show !== false, 'Show this card on the home page')}</div>
    <div class="card"><b>Words</b>
      <label>Small orange label</label><input name="label" maxlength="60" value="${esc(c.label)}" placeholder="e.g. New chicks coming">
      <label>Title</label><input name="title" maxlength="120" value="${esc(c.title)}" required>
      <label>Text</label><textarea name="text" maxlength="600" style="min-height:100px">${esc(c.text)}</textarea><p class="hint" style="margin:6px 0 0">Write {date} and the website puts the countdown date there.</p></div>
    <div class="card">${toggle('timer', c.timer, 'Show a countdown')}
      <div id="timerBox"><label>Counts down to (your computer's time)</label><input type="datetime-local" name="to" value="${esc(localTime(c.to))}">
      <label>Words when it reaches zero</label><input name="done" maxlength="200" value="${esc(c.done)}"></div></div>
    <div class="card"><b>Pictures or live video</b><p>${pick('video', 'Live video')} ${pick('image', 'Pictures')} ${pick('none', 'Nothing')}</p>
      <div id="videoBox"><label>YouTube link (or another https video link)</label><input name="video" value="${esc(c.video)}" placeholder="https://www.youtube.com/live/…" spellcheck="false"></div>
      <div id="imageBox"><p class="hint" style="margin:0">Add one picture, or several: with more than one they change by themselves with a soft fade. The first one shows first.</p>
        <div class="imgs" id="im"></div><button type="button" class="btn sm ghost" id="up">Add pictures</button>
        <label>Change picture every</label><select name="every">${[3, 5, 8, 10, 15].map(n => `<option value="${n}" ${Number(c.every) === n ? 'selected' : ''}>${n} seconds</option>`).join('')}</select></div></div>
    <p><button class="btn">Save card</button> <a class="btn ghost" href="${esc(SITE)}" target="_blank" rel="noopener">See the home page ↗</a></p></form>`);
  const f = $('#f'), val = () => Object.fromEntries(new FormData(f));
  const paint = () => {
    const v = val(); $('#timerBox').hidden = !v.timer; $('#videoBox').hidden = v.media !== 'video'; $('#imageBox').hidden = v.media !== 'image';
    $('#im').innerHTML = pics.map((u, n) => `<div class="im"><img class="thumb big" src="${esc(imgSrc(u))}" alt="Picture ${n + 1}"><button type="button" data-rm="${n}" aria-label="Remove picture ${n + 1}">✕</button>
      <div class="mv">${n ? `<button type="button" class="btn sm ghost" data-mv="${n}" data-to="-1" aria-label="Move picture ${n + 1} earlier">←</button>` : ''}${n < pics.length - 1 ? `<button type="button" class="btn sm ghost" data-mv="${n}" data-to="1" aria-label="Move picture ${n + 1} later">→</button>` : ''}</div></div>`).join('') || '<i>none yet</i>';
    $$('[data-rm]').forEach(b => (b.onclick = () => { pics.splice(+b.dataset.rm, 1); paint(); note('Removed. Press Save card to keep it.'); }));
    $$('[data-mv]').forEach(b => (b.onclick = () => { const n = +b.dataset.mv, m = n + +b.dataset.to; [pics[n], pics[m]] = [pics[m], pics[n]]; paint(); }));
  };
  paint(); f.onchange = paint;
  $('#up').onclick = async () => {
    const files = await pickFiles(true); if (!files.length) return;
    try { for (const [n, p] of files.entries()) { note(`Uploading ${n + 1} of ${files.length}…`, true, true); pics.push(await upload(p)); paint(); } note('Uploaded. Press Save card to keep them.'); } catch (e) { note(e.message, false); }
  };
  f.onsubmit = async e => {
    e.preventDefault(); const v = val(), stop = m => { note(m, false); scrollTo(0, 0); };
    const to = v.to ? new Date(v.to) : null, video = v.video.trim();
    if (v.timer && (!to || isNaN(to))) return stop('Choose the date and time to count down to.');
    if (v.media === 'video' && !/^https:\/\//.test(video) && !/^[\w-]{11}$/.test(video)) return stop('Paste a full video link that starts with https://');
    if (v.media === 'image' && !pics.length) return stop('Add a picture first, or pick "Nothing".');
    try {
      await saveSetting('home_card', 'Home', { show: !!v.show, label: v.label.trim(), title: v.title.trim(), text: v.text.trim(), timer: !!v.timer, to: to && !isNaN(to) ? to.toISOString() : '', done: v.done.trim(), media: v.media, video, images: pics, image: pics[0] || '', every: Number(v.every) || 5 });
      note(v.show ? 'Saved. The home page shows it now.' : 'Saved. The card is hidden now.'); scrollTo(0, 0);
    } catch (er) { stop(er.message); }
  };
};
ROUTES.countdown = ROUTES.card; // old bookmark

/* ---------- maintenance mode ---------- */
ROUTES.maintenance = async () => {
  const m = { on: false, title: '', subtitle: '', image: '', ...(await setting('maintenance')) };
  shell('maintenance', `<h2>Maintenance</h2><p class="hint">While it is on, every page of the website shows this message instead. The shop and this admin panel stay open.</p>
    <div class="card" id="sw">${toggle('on', m.on, 'Maintenance mode')}<p class="hint" id="st" style="margin:10px 0 0"></p></div>
    <form id="f"><div class="card"><label>Title</label><input name="title" maxlength="120" value="${esc(m.title)}" required>
      <label>Subtitle</label><textarea name="subtitle" maxlength="600" style="min-height:90px">${esc(m.subtitle)}</textarea>
      <label>Background picture</label><button type="button" class="btn sm ghost" id="up">Choose picture</button> <button type="button" class="btn sm ghost" id="rm">No picture</button></div>
    <p><button class="btn">Save words and picture</button></p></form>
    <h3>What visitors see</h3><div class="prev" id="pv"></div>`);
  const f = $('#f'), box = $('input[name=on]');
  const now = () => { const v = Object.fromEntries(new FormData(f)); return { ...m, title: v.title.trim(), subtitle: v.subtitle.trim() }; };
  const paint = () => {
    const v = now(); $('#st').textContent = m.on ? 'ON: visitors cannot see the website.' : 'Off: the website is open.'; $('#sw').style.borderColor = m.on ? '#c0392b' : ''; box.checked = m.on;
    $('#pv').innerHTML = `${v.image ? `<img src="${esc(imgSrc(v.image))}" alt=""><i></i>` : ''}<div><b>${esc(v.title)}</b><span>${esc(v.subtitle)}</span></div>`; $('#rm').hidden = !m.image;
  };
  paint(); f.oninput = paint;
  const save = async (v, msg) => { try { await saveSetting('maintenance', 'Every page', v); Object.assign(m, v); note(msg); } catch (e) { note(e.message, false); } paint(); };
  box.onchange = async () => {
    const on = box.checked;
    if (on && !confirm('Close the website for all visitors now? They will see the maintenance message.')) return paint();
    box.disabled = true; await save({ ...now(), on }, on ? 'Maintenance mode is ON.' : 'The website is open again.'); box.disabled = false;
  };
  $('#up').onclick = async () => { const [p] = await pickFiles(); if (!p) return; note('Uploading…'); try { m.image = await upload(p); paint(); note('Uploaded. Press Save to keep it.'); } catch (e) { note(e.message, false); } };
  $('#rm').onclick = () => { m.image = ''; paint(); };
  f.onsubmit = e => { e.preventDefault(); save(now(), 'Saved.'); };
};

/* ---------- messages + newsletter ---------- */
ROUTES.messages = async () => {
  const [msgs, subs] = await Promise.all([must(sb.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(200)), sb.from('newsletter_subscribers').select('*').order('created_at', { ascending: false }).limit(500)]);
  shell('messages', `<h2>Messages</h2><p class="hint">From the Contact Us form on the website and the shop.</p>
    ${msgs.map(m => `<div class="card" style="${m.is_read ? 'opacity:.7' : 'border-color:#fb5b12'}"><b>${esc(m.name)}</b> &lt;${esc(m.email)}&gt; <small>${new Date(m.created_at).toLocaleString('en-GB')}</small><p style="white-space:pre-wrap">${esc(m.message)}</p>
    <a class="btn sm" href="mailto:${esc(m.email)}">Reply</a> <button class="btn sm ghost" data-read="${m.id}">${m.is_read ? 'Mark unread' : 'Mark read'}</button> <button class="btn sm red" data-del="${m.id}">Delete</button></div>`).join('') || '<p>No messages yet.</p>'}
    <h3>Newsletter sign-ups (${subs.data?.length ?? '–'})</h3><div class="card">${subs.error ? 'Could not load the list. Please refresh the page.' : subs.data.map(s => esc(s.email)).join('<br>') || 'None yet.'}</div>`);
  $$('[data-read]').forEach(b => (b.onclick = async () => { const m = msgs.find(x => x.id === b.dataset.read); await must(sb.from('contact_messages').update({ is_read: !m.is_read }).eq('id', m.id)); render(); }));
  $$('[data-del]').forEach(b => (b.onclick = async () => { if (confirm('Delete this message?')) { await must(sb.from('contact_messages').delete().eq('id', b.dataset.del)); render(); } }));
};

/* ---------- Stripe ---------- */
ROUTES.settings = async () => {
  shell('settings', `<h2>Payments (Stripe)</h2><p class="hint">Premium (£5.99 a month) and the shop both pay into your Stripe account.</p>
    <div class="card"><table id="st"><tr><td>Checking…</td></tr></table>
    <p style="margin:18px 0 0"><button class="btn" id="test">Test my payments</button> <button class="btn ghost" id="sync">Re-read members from Stripe</button> <button class="btn ghost" id="init">Connect Stripe again</button></p></div>
    <p class="hint">"Test my payments" opens real payment pages and closes them again. Nobody is charged. If anything is red, send a picture of this page to your developer.</p>`);
  const call = async action => {
    const btns = $$('button'); btns.forEach(b => (b.disabled = true)); $('#st').innerHTML = '<tr><td>Working… this can take half a minute.</td></tr>';
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(`${__SB_URL__}/functions/v1/web-setup`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: __SB_KEY__, Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ action }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'That did not work.');
      const bad = v => /error|failed|missing|not |^no\b|: no\b|test key|switched off/i.test(v);
      $('#st').innerHTML = Object.entries(j).map(([k, v]) => `<tr><td>${esc(k)}</td><td><span class="pill ${bad(String(v)) ? 'r' : ''}">${esc(v)}</span></td></tr>`).join('');
    } catch (e) { $('#st').innerHTML = `<tr><td class="msg err">${esc(e.message)}</td></tr>`; }
    btns.forEach(b => (b.disabled = false));
  };
  $('#test').onclick = () => call('test'); $('#sync').onclick = () => call('sync'); $('#init').onclick = () => call('init'); call('status');
};

/* ---------- start ---------- */
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginScreen();
  const { data: p, error } = await sb.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
  if (error) { // no answer is not a "no": stay signed in and let them try again
    app.innerHTML = '<div class="login"><h1>Website admin</h1><p>Could not check your account just now. Please check your internet.</p><p><button class="btn" id="retry">Try again</button></p></div>';
    $('#retry').onclick = start; return;
  }
  if (p?.role !== 'admin') { await sb.auth.signOut(); return loginScreen('This account is not an admin.'); }
  addEventListener('hashchange', render); render();
}
start();
