const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let status = {}, pick = {}; // pick[type] = {profile, root}

async function api(path, body) {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 3500); }

async function loadStatus() {
  status = await api('status');
  $('#status').innerHTML = ['movie', 'tv'].map(t => { const s = status[t]; return `<span title="${esc(s.ok ? 'v' + s.version : s.error)}"><i class="dot ${s.ok ? 'ok' : ''}"></i>${s.name}</span>`; }).join('');
  renderOpts();
}
function renderOpts() {
  const t = $('#stype').value, s = status[t];
  if (!s || !s.ok) { $('#opts').textContent = s ? `${s.name} unavailable: ${s.error}` : ''; return; }
  const p = pick[t] ||= { profile: s.profiles[0]?.id, root: s.rootFolders[0]?.path };
  $('#opts').innerHTML = `Quality <select id="pp">${s.profiles.map(x => `<option value="${x.id}" ${x.id == p.profile ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    Save to <select id="pr">${s.rootFolders.map(x => `<option ${x.path == p.root ? 'selected' : ''}>${esc(x.path)}</option>`).join('')}</select>`;
  $('#pp').onchange = e => p.profile = e.target.value;
  $('#pr').onchange = e => p.root = e.target.value;
}

function card(it, btn) {
  return `<div class="card">${it.poster ? `<img loading="lazy" src="${esc(it.poster)}" alt="">` : '<div class="ph">No image</div>'}
  <div class="b"><div class="t">${esc(it.title)}</div><div class="y">${esc(it.year || '')} ${esc(it.stats || '')}</div>${btn}</div></div>`;
}

let results = [];
$('#stype').onchange = () => { renderOpts(); $('#results').innerHTML = ''; };
$('#sf').onsubmit = async e => {
  e.preventDefault();
  const type = $('#stype').value;
  $('#results').innerHTML = '<div class="empty">Searching…</div>';
  try {
    results = await api(`search?type=${type}&term=${encodeURIComponent($('#term').value)}`);
    $('#results').innerHTML = results.length ? results.map((it, i) => card(it, it.added ? '<button disabled>In library</button>' : `<button class="add" data-i="${i}">Add &amp; download</button>`)).join('') : '<div class="empty">No results</div>';
  } catch (err) { $('#results').innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
};
$('#results').onclick = async e => {
  const b = e.target.closest('.add'); if (!b) return;
  const it = results[b.dataset.i], type = $('#stype').value, p = pick[type];
  if (!p || !p.profile || !p.root) return toast('Pick a quality profile and folder first');
  b.disabled = true; b.textContent = 'Adding…';
  try {
    await api('add', { type, item: it.raw, qualityProfileId: p.profile, rootFolderPath: p.root });
    b.textContent = 'Added ✓'; toast(`${it.title} added — searching for releases`);
  } catch (err) { b.disabled = false; b.textContent = 'Add & download'; toast(err.message); }
};

const fmt = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n / 1e6).toFixed(0) + ' MB';
async function loadQueue() {
  try {
    const q = await api('queue');
    $('#qlist').innerHTML = q.length ? q.map(r => { const pct = r.size ? Math.round((1 - r.left / r.size) * 100) : 0;
      return `<div class="q"><b>${esc(r.title)}</b><div class="bar"><i style="width:${pct}%"></i></div>
      <div class="r"><span>${esc(r.status)} · ${pct}% of ${fmt(r.size || 0)}</span><span>${esc(r.timeleft || '')} ${esc(r.client || '')}</span>
      <button data-t="${r.type}" data-id="${r.id}" class="rm">Cancel</button></div></div>`; }).join('') : '<div class="empty">Nothing downloading</div>';
  } catch (e) { $('#qlist').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
$('#qlist').onclick = async e => {
  const b = e.target.closest('.rm'); if (!b || !confirm('Cancel this download?')) return;
  try { await api('queue/remove', { type: b.dataset.t, id: b.dataset.id }); loadQueue(); } catch (err) { toast(err.message); }
};
async function loadLibrary() {
  $('#llist').innerHTML = '<div class="empty">Loading…</div>';
  try { const l = await api(`library?type=${$('#ltype').value}`); $('#llist').innerHTML = l.length ? l.map(it => card(it, `<div class="y">${it.hasFile === false ? '⏳ Not downloaded' : it.hasFile ? '✅ Downloaded' : ''}</div>`)).join('') : '<div class="empty">Empty</div>'; }
  catch (e) { $('#llist').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
$('#ltype').onchange = loadLibrary;

let tab = 'search', timer;
$('#tabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  tab = b.dataset.tab;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  ['search', 'queue', 'library'].forEach(s => $('#' + s).hidden = s !== tab);
  clearInterval(timer);
  if (tab === 'queue') { loadQueue(); timer = setInterval(loadQueue, 5000); }
  if (tab === 'library') loadLibrary();
};
loadStatus().catch(e => toast(e.message));
