/* global __SB_URL__, __SB_KEY__, __SITE_URL__ */
import { createClient } from '@supabase/supabase-js';

// Same Supabase project and the same saved sign-in as the shop admin (both on littlechicknest.github.io), so the LCN/Shop switch needs no second log in.
const sb = createClient(__SB_URL__, __SB_KEY__, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const SHOP_ADMIN = 'https://littlechicknest.github.io/admin/';
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, r = app) => r.querySelector(s);
const $$ = (s, r = app) => [...r.querySelectorAll(s)];
const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-') || 'item';
const ytId = v => (String(v).match(/(?:v=|youtu\.be\/|embed\/|live\/)([\w-]{11})/) || String(v).match(/^([\w-]{11})$/) || [])[1] || String(v).trim();
const imgSrc = u => (!u ? '' : /^(https?:)?\/\//.test(u) ? u : __SITE_URL__ + u.replace(/^\//, ''));

function note(text, ok = true, where = $('#note')) { if (!where) return; where.className = 'msg ' + (ok ? 'ok' : 'err'); where.textContent = text; where.hidden = false; if (ok) setTimeout(() => (where.hidden = true), 3500); }
async function must(promise) { const r = await promise; if (r.error) throw new Error(r.error.message); return r.data; }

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

/* ---------- shell + router ---------- */
const NAV = [['home', 'Home'], ['countdown', 'Countdown'], ['hens', 'Hens'], ['chicks', 'Chicks'], ['gallery', 'Kids corner gallery'], ['stories', 'Notice board'], ['cams', 'Cameras'], ['content', 'Pages & links'], ['members', 'Members'], ['messages', 'Messages'], ['settings', 'Payments (Stripe)']];
function shell(active, html) {
  app.innerHTML = `<div class="shell"><nav class="side"><h1>Little Chick Nest<small>Website admin</small></h1>
    <div class="switch" role="group" aria-label="Which admin"><span aria-current="page">LCN website</span><a href="${SHOP_ADMIN}">Shop</a></div>
    ${NAV.map(([k, t]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}">${t}</a>`).join('')}
    <a class="out" href="${esc(__SITE_URL__)}" target="_blank" rel="noopener">View website ↗</a><a class="out" href="#" id="logout">Log out</a></nav>
    <main class="main"><div id="note" class="msg" hidden></div>${html}</main></div>`;
  $('#logout').onclick = async e => { e.preventDefault(); await sb.auth.signOut(); location.reload(); };
}
const ROUTES = {};
async function render() {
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
  $('#g').onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  $('form').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const { error } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
    error ? loginScreen('That email and password do not match.') : start();
  };
}

/* ---------- home ---------- */
ROUTES.home = async () => {
  const count = async (t, q) => { let r = sb.from(t).select('*', { count: 'exact', head: true }); if (q) r = q(r); return (await r).count ?? 0; };
  const [hens, stories, cams, prem, free, msgs, subs] = await Promise.all([
    count('web_hens'), count('web_stories'), count('web_cams'), count('web_memberships', r => r.eq('tier', 'premium').in('status', ['active', 'trialing'])),
    count('profiles'), count('contact_messages', r => r.eq('is_read', false)), count('newsletter_subscribers')]);
  shell('home', `<h2>Welcome back</h2><p class="hint">Everything for littlechicknest.com in one place.</p>
    <div class="grid">${[['Hens', hens, 'hens'], ['Notice board posts', stories, 'stories'], ['Cameras', cams, 'cams'], ['Premium members', prem, 'members'], ['Accounts (free + premium)', free, 'members'], ['Unread messages', msgs, 'messages'], ['Newsletter sign-ups', subs, 'messages']].map(([t, n, l]) => `<a class="stat" style="text-decoration:none;color:inherit" href="#/${l}"><b>${n}</b>${t}</a>`).join('')}</div>
    <div class="card"><b>Quick jobs</b><p><a class="btn" href="#/hen/new">Add a hen</a> <a class="btn" href="#/chick/new">Add a chick</a> <a class="btn sec" href="#/gallery">Add chick pictures to Kids corner</a> <a class="btn sec" href="#/countdown">Start a countdown</a> <a class="btn sec" href="#/story/new">Write a notice-board post</a> <a class="btn ghost" href="#/content">Change a link or picture</a> <a class="btn ghost" href="#/cams">Change a camera</a></p></div>`);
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
    try { for (const [i, f] of files.entries()) { note(`Uploading ${i + 1} of ${files.length}…`); await must(sb.from('web_gallery').insert({ image_url: await upload(f), sort: (sort += 10) })); } note('Added.'); render(); } catch (e) { note(e.message, false); }
  };
  $$('tr[data-id]').forEach(tr => {
    const g = f => $(`[data-f=${f}]`, tr);
    $$('input', tr).forEach(i => (i.onchange = async () => { try { await must(sb.from('web_gallery').update({ caption: g('caption').value.trim(), sort: +g('sort').value || 0, published: g('published').checked }).eq('id', tr.dataset.id)); note('Saved'); } catch (e) { note(e.message, false); } }));
    $('[data-del]', tr).onclick = async () => { if (confirm('Delete this picture?')) { try { await must(sb.from('web_gallery').delete().eq('id', tr.dataset.id)); render(); } catch (e) { note(e.message, false); } } };
  });
};

/* ---------- cameras ---------- */
ROUTES.cams = async () => {
  const rows = await must(sb.from('web_cams').select('*').order('sort'));
  const tier = t => `<select data-f="tier">${[['public', 'Everyone (no sign-up)'], ['premium', 'Premium only']].map(([v, l]) => `<option value="${v}" ${(t === 'free' ? 'public' : t) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  shell('cams', `<h2>Cameras</h2><p class="hint">Paste a YouTube link (or its 11-letter id), or paste the embed code from another camera service. Who can watch is enforced by the database: the link is only sent to people allowed to see it.</p>
    <table id="t"><tr><th>Name</th><th>YouTube link / id</th><th>…or embed code</th><th>Who can watch</th><th>Order</th><th>On</th><th></th></tr>${rows.map(c => `<tr data-id="${c.id}"><td><input data-f="title" value="${esc(c.title)}"></td><td><input data-f="youtube_id" value="${esc(c.youtube_id)}"></td><td><input data-f="embed_html" value="${esc(c.embed_html || '')}" placeholder="<iframe src=…>" spellcheck="false"></td><td>${tier(c.tier)}</td><td style="width:80px"><input data-f="sort" type="number" value="${c.sort}"></td><td><input type="checkbox" data-f="active" ${c.active ? 'checked' : ''}></td><td><a href="https://www.youtube.com/watch?v=${esc(c.youtube_id)}" target="_blank" rel="noopener">test</a> <button class="btn red sm" data-del>×</button></td></tr>`).join('')}</table>
    <p><button class="btn sec" id="add">+ Add camera</button></p>`);
  const save = async tr => {
    const g = f => $(`[data-f=${f}]`, tr); const row = { title: g('title').value.trim(), youtube_id: g('youtube_id').value.trim() ? ytId(g('youtube_id').value) : '', embed_html: g('embed_html').value.trim(), tier: g('tier').value, sort: +g('sort').value || 0, active: g('active').checked };
    g('youtube_id').value = row.youtube_id;
    try { await must(sb.from('web_cams').update(row).eq('id', tr.dataset.id)); note('Saved'); } catch (e) { note(e.message, false); }
  };
  $$('tr[data-id]').forEach(tr => { $$('input,select', tr).forEach(i => (i.onchange = () => save(tr))); $('[data-del]', tr).onclick = async () => { if (confirm('Delete this camera?')) { await must(sb.from('web_cams').delete().eq('id', tr.dataset.id)); render(); } }; });
  $('#add').onclick = async () => { await must(sb.from('web_cams').insert({ slug: 'cam-' + Date.now().toString(36), title: 'New camera', youtube_id: '', tier: 'premium', sort: (rows.at(-1)?.sort || 0) + 10 })); render(); };
};

/* ---------- pages & links (every link / picture / text / YouTube id on the website) ---------- */
let contentTab = 'link', contentQ = '';
ROUTES.content = async () => {
  let rows = await must(sb.from('web_content').select('*').order('sort').limit(2000));
  if (!rows.length) { await syncContent(); rows = await must(sb.from('web_content').select('*').order('sort').limit(2000)); }
  const KINDS = [['link', 'Links'], ['image', 'Pictures'], ['video', 'YouTube videos'], ['text', 'Words']];
  const draw = () => {
    const q = contentQ.toLowerCase();
    const list = rows.filter(r => r.kind === contentTab && (!q || (r.label + ' ' + r.default_value + ' ' + r.value + ' ' + r.page).toLowerCase().includes(q)));
    const groups = {}; for (const r of list) (groups[r.page] ||= []).push(r);
    $('#list').innerHTML = Object.keys(groups).map(p => `<details ${q ? 'open' : ''}><summary>${esc(p)} <span class="pill g">${groups[p].length}</span></summary>${groups[p].map(r => `<div class="item" data-key="${esc(r.key)}"><div><div class="lab">${esc(r.label)}</div><div class="def">now on site: ${esc(r.value || r.default_value)}</div></div>
      <div>${r.kind === 'image' ? `<img class="thumb" src="${esc(imgSrc(r.value || r.default_value))}"> ` : ''}<input value="${esc(r.value || r.default_value)}" ${r.kind === 'text' ? '' : 'spellcheck="false"'}></div>
      <div>${r.kind === 'image' ? '<button class="btn sm ghost" data-up>Upload</button> ' : ''}<button class="btn sm ghost" data-reset title="Back to the original">↺</button> <span class="ok"></span></div></div>`).join('')}</details>`).join('') || '<p class="hint">Nothing found.</p>';
    $$('.item').forEach(div => {
      const r = rows.find(x => x.key === div.dataset.key), inp = $('input', div), ok = $('.ok', div);
      const put = async v => {
        v = r.kind === 'video' ? ytId(v) : v.trim(); const val = v === r.default_value ? '' : v;
        try { await must(sb.from('web_content').update({ value: val, updated_at: new Date().toISOString() }).eq('key', r.key)); r.value = val; inp.value = v; ok.textContent = 'Saved ✓'; setTimeout(() => (ok.textContent = ''), 2000); localStorage.removeItem('x'); } catch (e) { ok.textContent = ''; note(e.message, false); }
      };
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
  $('#sync').onclick = async () => { try { const n = await syncContent(); note(`${n} items checked.`); render(); } catch (e) { note(e.message, false); } };
  draw();
};
async function syncContent() {
  const res = await fetch(__SITE_URL__ + 'content-manifest.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not read the website list. Is the website published?');
  const items = await res.json();
  const keep = new Map((await must(sb.from('web_content').select('key,value').limit(5000))).map(r => [r.key, r.value]));
  const rows = items.map(r => ({ key: r.key, page: r.page, kind: r.kind, label: r.label, default_value: r.value.replace('%BASE%', '/'), sort: r.sort, value: keep.get(r.key) || '' }));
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
  const now = Date.now();
  const live = m => m.status === 'active' || m.status === 'trialing' || new Date(m.current_period_end) > now;
  const until = m => m.current_period_end ? m.current_period_end.slice(0, 10) : (live(m) ? 'no end' : '');
  const how = s => ({ web: 'Paid by card', wordpress: 'Paid on old site', admin: 'Given by you' }[s] || s);
  shell('members', `<h2>Members</h2><p class="hint">Two plans: everyone with an account is Free. Premium is paid by card (Stripe keeps it up to date) or given by you here.</p>
    <div class="card"><b>Give or remove Premium</b><p class="hint">Works even if they have no account yet: they get Premium the first time they log in with this email (Google or email).</p>
    <form id="g" class="row"><div><label>Their email</label><input name="email" type="email" required placeholder="name@gmail.com"></div>
    <div><label>Premium</label><select name="what"><option value="forever">Premium, no end date</option><option value="30">Premium for 1 month</option><option value="365">Premium for 1 year</option><option value="none">Remove Premium</option></select></div><div><button class="btn">Apply</button></div></form></div>
    <table><tr><th>Member</th><th>Status</th><th>Until</th><th>How</th></tr>${ms.map(m => `<tr><td><b>${esc(by[m.user_id]?.full_name || '')}</b><br>${esc(by[m.user_id]?.email || m.user_id)}</td><td>${live(m) ? '<span class="pill">Premium</span>' : '<span class="pill g">Ended</span>'}${m.cancel_at_period_end && m.stripe_subscription ? ' <span class="pill o">cancelling</span>' : ''}</td><td>${esc(until(m))}</td><td>${esc(how(m.source))}</td></tr>`).join('') || '<tr><td colspan=4>No Premium members yet.</td></tr>'}</table>
    ${pend.length ? `<h3>Waiting for their first log in (${pend.length})</h3><table><tr><th>Email</th><th>Until</th><th>How</th><th></th></tr>${pend.map(p => `<tr><td>${esc(p.email)}</td><td>${esc(p.current_period_end?.slice(0, 10) || 'no end')}</td><td>${esc(how(p.source))}</td><td>${p.source === 'admin' ? `<button class="btn sm red" data-unpend="${esc(p.email)}">Remove</button>` : ''}</td></tr>`).join('')}</table><p class="hint">They get Premium automatically the first time they log in with this email.</p>` : ''}`);
  $$('[data-unpend]').forEach(b => (b.onclick = async () => { await must(sb.from('web_pending_members').delete().eq('email', b.dataset.unpend)); render(); }));
  $('#g').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const email = f.email.trim().toLowerCase();
    try {
      const end = f.what === 'forever' || f.what === 'none' ? null : new Date(now + +f.what * 864e5).toISOString();
      const p = (await must(sb.from('profiles').select('id').ilike('email', email).limit(1)))[0];
      if (f.what === 'none') {
        if (p) await must(sb.from('web_memberships').upsert({ user_id: p.id, tier: 'free', status: 'inactive', current_period_end: null, cancel_at_period_end: false, source: 'admin', updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
        await must(sb.from('web_pending_members').delete().eq('email', email));
        note(p ? 'Premium removed. If they pay by card, cancel the subscription in Stripe too.' : 'Removed.');
      } else {
        const row = { tier: 'premium', status: end ? 'canceled' : 'active', current_period_end: end, cancel_at_period_end: !!end, source: 'admin' };
        if (p) await must(sb.from('web_memberships').upsert({ user_id: p.id, ...row, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
        else await must(sb.from('web_pending_members').upsert({ email, status: row.status, current_period_end: end, cancel_at_period_end: !!end, source: 'admin' }, { onConflict: 'email' }));
        note(p ? 'Done. They have Premium now.' : 'Saved. They get Premium when they first log in with this email.');
      }
      render();
    } catch (er) { note(er.message, false); }
  };
};

/* ---------- countdown on the home page ---------- */
ROUTES.countdown = async () => {
  const keys = ['setting.countdown_to', 'setting.countdown_title', 'setting.countdown_done'];
  const rows = await must(sb.from('web_content').select('key,value,default_value').in('key', keys));
  const v = k => { const r = rows.find(x => x.key === k); return r ? (r.value || r.default_value) : ''; };
  const local = iso => { const d = new Date(iso); if (isNaN(d)) return ''; d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  shell('countdown', `<h2>Countdown</h2><p class="hint">The countdown next to the incubator camera on the home page. Times are your computer's time.</p>
    <div class="card"><form id="f"><label>Counts down to</label><input type="datetime-local" name="to" value="${esc(local(v(keys[0])))}" required>
    <label>Heading</label><input name="title" value="${esc(v(keys[1]))}">
    <label>Text when it reaches zero</label><input name="done" value="${esc(v(keys[2]))}">
    <p style="margin-top:20px"><button class="btn">Start countdown</button></p></form></div>`);
  $('#f').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const vals = { [keys[0]]: new Date(f.to).toISOString(), [keys[1]]: f.title.trim(), [keys[2]]: f.done.trim() };
    try { for (const k of keys) await must(sb.from('web_content').update({ value: vals[k], updated_at: new Date().toISOString() }).eq('key', k)); note('Countdown started. The home page shows it within a minute.'); } catch (er) { note(er.message, false); }
  };
};

/* ---------- messages + newsletter ---------- */
ROUTES.messages = async () => {
  const [msgs, subs] = await Promise.all([must(sb.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(200)), sb.from('newsletter_subscribers').select('*').order('created_at', { ascending: false }).limit(500)]);
  shell('messages', `<h2>Messages</h2><p class="hint">From the Contact Us form on the website and the shop.</p>
    ${msgs.map(m => `<div class="card" style="${m.is_read ? 'opacity:.7' : 'border-color:#fb5b12'}"><b>${esc(m.name)}</b> &lt;${esc(m.email)}&gt; <small>${new Date(m.created_at).toLocaleString('en-GB')}</small><p style="white-space:pre-wrap">${esc(m.message)}</p>
    <a class="btn sm" href="mailto:${esc(m.email)}">Reply</a> <button class="btn sm ghost" data-read="${m.id}">${m.is_read ? 'Mark unread' : 'Mark read'}</button> <button class="btn sm red" data-del="${m.id}">Delete</button></div>`).join('') || '<p>No messages yet.</p>'}
    <h3>Newsletter sign-ups (${subs.data?.length || 0})</h3><div class="card">${(subs.data || []).map(s => esc(s.email)).join('<br>') || 'None yet.'}</div>`);
  $$('[data-read]').forEach(b => (b.onclick = async () => { const m = msgs.find(x => x.id === b.dataset.read); await must(sb.from('contact_messages').update({ is_read: !m.is_read }).eq('id', m.id)); render(); }));
  $$('[data-del]').forEach(b => (b.onclick = async () => { if (confirm('Delete this message?')) { await must(sb.from('contact_messages').delete().eq('id', b.dataset.del)); render(); } }));
};

/* ---------- Stripe ---------- */
ROUTES.settings = async () => {
  shell('settings', `<h2>Payments (Stripe)</h2><p class="hint">Premium is £5.99 a month, paid by card through Stripe. Press the button once to connect it.</p>
    <div class="card"><pre id="st" style="white-space:pre-wrap;margin:0 0 16px">Checking…</pre>
    <button class="btn" id="init">Connect Stripe (create price + webhook)</button> <button class="btn sec" id="sync">Import people already paying on the old site</button> <button class="btn ghost" id="chk">Check again</button></div>
    <p class="hint">Importing finds every active £5.99 subscription in your Stripe account and gives that person Premium on the new site, matched by email.</p>`);
  const call = async action => {
    $('#st').textContent = 'Working…';
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(`${__SB_URL__}/functions/v1/web-setup`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: __SB_KEY__, Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ action }) });
    const j = await r.json(); $('#st').textContent = Object.entries(j).map(([k, v]) => `${k}: ${v}`).join('\n');
  };
  $('#init').onclick = () => call('init'); $('#sync').onclick = () => call('sync'); $('#chk').onclick = () => call('status'); call('status');
};

/* ---------- start ---------- */
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginScreen();
  const { data: p } = await sb.from('profiles').select('role').eq('id', session.user.id).maybeSingle();
  if (p?.role !== 'admin') { await sb.auth.signOut(); return loginScreen('This account is not an admin.'); }
  addEventListener('hashchange', render); render();
}
start();
