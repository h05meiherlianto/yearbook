const $ = (id) => document.getElementById(id);

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

let currentRecapId = null;
let editable = false;

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showStart() {
  $('start-screen').hidden = false;
  $('recap-view').hidden = true;
  currentRecapId = null;
  editable = false;
}

function ownerFlag(id) {
  return sessionStorage.getItem('yearbook-owner-' + id) === '1';
}

function parseRecapId(input) {
  const value = String(input || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    const fromQuery = url.searchParams.get('recap');
    if (fromQuery) return fromQuery;
    const parts = url.pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || '';
  } catch {
    const match = value.match(/recap=([a-z0-9]+)/i);
    if (match) return match[1];
    return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
  }
}

function renderRecap(data) {
  const { recap, moments, stats } = data;
  $('recap-title').textContent = recap.owner_name + "'s 2026";
  const busiest = stats.busiestMonth ? MONTH_NAMES[stats.busiestMonth - 1] : 'none yet';
  $('recap-stats').textContent =
    stats.total + ' moment' + (stats.total === 1 ? '' : 's') +
    ' - Busiest month: ' + busiest +
    ' - Top category: ' + (stats.topCategory || 'none yet') + '.';
  const catParts = [];
  for (const [cat, count] of Object.entries(stats.byCategory)) {
    if (count > 0) catParts.push(cat + ': ' + count);
  }
  $('recap-categories').textContent = catParts.length > 0
    ? 'By category: ' + catParts.join(', ') + '.'
    : 'No moments yet. Add the first one below.';
  const link = location.origin + location.pathname + '?recap=' + recap.id;
  $('share-link').value = link;
  $('add-moment-card').hidden = !editable;

  const timeline = $('timeline');
  timeline.innerHTML = '';
  if (moments.length === 0) {
    timeline.innerHTML = '<p class="empty">No moments yet.</p>';
    return;
  }
  const byMonth = {};
  for (const m of moments) {
    if (!byMonth[m.month]) byMonth[m.month] = [];
    byMonth[m.month].push(m);
  }
  for (let month = 1; month <= 12; month++) {
    const list = byMonth[month];
    if (!list) continue;
    const group = document.createElement('div');
    group.className = 'month-group';
    let html = '<h3>' + MONTH_NAMES[month - 1] + '</h3>';
    for (const m of list) {
      html += '<div class="moment"><strong>' + escapeHtml(m.title) + '</strong>' +
        '<span class="cat">' + escapeHtml(m.category) + '</span>' +
        (m.note ? '<p class="note">' + escapeHtml(m.note) + '</p>' : '') + '</div>';
    }
    group.innerHTML = html;
    timeline.appendChild(group);
  }
}

async function loadRecap(id) {
  const res = await fetch('/api/recaps/' + encodeURIComponent(id));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Could not load the recap.');
  return res.json();
}

async function openRecap(id, isOwner) {
  const data = await loadRecap(id);
  if (!data) return false;
  currentRecapId = id;
  editable = isOwner;
  history.replaceState(null, '', '?recap=' + id);
  $('start-screen').hidden = true;
  $('recap-view').hidden = false;
  renderRecap(data);
  return true;
}

function showMessage(el, text, isError) {
  el.textContent = text;
  el.className = 'result ' + (isError ? 'error' : 'ok');
}

$('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ownerName = $('create-name').value.trim();
  const res = await fetch('/api/recaps', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ owner_name: ownerName }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    showMessage($('start-message'), d.error || 'Could not create the recap. Please try again.', true);
    return;
  }
  const data = await res.json();
  sessionStorage.setItem('yearbook-owner-' + data.recap.id, '1');
  $('start-message').textContent = '';
  await openRecap(data.recap.id, true);
});

$('open-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = parseRecapId($('open-id').value);
  if (!id) {
    showMessage($('start-message'), 'Please paste a recap link or id.', true);
    return;
  }
  try {
    const ok = await openRecap(id, ownerFlag(id));
    if (!ok) showMessage($('start-message'), 'Recap not found. Check the link or id and try again.', true);
  } catch {
    showMessage($('start-message'), 'Could not load the recap. Please try again.', true);
  }
});

$('moment-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!currentRecapId) return;
  const title = $('moment-title').value.trim();
  const month = Number($('moment-month').value);
  const category = $('moment-category').value;
  const note = $('moment-note').value.trim();
  const res = await fetch('/api/recaps/' + encodeURIComponent(currentRecapId) + '/moments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, month, category, note }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    showMessage($('moment-message'), d.error || 'Could not add the moment. Please try again.', true);
    return;
  }
  $('moment-title').value = '';
  $('moment-note').value = '';
  showMessage($('moment-message'), 'Moment added.', false);
  const data = await loadRecap(currentRecapId);
  if (data) renderRecap(data);
});

$('copy-btn').addEventListener('click', async () => {
  const input = $('share-link');
  input.select();
  try {
    await navigator.clipboard.writeText(input.value);
    $('copy-btn').textContent = 'Copied';
    setTimeout(() => { $('copy-btn').textContent = 'Copy'; }, 2000);
  } catch {
    document.execCommand('copy');
  }
});

$('back-btn').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  showStart();
});

// Fill the month select (current month first in the list order is
// January to December; default to the current month).
const monthSelect = $('moment-month');
MONTH_NAMES.forEach((name, i) => {
  const opt = document.createElement('option');
  opt.value = String(i + 1);
  opt.textContent = name;
  monthSelect.appendChild(opt);
});
monthSelect.value = String(new Date().getMonth() + 1);

// Deep link: /?recap=<id> loads that recap read-only unless this
// browser created it (owner flag in sessionStorage).
const params = new URLSearchParams(location.search);
const linkedId = params.get('recap');
if (linkedId) {
  openRecap(linkedId, ownerFlag(linkedId)).catch(() => {
    showStart();
    showMessage($('start-message'), 'Recap not found. Check the link and try again.', true);
  });
} else {
  showStart();
}
