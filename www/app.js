'use strict';

/* ---------- Βοηθητικά ---------- */
const $ = id => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const money = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' });
const fmt = cents => money.format(cents / 100);
const signed = cents => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${fmt(Math.abs(cents))}`;

// Δέχεται 12,50 / 12.50 / 1.234,56 και επιστρέφει λεπτά, ή null.
function parseAmount(text) {
  let s = text.replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents <= 1e11 ? cents : null;
}

const amountText = cents => (cents / 100).toFixed(2).replace('.', ',');

// Ημερομηνίες ως τοπικό 'YYYY-MM-DD' (όχι UTC, για να μην αλλάζει η μέρα τα μεσάνυχτα).
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const today = () => iso(new Date());
const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = fromIso(s.slice(0, 7)); d.setMonth(d.getMonth() + n); return iso(d); };
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(fromIso(s)) === s;
const daysBetween = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 864e5);
const monthEnd = month => addDays(addMonths(`${month}-01`, 1), -1);

const dayLong = new Intl.DateTimeFormat('el-GR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dayShort = new Intl.DateTimeFormat('el-GR', { weekday: 'short', day: 'numeric', month: 'short' });
const dateShort = new Intl.DateTimeFormat('el-GR', { day: 'numeric', month: 'short', year: 'numeric' });
const monthLong = new Intl.DateTimeFormat('el-GR', { month: 'long', year: 'numeric' });
const monthShort = new Intl.DateTimeFormat('el-GR', { month: 'short' });
const monthShortYear = new Intl.DateTimeFormat('el-GR', { month: 'short', year: '2-digit' });

const sum = list => list.reduce((total, e) => total + e.amountCents, 0);
// Για συγκρίσεις χωρίς τόνους και κεφαλαία.
const fold = s => (s || '').toLocaleLowerCase('el').normalize('NFD').replace(/\p{M}/gu, '');

// Στρογγυλεύει ποσοστά ώστε να αθροίζουν ακριβώς 100.
function percentages(values, total) {
  const result = values.map(v => Math.floor((v * 100) / total));
  const left = 100 - result.reduce((a, b) => a + b, 0);
  values.map((v, i) => [(v * 100) % total, i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, left)
    .forEach(([, i]) => { result[i] += 1; });
  return result;
}

const KIND = {
  expense: { title: 'Νέο έξοδο', edit: 'Επεξεργασία εξόδου', word: 'Έξοδο', plural: 'Έξοδα', of: 'εξόδων' },
  income: { title: 'Νέο έσοδο', edit: 'Επεξεργασία εσόδου', word: 'Έσοδο', plural: 'Έσοδα', of: 'εσόδων' },
};

/* ---------- Κατάσταση ---------- */
const state = {
  categories: [],
  entries: [],
  goals: [],
  moves: [],
  lastBackup: null,
  view: 'add',
  // Νέα κίνηση
  addKind: 'expense',
  addCategory: null,
  addDateTouched: false,
  // Πίνακας εξόδων
  mode: 'month',
  date: today(),
  filter: null,
  pickedDay: null,
  // Αναφορά
  report: {
    mode: 'month',
    month: today().slice(0, 7),
    from: `${today().slice(0, 7)}-01`,
    to: today(),
    kind: 'all',
    cats: new Set(),
    search: '',
    picked: null,
  },
  // Ρυθμίσεις
  settingsKind: 'expense',
  editing: null,
  editingCategory: null,
  newCategoryKind: 'expense',
  goalId: null,
  editingGoal: null,
  moveSign: 1,
};

let categoryIndex = new Map();
async function load() {
  Object.assign(state, await loadAll());
  categoryIndex = new Map(state.categories.map(c => [c.id, c]));
}

const category = id => categoryIndex.get(id) || { id, icon: '❔', name: 'Άγνωστη', kind: 'expense' };
const kindOf = entry => category(entry.categoryId).kind;
const ofKind = kind => state.entries.filter(e => kindOf(e) === kind);

async function refresh() {
  await load();
  render();
  if ($('goal-dialog').open) renderGoalDetail();
}

/* ---------- Ειδοποιήσεις ---------- */
let toastTimer;
function toast(text, actionLabel, action, type = 'success') {
  const box = $('toast');
  $('toast-text').textContent = text;
  const button = $('toast-action');
  button.hidden = !action;
  button.textContent = actionLabel || '';
  button.onclick = () => { box.hidden = true; action(); };
  box.dataset.type = type;
  box.hidden = true;
  void box.offsetWidth; // ξαναξεκινά το animation
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

function ask({ title, text, ok, danger = false, cancel = true }) {
  const dialog = $('ask-dialog');
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-ok').textContent = ok;
  $('ask-ok').className = `btn ${danger ? 'danger-solid' : 'primary'}`;
  $('ask-cancel').hidden = !cancel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve =>
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
}

function markInvalid(id) {
  const field = $(id);
  field.classList.remove('shake');
  void field.offsetWidth;
  field.classList.add('invalid', 'shake');
  navigator.vibrate?.(40);
}
const clearInvalid = id => $(id).classList.remove('invalid', 'shake');

// Κομφετί όταν πιάνεις έναν στόχο.
function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#4f46e5', '#7c3aed', '#10b981', '#f59e0b', '#ef4444', '#06b6d4'];
  // Ως popover μπαίνει πάνω και από τα ανοιχτά παράθυρα.
  const layer = el('div', { className: 'confetti', 'aria-hidden': 'true', popover: 'manual' });
  for (let i = 0; i < 70; i++) {
    const piece = el('i');
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.4}s`;
    piece.style.animationDuration = `${1.6 + Math.random() * 1.2}s`;
    piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    piece.style.setProperty('--spin', `${Math.random() * 720}deg`);
    layer.append(piece);
  }
  document.body.append(layer);
  try { layer.showPopover(); } catch { /* χωρίς popover: πίσω από τα παράθυρα */ }
  navigator.vibrate?.([30, 60, 30]);
  setTimeout(() => layer.remove(), 3200);
}

/* ---------- Επιλογή emoji ---------- */
function emojiPicker(host, input, preview, fallback) {
  let group = 0;
  const tabs = el('div', { className: 'emoji-tabs', role: 'tablist', 'aria-label': 'Ομάδες emoji' });
  const title = el('p', { className: 'emoji-title' });
  const grid = el('div', { className: 'emoji-grid' });
  host.replaceChildren(tabs, title, grid);

  function draw() {
    tabs.replaceChildren(...EMOJI_GROUPS.map((g, i) => el('button', {
      type: 'button',
      role: 'tab',
      title: g.name,
      'aria-label': g.name,
      'aria-selected': String(i === group),
      onclick: () => { group = i; draw(); grid.scrollTop = 0; },
    }, g.icon)));
    title.textContent = EMOJI_GROUPS[group].name;
    grid.replaceChildren(...EMOJI_GROUPS[group].list.map(emoji => el('button', {
      type: 'button',
      'aria-pressed': String(input.value === emoji),
      onclick: () => { input.value = emoji; sync(); draw(); },
    }, emoji)));
  }
  function sync() { preview.textContent = input.value.trim() || fallback; }
  input.addEventListener('input', () => { sync(); draw(); });
  return {
    reset() {
      const found = EMOJI_GROUPS.findIndex(g => g.list.includes(input.value));
      group = found >= 0 ? found : 0;
      sync();
      draw();
      grid.scrollTop = 0;
    },
  };
}
let categoryEmoji;
let goalEmoji;

/* ---------- Νέα κίνηση ---------- */
function renderAdd() {
  const kind = state.addKind;
  $('view-add').dataset.kind = kind;
  document.querySelectorAll('[data-add-kind]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.addKind === kind)));
  $('add-title').textContent = KIND[kind].title;
  const visible = state.categories.filter(c => !c.hidden && c.kind === kind);
  if (!visible.some(c => c.id === state.addCategory)) state.addCategory = null;
  $('add-categories').replaceChildren(...visible.map(c =>
    el('button', {
      type: 'button',
      className: 'chip',
      role: 'radio',
      'aria-checked': String(c.id === state.addCategory),
      onclick: () => { state.addCategory = c.id; clearInvalid('category-field'); renderAdd(); },
    }, el('span', { className: 'tile' }, c.icon), c.name)));
  syncDateButtons();
  $('today-total').textContent = `Σήμερα: ${fmt(sum(ofKind(kind).filter(e => e.date === today())))}`;
}

async function saveNew(event) {
  event.preventDefault();
  const cents = parseAmount($('add-amount').value);
  const date = $('add-date').value;
  if (!cents) markInvalid('amount-field');
  if (!state.addCategory) markInvalid('category-field');
  if (!cents || !state.addCategory) {
    $(cents ? 'category-field' : 'amount-field').scrollIntoView({ block: 'nearest' });
    if (!cents && state.addCategory) $('add-amount').focus();
    return;
  }
  if (!isDate(date)) { toast('Διάλεξε ημερομηνία', null, null, 'error'); return; }

  const entry = {
    id: crypto.randomUUID(),
    date,
    amountCents: cents,
    categoryId: state.addCategory,
    note: $('add-note').value.trim(),
    createdAt: Date.now(),
  };
  // Καθαρίζουμε αμέσως τη φόρμα, ώστε δεύτερο πάτημα να μη γράψει διπλή εγγραφή.
  $('add-amount').value = '';
  $('add-note').value = '';
  const categoryId = state.addCategory;
  state.addCategory = null;
  try {
    await put('expenses', entry);
  } catch (error) {
    $('add-amount').value = amountText(cents);
    $('add-note').value = entry.note;
    state.addCategory = categoryId;
    renderAdd();
    toast('Δεν αποθηκεύτηκε. Έλεγξε τον χώρο του κινητού.', null, null, 'error');
    return;
  }
  document.activeElement.blur();
  setAddDate(today(), false);
  await refresh();
  const c = category(categoryId);
  toast(`${KIND[c.kind].word}: ${fmt(cents)} · ${c.name}`, 'Αναίρεση', async () => {
    await remove('expenses', entry.id);
    await refresh();
  });
}

function setAddDate(value, touched) {
  $('add-date').value = value;
  state.addDateTouched = touched;
  syncDateButtons();
}

function syncDateButtons() {
  const value = $('add-date').value;
  $('add-today').setAttribute('aria-pressed', String(value === today()));
  $('add-yesterday').setAttribute('aria-pressed', String(value === addDays(today(), -1)));
}

/* ---------- Πίνακας εξόδων ---------- */
function periodExpenses() {
  const prefix = state.mode === 'month' ? state.date.slice(0, 7) : state.date;
  return ofKind('expense').filter(e => e.date.startsWith(prefix));
}

function renderDash() {
  const isMonth = state.mode === 'month';
  const list = periodExpenses();
  const total = sum(list);

  document.querySelectorAll('[data-mode]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  $('period-text').textContent = (isMonth ? monthLong : dayLong).format(fromIso(state.date));
  const picker = $('period-picker');
  picker.type = isMonth ? 'month' : 'date';
  picker.value = isMonth ? state.date.slice(0, 7) : state.date;

  $('total').textContent = fmt(total);
  $('total-sub').textContent = list.length === 1 ? '1 εγγραφή' : `${list.length} εγγραφές`;

  renderCategories(list, total);
  $('days-card').hidden = !isMonth || !list.length;
  if (isMonth && list.length) renderDays(list);
  renderLines(list);
}

function categoryBars(rows, total, isPressed, onPick, kind) {
  const max = rows.length ? rows[0][1] : 0;
  const shares = rows.length ? percentages(rows.map(r => r[1]), total) : [];
  return rows.map(([id, cents], i) => {
    const c = category(id);
    const fill = el('span', { className: `bar-fill ${kind || ''}` });
    fill.style.width = `${(cents / max) * 100}%`;
    return el('button', {
      type: 'button',
      className: 'bar-row',
      'aria-pressed': String(isPressed(id)),
      onclick: () => onPick(id),
    },
    el('span', { className: 'tile' }, c.icon),
    el('span', { className: 'bar-body' },
      el('span', { className: 'bar-top' },
        el('span', {}, c.name),
        el('span', { className: 'value' }, `${fmt(cents)} `, el('small', {}, `${shares[i] || '<1'}%`))),
      el('span', { className: 'bar-track' }, fill)));
  });
}

function totalsBy(list, keyOf) {
  const totals = new Map();
  for (const e of list) totals.set(keyOf(e), (totals.get(keyOf(e)) || 0) + e.amountCents);
  return [...totals].sort((a, b) => b[1] - a[1]);
}

function renderCategories(list, total) {
  const rows = totalsBy(list, e => e.categoryId);
  if (!rows.some(r => r[0] === state.filter)) state.filter = null;
  $('cat-card').hidden = !rows.length;
  $('by-category').replaceChildren(...categoryBars(rows, total, id => state.filter === id,
    id => { state.filter = state.filter === id ? null : id; renderDash(); }));
}

function renderDays(list) {
  const month = state.date.slice(0, 7);
  const first = fromIso(month);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  // Με φίλτρο κατηγορίας, το διάγραμμα δείχνει μόνο αυτήν.
  const shown = state.filter ? list.filter(e => e.categoryId === state.filter) : list;
  const totals = new Array(days).fill(0);
  for (const e of shown) totals[Number(e.date.slice(8)) - 1] += e.amountCents;
  const max = Math.max(...totals);
  if (!state.pickedDay || !state.pickedDay.startsWith(month)) state.pickedDay = null;

  const columns = totals.map((cents, i) => {
    const date = `${month}-${pad(i + 1)}`;
    const bar = el('span');
    bar.style.height = cents ? `${Math.max((cents / max) * 100, 2)}%` : '0';
    return el('button', {
      type: 'button',
      className: 'column',
      'aria-label': `${dayShort.format(fromIso(date))}: ${fmt(cents)}`,
      'aria-pressed': String(state.pickedDay === date),
      onclick: () => { state.pickedDay = date; renderDash(); },
    }, bar);
  });
  $('by-day').replaceChildren(
    el('div', { className: 'plot-max' }, `μέγιστο ${fmt(max)}`),
    el('div', { className: 'columns' }, ...columns),
    el('div', { className: 'axis', 'aria-hidden': 'true' },
      ...totals.map((_, i) => el('span', {}, i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : ''))));

  const readout = $('day-readout');
  if (state.pickedDay) {
    const cents = totals[Number(state.pickedDay.slice(8)) - 1];
    readout.replaceChildren(
      el('strong', {}, `${dayShort.format(fromIso(state.pickedDay))}: ${fmt(cents)}`),
      el('button', {
        type: 'button',
        className: 'btn',
        onclick: () => { state.mode = 'day'; state.date = state.pickedDay; renderDash(); scrollTo(0, 0); },
      }, 'Δες την ημέρα'));
  } else {
    readout.replaceChildren(el('span', { className: 'muted' }, 'Πάτησε μια μπάρα για λεπτομέρειες'));
  }
}

// Λίστα κινήσεων ανά ημέρα. Τα έσοδα φαίνονται με + και πράσινο.
function entryLines(shown, emptyText, withSign) {
  if (!shown.length) return [el('p', { className: 'muted' }, emptyText)];
  const value = e => (kindOf(e) === 'income' ? e.amountCents : -e.amountCents);
  const byDate = new Map();
  for (const e of shown) byDate.set(e.date, (byDate.get(e.date) || 0) + (withSign ? value(e) : e.amountCents));
  const nodes = [];
  let date;
  for (const e of shown) {
    if (e.date !== date) {
      date = e.date;
      nodes.push(el('div', { className: 'group-head' },
        el('span', {}, dayShort.format(fromIso(date))),
        el('span', {}, withSign ? signed(byDate.get(date)) : fmt(byDate.get(date)))));
    }
    const c = category(e.categoryId);
    const income = c.kind === 'income';
    nodes.push(el('button', { type: 'button', className: 'line', onclick: () => openEntry(e) },
      el('span', { className: `tile ${income ? 'inc-tile' : ''}` }, c.icon),
      el('span', { className: 'what' }, c.name, el('small', {}, e.note)),
      el('span', { className: `value ${income && withSign ? 'pos' : ''}` }, withSign ? signed(value(e)) : fmt(e.amountCents))));
  }
  return nodes;
}

const byNewest = (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt;

function renderLines(list) {
  const clear = $('clear-filter');
  clear.hidden = !state.filter;
  if (state.filter) clear.textContent = `${category(state.filter).name} ✕`;
  const shown = (state.filter ? list.filter(e => e.categoryId === state.filter) : list).slice().sort(byNewest);
  $('lines').replaceChildren(...entryLines(shown, 'Δεν υπάρχουν έξοδα σε αυτή την περίοδο.', false));
}

function step(direction) {
  state.date = state.mode === 'month' ? addMonths(state.date, direction) : addDays(state.date, direction);
  state.filter = null;
  renderDash();
}

/* ---------- Αναφορά ---------- */
function reportRange() {
  const r = state.report;
  if (r.mode === 'month') return { from: `${r.month}-01`, to: monthEnd(r.month) };
  return r.from <= r.to ? { from: r.from, to: r.to } : { from: r.to, to: r.from };
}

// Η αμέσως προηγούμενη περίοδος ίδιας διάρκειας, για σύγκριση.
function previousRange({ from, to }) {
  if (state.report.mode === 'month') {
    const month = addMonths(from, -1).slice(0, 7);
    return { from: `${month}-01`, to: monthEnd(month) };
  }
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

const inRange = (date, range) => date >= range.from && date <= range.to;
const filtersActive = () => state.report.cats.size > 0 || state.report.search.trim() !== '';

function reportEntries(range) {
  const r = state.report;
  const q = fold(r.search.trim());
  return state.entries.filter(e => inRange(e.date, range)
    && (r.kind === 'all' || kindOf(e) === r.kind)
    && (!r.cats.size || r.cats.has(e.categoryId))
    && (!q || fold(e.note).includes(q) || fold(category(e.categoryId).name).includes(q)));
}

const PRESETS = [
  ['Αυτός ο μήνας', () => ({ from: `${today().slice(0, 7)}-01`, to: today() })],
  ['Προηγ. μήνας', () => { const m = addMonths(today(), -1).slice(0, 7); return { from: `${m}-01`, to: monthEnd(m) }; }],
  ['3 μήνες', () => ({ from: `${addMonths(today(), -2).slice(0, 7)}-01`, to: today() })],
  ['6 μήνες', () => ({ from: `${addMonths(today(), -5).slice(0, 7)}-01`, to: today() })],
  ['Φέτος', () => ({ from: `${today().slice(0, 4)}-01-01`, to: today() })],
  ['Πέρσι', () => { const y = Number(today().slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}-12-31` }; }],
];

function renderReport() {
  const r = state.report;
  const range = reportRange();
  document.querySelectorAll('[data-rmode]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.rmode === r.mode)));
  document.querySelectorAll('[data-rkind]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.rkind === r.kind)));
  $('r-month-nav').hidden = r.mode !== 'month';
  $('r-range').hidden = r.mode !== 'range';
  $('r-month-text').textContent = monthLong.format(fromIso(range.from));
  $('r-month-picker').value = r.month;
  $('r-from').value = r.from;
  $('r-to').value = r.to;
  $('r-presets').replaceChildren(...PRESETS.map(([label, get]) => {
    const p = get();
    return el('button', {
      type: 'button',
      className: 'pill',
      'aria-pressed': String(r.mode === 'range' && p.from === range.from && p.to === range.to),
      onclick: () => { Object.assign(r, p, { picked: null }); renderReport(); },
    }, label);
  }));

  // Φίλτρα κατηγοριών
  $('r-cats-btn').textContent = r.cats.size ? `Κατηγορίες: ${r.cats.size} ▾` : 'Όλες οι κατηγορίες ▾';
  $('r-cats-btn').classList.toggle('active', r.cats.size > 0);
  $('r-cat-pills').replaceChildren(...[...r.cats].map(id => {
    const c = category(id);
    return el('button', {
      type: 'button',
      className: `pill removable ${c.kind}`,
      'aria-label': `Αφαίρεση ${c.name}`,
      onclick: () => { r.cats.delete(id); renderReport(); },
    }, `${c.icon} ${c.name} ✕`);
  }));

  const list = reportEntries(range).sort(byNewest);
  const incomeList = list.filter(e => kindOf(e) === 'income');
  const expenseList = list.filter(e => kindOf(e) === 'expense');
  const income = sum(incomeList);
  const expense = sum(expenseList);
  const prevList = reportEntries(previousRange(range));
  const prevIncome = sum(prevList.filter(e => kindOf(e) === 'income'));
  const prevExpense = sum(prevList.filter(e => kindOf(e) === 'expense'));
  const saved = sum(state.moves.filter(m => inRange(m.date, range)));
  const plain = r.kind === 'all' && !filtersActive();

  renderKpis({ range, income, expense, prevIncome, prevExpense, saved, plain });
  renderRate({ income, expense, saved, plain });
  renderReportChart(range, incomeList, expenseList);

  // Ανά κατηγορία: πάτημα = προσθήκη/αφαίρεση από το φίλτρο
  const toggle = id => { if (r.cats.has(id)) r.cats.delete(id); else r.cats.add(id); r.picked = null; renderReport(); };
  const sections = [];
  for (const [kind, items, total] of [['expense', expenseList, expense], ['income', incomeList, income]]) {
    if (!items.length) continue;
    sections.push(el('h3', { className: `section-title ${kind}` }, `${KIND[kind].plural} · ${fmt(total)}`),
      ...categoryBars(totalsBy(items, e => e.categoryId), total, id => r.cats.has(id), toggle, kind === 'income' ? 'inc' : 'exp'));
  }
  $('r-cats-card').hidden = !sections.length;
  $('r-by-category').replaceChildren(...sections);

  $('r-count').textContent = list.length === 1 ? '1 κίνηση' : `${list.length} κινήσεις`;
  const LIMIT = 400;
  const lines = entryLines(list.slice(0, LIMIT), 'Δεν υπάρχουν κινήσεις με αυτά τα φίλτρα.', true);
  if (list.length > LIMIT) lines.push(el('p', { className: 'muted small' }, `Φαίνονται οι ${LIMIT} πιο πρόσφατες. Στενέψτε την περίοδο ή εξάγετε σε CSV.`));
  $('r-lines').replaceChildren(...lines);
}

function delta(current, previous, upIsGood) {
  if (!previous) return el('span', { className: 'delta' }, current ? 'νέο σε σχέση με πριν' : '');
  const pct = Math.round(((current - previous) / previous) * 100);
  if (!pct) return el('span', { className: 'delta' }, '= ίδιο με πριν');
  const good = (pct > 0) === upIsGood;
  return el('span', { className: `delta ${good ? 'good' : 'bad'}` }, `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% από πριν`);
}

function renderKpis({ range, income, expense, prevIncome, prevExpense, saved, plain }) {
  const r = state.report;
  const lastDay = range.to < today() ? range.to : today();
  const days = Math.max(1, daysBetween(range.from, lastDay) + 1);
  const tiles = [];
  const tile = (cls, label, value, extra) =>
    el('div', { className: `kpi ${cls}` }, el('span', { className: 'kpi-label' }, label),
      el('strong', { className: 'kpi-value' }, value), ...extra);
  if (r.kind !== 'expense') tiles.push(tile('inc', 'Έσοδα', fmt(income), [delta(income, prevIncome, true)]));
  if (r.kind !== 'income') {
    tiles.push(tile('exp', 'Έξοδα', fmt(expense), [delta(expense, prevExpense, false),
      range.from <= today() ? el('span', { className: 'delta' }, `≈ ${fmt(Math.round(expense / days))} / ημέρα`) : '']));
  }
  if (plain) {
    tiles.push(tile('sav', 'Στον κουμπαρά', signed(saved), [el('span', { className: 'delta' }, 'καταθέσεις − αναλήψεις')]));
    const balance = income - expense - saved;
    tiles.push(tile(balance >= 0 ? 'bal good' : 'bal bad', 'Υπόλοιπο', signed(balance),
      [el('span', { className: 'delta' }, 'έσοδα − έξοδα − κουμπαράς')]));
  } else if (r.kind === 'all') {
    tiles.push(tile(income - expense >= 0 ? 'bal good' : 'bal bad', 'Διαφορά', signed(income - expense),
      [el('span', { className: 'delta' }, 'με τα φίλτρα')]));
  }
  $('r-kpis').replaceChildren(...tiles);
}

function renderRate({ income, expense, saved, plain }) {
  const card = $('r-rate');
  card.hidden = !plain || (!income && !expense);
  if (card.hidden) return;
  if (!income) {
    card.replaceChildren(el('p', {}, 'Δεν έχεις καταχωρήσει έσοδα σε αυτή την περίοδο. ',
      el('span', { className: 'muted' }, 'Πρόσθεσέ τα από το «Νέο» → «+ Έσοδο» για να δεις πόσα σου μένουν.')));
    return;
  }
  const spent = Math.round((expense / income) * 100);
  const kept = 100 - spent;
  const savedPct = Math.max(0, Math.round((saved / income) * 100));
  const meter = el('div', { className: 'meter' });
  const used = el('span', { className: 'meter-exp' });
  used.style.width = `${Math.min(100, spent)}%`;
  const piggy = el('span', { className: 'meter-sav' });
  piggy.style.width = `${Math.min(Math.max(0, 100 - spent), savedPct)}%`;
  meter.append(used, piggy);
  card.replaceChildren(
    el('div', { className: 'rate-head' },
      el('strong', {}, kept >= 0 ? `Σου έμεινε το ${kept}% των εσόδων` : `Ξόδεψες ${-kept}% περισσότερα από όσα μπήκαν`),
      el('span', { className: 'muted' }, kept >= 20 ? '👏' : kept >= 0 ? '🙂' : '⚠️')),
    meter,
    el('div', { className: 'legend' },
      el('span', { className: 'dot exp' }), `Έξοδα ${spent}%`,
      el('span', { className: 'dot sav' }), `Κουμπαράς ${savedPct}%`,
      el('span', { className: 'dot free' }), 'Ελεύθερα'));
}

function renderReportChart(range, incomeList, expenseList) {
  const r = state.report;
  const days = daysBetween(range.from, range.to) + 1;
  const daily = days <= 31;
  const keys = [];
  if (daily) for (let d = range.from; d <= range.to; d = addDays(d, 1)) keys.push(d);
  else for (let m = range.from.slice(0, 7); m <= range.to.slice(0, 7); m = addMonths(m, 1).slice(0, 7)) keys.push(m);
  const keyOf = e => (daily ? e.date : e.date.slice(0, 7));
  const inc = new Map(); const exp = new Map();
  for (const e of incomeList) inc.set(keyOf(e), (inc.get(keyOf(e)) || 0) + e.amountCents);
  for (const e of expenseList) exp.set(keyOf(e), (exp.get(keyOf(e)) || 0) + e.amountCents);
  const max = Math.max(0, ...keys.map(k => Math.max(inc.get(k) || 0, exp.get(k) || 0)));

  $('r-chart-card').hidden = !max;
  if (!max) return;
  $('r-chart-title').textContent = daily ? 'Ανά ημέρα' : 'Ανά μήνα';
  if (!keys.includes(r.picked)) r.picked = null;
  const label = k => (daily ? dayShort.format(fromIso(k)) : monthLong.format(fromIso(k)));
  const showInc = r.kind !== 'expense';
  const showExp = r.kind !== 'income';
  const height = cents => (cents ? `${Math.max((cents / max) * 100, 2)}%` : '0');

  const columns = keys.map(k => {
    const bars = [];
    if (showInc) { const b = el('span', { className: 'inc' }); b.style.height = height(inc.get(k) || 0); bars.push(b); }
    if (showExp) { const b = el('span', { className: 'exp' }); b.style.height = height(exp.get(k) || 0); bars.push(b); }
    return el('button', {
      type: 'button',
      className: 'column pair',
      'aria-label': `${label(k)}: έσοδα ${fmt(inc.get(k) || 0)}, έξοδα ${fmt(exp.get(k) || 0)}`,
      'aria-pressed': String(r.picked === k),
      onclick: () => { r.picked = r.picked === k ? null : k; renderReport(); },
    }, ...bars);
  });
  const every = daily ? 5 : Math.ceil(keys.length / 12);
  const axis = keys.map((k, i) => {
    let text = '';
    if (daily) { const d = Number(k.slice(8)); text = i === 0 || d % 5 === 0 ? String(d) : ''; }
    else if (i % every === 0) text = (keys.length > 12 || k.slice(0, 4) !== keys[0].slice(0, 4) ? monthShortYear : monthShort).format(fromIso(k));
    return el('span', {}, text);
  });
  $('r-chart').replaceChildren(
    el('div', { className: 'plot-max' }, `μέγιστο ${fmt(max)}`),
    el('div', { className: 'columns' }, ...columns),
    el('div', { className: 'axis', 'aria-hidden': 'true' }, ...axis));

  const readout = $('r-readout');
  if (r.picked) {
    const i = inc.get(r.picked) || 0;
    const x = exp.get(r.picked) || 0;
    const parts = [el('strong', {}, label(r.picked))];
    if (showInc) parts.push(el('span', { className: 'pos' }, `+${fmt(i)}`));
    if (showExp) parts.push(el('span', { className: 'neg' }, `−${fmt(x)}`));
    if (showInc && showExp) parts.push(el('span', {}, `= ${signed(i - x)}`));
    const zoom = el('button', {
      type: 'button',
      className: 'btn',
      onclick: () => {
        if (daily) Object.assign(r, { mode: 'range', from: r.picked, to: r.picked });
        else Object.assign(r, { mode: 'month', month: r.picked });
        r.picked = null;
        renderReport();
        scrollTo(0, 0);
      },
    }, 'Άνοιγμα');
    readout.replaceChildren(el('span', { className: 'readout-text' }, ...parts), zoom);
  } else {
    readout.replaceChildren(el('span', { className: 'muted' }, 'Πάτησε μια στήλη για λεπτομέρειες'));
  }
}

function stepReportMonth(direction) {
  const r = state.report;
  r.month = addMonths(`${r.month}-01`, direction).slice(0, 7);
  r.picked = null;
  renderReport();
}

function openCatsFilter() {
  const r = state.report;
  const kinds = r.kind === 'all' ? ['expense', 'income'] : [r.kind];
  const nodes = [];
  for (const kind of kinds) {
    nodes.push(el('h3', { className: `section-title ${kind}` }, KIND[kind].plural));
    for (const c of state.categories.filter(x => x.kind === kind)) {
      nodes.push(el('label', { className: 'check-row' },
        el('input', { type: 'checkbox', value: c.id, checked: r.cats.has(c.id) }),
        el('span', { className: 'tile' }, c.icon),
        el('span', { className: 'grow' }, c.name, c.hidden ? el('small', { className: 'muted' }, ' (κρυφή)') : '')));
    }
  }
  $('cats-list').replaceChildren(...nodes);
  $('cats-dialog').showModal();
}

function applyCatsFilter(event) {
  event.preventDefault();
  const boxes = [...$('cats-list').querySelectorAll('input[type=checkbox]')];
  const checked = boxes.filter(b => b.checked).map(b => b.value);
  // Όλες ή καμία τσεκαρισμένη = χωρίς φίλτρο
  state.report.cats = new Set(checked.length === boxes.length ? [] : checked);
  state.report.picked = null;
  $('cats-dialog').close();
  renderReport();
}

// Εξαγωγή της αναφοράς για Excel: ελληνικά, ; ως διαχωριστικό και κόμμα στα δεκαδικά.
async function exportCsv() {
  const range = reportRange();
  const list = reportEntries(range).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  if (!list.length) { toast('Δεν υπάρχουν κινήσεις για εξαγωγή', null, null, 'error'); return; }
  const cell = v => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [['Ημερομηνία', 'Είδος', 'Κατηγορία', 'Ποσό', 'Σημείωση']];
  for (const e of list) {
    const c = category(e.categoryId);
    const value = c.kind === 'income' ? e.amountCents : -e.amountCents;
    rows.push([e.date.split('-').reverse().join('/'), KIND[c.kind].word, c.name, (value / 100).toFixed(2).replace('.', ','), e.note]);
  }
  const csv = `\uFEFF${rows.map(row => row.map(v => cell(String(v))).join(';')).join('\r\n')}\r\n`;
  await shareFile(`exoda-anafora-${range.from}-${range.to}.csv`, csv, 'Αναφορά Έξοδα');
}

/* ---------- Κουμπαράς ---------- */
const goalSaved = id => sum(state.moves.filter(m => m.goalId === id));
const goalById = id => state.goals.find(g => g.id === id);

// Ρυθμός: καθαρές καταθέσεις των τελευταίων 90 ημερών, ανά μήνα.
function monthlyPace(goalId) {
  const since = addDays(today(), -90);
  return sum(state.moves.filter(m => m.goalId === goalId && m.date > since && m.date <= today())) / 3;
}

function goalForecast(g, saved) {
  if (!g.targetCents) return 'Χωρίς ποσό στόχου';
  if (saved >= g.targetCents) return '🎉 Ο στόχος επιτεύχθηκε!';
  const pace = monthlyPace(g.id);
  if (pace <= 0) return `Λείπουν ${fmt(g.targetCents - saved)}`;
  const months = Math.ceil((g.targetCents - saved) / pace);
  if (months > 120) return `Λείπουν ${fmt(g.targetCents - saved)}`;
  return `Με τον ρυθμό σου, σε ~${months} ${months === 1 ? 'μήνα' : 'μήνες'} (${monthLong.format(fromIso(addMonths(today(), months)))})`;
}

function progressBar(saved, target) {
  const pct = target ? Math.min(100, Math.floor((saved / target) * 100)) : 0;
  const fill = el('span', { className: 'progress-fill' });
  fill.style.width = `${pct}%`;
  return [el('span', { className: `progress ${pct >= 100 ? 'done' : ''}` }, fill), pct];
}

function renderSavings() {
  const total = state.goals.reduce((t, g) => t + goalSaved(g.id), 0);
  const month = today().slice(0, 7);
  const monthNet = sum(state.moves.filter(m => m.date.startsWith(month)));
  $('sv-total').textContent = fmt(total);
  $('sv-sub').textContent = state.goals.length
    ? `Αυτόν τον μήνα: ${signed(monthNet)}`
    : 'Βάλε στην άκρη για κάτι που θέλεις';

  if (!state.goals.length) {
    $('goals').replaceChildren(el('div', { className: 'card empty' },
      el('div', { className: 'empty-icon' }, '🐷'),
      el('h2', {}, 'Φτιάξε τον πρώτο σου στόχο'),
      el('p', { className: 'muted' }, 'Διακοπές, ταμείο έκτακτης ανάγκης, ένα νέο κινητό. Βάλε ποσό στόχου και κάνε καταθέσεις όποτε μπορείς. Θα σου λέω πότε θα τον φτάσεις.'),
      el('button', { type: 'button', className: 'btn primary', onclick: () => openGoalEdit(null) }, '+ Νέος στόχος')));
    return;
  }
  $('goals').replaceChildren(...state.goals.map(g => {
    const saved = goalSaved(g.id);
    const [bar, pct] = progressBar(saved, g.targetCents);
    return el('div', { className: 'card goal-card' },
      el('button', { type: 'button', className: 'goal-main', onclick: () => openGoal(g.id) },
        el('span', { className: 'tile' }, g.icon),
        el('span', { className: 'goal-body' },
          el('span', { className: 'goal-top' },
            el('strong', {}, g.name),
            el('span', { className: 'value' }, fmt(saved))),
          g.targetCents ? bar : '',
          el('span', { className: 'goal-sub muted' },
            g.targetCents ? `${pct}% από ${fmt(g.targetCents)} · ` : '', goalForecast(g, saved)))),
      el('div', { className: 'goal-actions' },
        el('button', { type: 'button', className: 'pill', onclick: () => openMove(g.id, 1) }, '+ Κατάθεση'),
        el('button', { type: 'button', className: 'pill', disabled: saved <= 0, onclick: () => openMove(g.id, -1) }, '− Ανάληψη')));
  }));
}

function openGoal(id) {
  state.goalId = id;
  renderGoalDetail();
  if (!$('goal-dialog').open) $('goal-dialog').showModal();
}

function renderGoalDetail() {
  const g = goalById(state.goalId);
  if (!g) { $('goal-dialog').close(); return; }
  const saved = goalSaved(g.id);
  const [bar, pct] = progressBar(saved, g.targetCents);
  const moves = state.moves.filter(m => m.goalId === g.id).sort(byNewest);
  $('goal-detail').replaceChildren(
    el('div', { className: 'goal-head' }, el('span', { className: 'tile big-tile' }, g.icon), el('h2', {}, g.name)),
    el('div', { className: 'goal-big' }, fmt(saved)),
    g.targetCents ? el('div', { className: 'muted' }, `${pct}% από ${fmt(g.targetCents)}`) : '',
    g.targetCents ? bar : '',
    el('p', { className: 'muted' }, goalForecast(g, saved)),
    el('div', { className: 'row' },
      el('button', { type: 'button', className: 'btn primary grow', onclick: () => openMove(g.id, 1) }, '+ Κατάθεση'),
      el('button', { type: 'button', className: 'btn grow', disabled: saved <= 0, onclick: () => openMove(g.id, -1) }, '− Ανάληψη')),
    el('h3', {}, 'Ιστορικό'),
    ...(moves.length ? moves.map(m => el('div', { className: 'line move-line' },
      el('span', { className: 'what' }, dayShort.format(fromIso(m.date)), el('small', {}, m.note)),
      el('span', { className: `value ${m.amountCents > 0 ? 'pos' : ''}` }, signed(m.amountCents)),
      el('button', {
        type: 'button',
        className: 'x-btn',
        'aria-label': 'Διαγραφή κίνησης',
        onclick: () => deleteMove(m),
      }, '✕'))) : [el('p', { className: 'muted' }, 'Καμία κίνηση ακόμα.')]));
}

function openMove(goalId, sign) {
  const g = goalById(goalId);
  state.goalId = goalId;
  state.moveSign = sign;
  $('move-title').textContent = sign > 0 ? `Κατάθεση: ${g.icon} ${g.name}` : `Ανάληψη: ${g.icon} ${g.name}`;
  $('move-save').textContent = sign > 0 ? 'Κατάθεση' : 'Ανάληψη';
  $('move-amount').value = '';
  $('move-date').value = today();
  $('move-note').value = '';
  $('move-error').textContent = '';
  $('move-dialog').showModal();
}

async function saveMove(event) {
  event.preventDefault();
  const g = goalById(state.goalId);
  const cents = parseAmount($('move-amount').value);
  const date = $('move-date').value;
  if (!cents) { $('move-error').textContent = 'Γράψε ένα έγκυρο ποσό, π.χ. 50'; return; }
  if (!isDate(date)) { $('move-error').textContent = 'Διάλεξε ημερομηνία'; return; }
  const before = goalSaved(g.id);
  if (state.moveSign < 0 && cents > before) { $('move-error').textContent = `Υπάρχουν μόνο ${fmt(before)}`; return; }
  await put('goal_moves', {
    id: crypto.randomUUID(),
    goalId: g.id,
    date,
    amountCents: state.moveSign * cents,
    note: $('move-note').value.trim(),
    createdAt: Date.now(),
  });
  $('move-dialog').close();
  await refresh();
  const after = goalSaved(g.id);
  if (g.targetCents && before < g.targetCents && after >= g.targetCents) {
    celebrate();
    toast(`🎉 Έφτασες τον στόχο «${g.name}»!`);
  } else {
    toast(state.moveSign > 0 ? `Μπήκαν ${fmt(cents)} στο «${g.name}»` : `Βγήκαν ${fmt(cents)} από το «${g.name}»`);
  }
}

async function deleteMove(move) {
  const ok = await ask({ title: 'Διαγραφή κίνησης;', text: `${signed(move.amountCents)} στις ${dateShort.format(fromIso(move.date))}`, ok: 'Διαγραφή', danger: true });
  if (!ok) return;
  await remove('goal_moves', move.id);
  await refresh();
  toast('Η κίνηση διαγράφηκε', 'Αναίρεση', async () => { await put('goal_moves', move); await refresh(); });
}

function openGoalEdit(g) {
  state.editingGoal = g;
  $('goal-form-title').textContent = g ? 'Αλλαγή στόχου' : 'Νέος στόχος';
  $('goal-name').value = g ? g.name : '';
  $('goal-target').value = g?.targetCents ? amountText(g.targetCents) : '';
  $('goal-icon').value = g ? g.icon : '🐷';
  $('goal-delete').hidden = !g;
  $('goal-error').textContent = '';
  goalEmoji.reset();
  $('goal-edit-dialog').showModal();
}

async function saveGoal(event) {
  event.preventDefault();
  const current = state.editingGoal;
  const name = $('goal-name').value.trim();
  const targetText = $('goal-target').value.trim();
  const targetCents = targetText ? parseAmount(targetText) : 0;
  if (!name) { $('goal-error').textContent = 'Γράψε ένα όνομα'; return; }
  if (targetCents === null) { $('goal-error').textContent = 'Γράψε ένα έγκυρο ποσό, π.χ. 1.500 ή άφησέ το κενό'; return; }
  const order = Math.max(-1, ...state.goals.map(g => g.order)) + 1;
  const goal = { id: crypto.randomUUID(), order, createdAt: Date.now(), ...current, name, targetCents, icon: $('goal-icon').value.trim() || '🐷' };
  await put('goals', goal);
  $('goal-edit-dialog').close();
  await refresh();
  if (!current) openGoal(goal.id);
}

async function deleteGoal() {
  const g = state.editingGoal;
  const count = state.moves.filter(m => m.goalId === g.id).length;
  const ok = await ask({
    title: `Διαγραφή «${g.name}»;`,
    text: count ? `Θα σβηστούν και οι ${count} κινήσεις του (${fmt(goalSaved(g.id))}).` : 'Ο στόχος δεν έχει κινήσεις.',
    ok: 'Διαγραφή',
    danger: true,
  });
  if (!ok) return;
  await removeGoal(g.id);
  $('goal-edit-dialog').close();
  $('goal-dialog').close();
  await refresh();
}

/* ---------- Επεξεργασία κίνησης ---------- */
function openEntry(entry) {
  state.editing = entry;
  const kind = kindOf(entry);
  $('edit-title').textContent = KIND[kind].edit;
  $('edit-amount').value = amountText(entry.amountCents);
  $('edit-category').replaceChildren(...state.categories
    .filter(c => c.kind === kind && (!c.hidden || c.id === entry.categoryId))
    .map(c => el('option', { value: c.id }, `${c.icon} ${c.name}`)));
  $('edit-category').value = entry.categoryId;
  $('edit-date').value = entry.date;
  $('edit-note').value = entry.note;
  $('edit-error').textContent = '';
  $('expense-dialog').showModal();
}

async function saveEntry(event) {
  event.preventDefault();
  const cents = parseAmount($('edit-amount').value);
  const date = $('edit-date').value;
  if (!cents) { $('edit-error').textContent = 'Γράψε ένα έγκυρο ποσό, π.χ. 12,50'; return; }
  if (!isDate(date)) { $('edit-error').textContent = 'Διάλεξε ημερομηνία'; return; }
  await put('expenses', {
    ...state.editing,
    amountCents: cents,
    date,
    categoryId: $('edit-category').value,
    note: $('edit-note').value.trim(),
  });
  $('expense-dialog').close();
  await refresh();
}

async function deleteEntry() {
  const entry = state.editing;
  await remove('expenses', entry.id);
  $('expense-dialog').close();
  await refresh();
  toast(`Διαγράφηκε: ${fmt(entry.amountCents)}`, 'Αναίρεση', async () => {
    await put('expenses', entry);
    await refresh();
  });
}

/* ---------- Κατηγορίες ---------- */
function renderSettings() {
  const kind = state.settingsKind;
  document.querySelectorAll('[data-skind]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.skind === kind)));
  const item = (c, action, onclick) => el('li', {},
    el('button', { type: 'button', className: 'item', onclick },
      el('span', { className: 'tile' }, c.icon),
      el('span', { className: 'grow' }, c.name),
      el('span', { className: 'muted' }, action)));
  const ofThisKind = state.categories.filter(c => c.kind === kind);
  $('category-list').replaceChildren(...ofThisKind.filter(c => !c.hidden)
    .map(c => item(c, 'Αλλαγή', () => openCategory(c))));
  const hidden = ofThisKind.filter(c => c.hidden);
  $('hidden-wrap').hidden = !hidden.length;
  $('hidden-list').replaceChildren(...hidden.map(c => item(c, 'Επαναφορά', async () => {
    await put('categories', { ...c, hidden: false });
    await refresh();
  })));

  $('backup-status').textContent = state.lastBackup
    ? `Τελευταίο αντίγραφο: ${dayLong.format(new Date(state.lastBackup))}`
    : 'Δεν έχεις κρατήσει ακόμα αντίγραφο.';
}

function openCategory(c) {
  state.editingCategory = c;
  state.newCategoryKind = c ? c.kind : state.settingsKind;
  $('category-title').textContent = c ? 'Αλλαγή κατηγορίας' : `Νέα κατηγορία ${KIND[state.newCategoryKind].of}`;
  $('cat-name').value = c ? c.name : '';
  $('cat-icon').value = c ? c.icon : '🏷️';
  $('cat-delete').hidden = !c;
  $('cat-error').textContent = '';
  categoryEmoji.reset();
  $('category-dialog').showModal();
}

async function saveCategory(event) {
  event.preventDefault();
  const current = state.editingCategory;
  const kind = state.newCategoryKind;
  const name = $('cat-name').value.trim();
  const icon = $('cat-icon').value.trim() || '🏷️';
  if (!name) { $('cat-error').textContent = 'Γράψε ένα όνομα'; return; }
  if (state.categories.some(c => c.id !== current?.id && c.kind === kind && fold(c.name) === fold(name))) {
    $('cat-error').textContent = 'Υπάρχει ήδη κατηγορία με αυτό το όνομα (ίσως στις κρυφές)';
    return;
  }
  const order = Math.max(-1, ...state.categories.map(c => c.order)) + 1;
  await put('categories', { id: crypto.randomUUID(), order, hidden: false, kind, ...current, name, icon });
  $('category-dialog').close();
  await refresh();
}

// Αν η κατηγορία έχει κινήσεις, κρύβεται αντί να σβηστεί, για να μείνει το ιστορικό.
async function deleteCategory() {
  const c = state.editingCategory;
  const used = state.entries.some(e => e.categoryId === c.id);
  const confirmed = await ask(used
    ? { title: `Απόκρυψη «${c.name}»;`, text: 'Έχει κινήσεις, οπότε θα κρυφτεί. Οι κινήσεις μένουν.', ok: 'Απόκρυψη' }
    : { title: `Διαγραφή «${c.name}»;`, text: 'Η κατηγορία δεν έχει κινήσεις.', ok: 'Διαγραφή', danger: true });
  if (!confirmed) return;
  if (used) await put('categories', { ...c, hidden: true });
  else await remove('categories', c.id);
  state.report.cats.delete(c.id);
  $('category-dialog').close();
  await refresh();
}

/* ---------- Αρχεία και αντίγραφο ασφαλείας ---------- */
// Γράφει το αρχείο στην cache και ανοίγει το μενού «Κοινή χρήση» του Android.
async function shareFile(path, data, title) {
  const { Filesystem, Share } = window.Capacitor.Plugins;
  try {
    const { uri } = await Filesystem.writeFile({ path, data, directory: 'CACHE', encoding: 'utf8' });
    await Share.share({ title, files: [uri] });
    return true;
  } catch (error) {
    if (!/cancel/i.test(error?.message)) toast('Δεν δημιουργήθηκε το αρχείο', null, null, 'error');
    return false;
  }
}

function backupJson() {
  return JSON.stringify({
    app: 'exoda',
    version: 2,
    exportedAt: new Date().toISOString(),
    categories: state.categories,
    expenses: state.entries,
    goals: state.goals,
    goalMoves: state.moves,
  }, null, 2);
}

async function backupDone(message) {
  await setLastBackup(Date.now());
  await refresh();
  toast(message);
}

// Κοινή χρήση: Drive, email, Viber κ.λπ.
async function shareBackup() {
  if (await shareFile(`exoda-backup-${today()}.json`, backupJson(), 'Αντίγραφο Έξοδα')) await backupDone('Το αντίγραφο στάλθηκε');
}

// Αποθήκευση στο κινητό, στον φάκελο Documents/Exoda (Έγγραφα), χωρίς να φύγει από τη συσκευή.
async function saveBackupLocally() {
  const { Filesystem } = window.Capacitor.Plugins;
  const now = new Date();
  const name = `exoda-backup-${today()}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
  const write = () => Filesystem.writeFile({
    path: `Exoda/${name}`, data: backupJson(), directory: 'DOCUMENTS', encoding: 'utf8', recursive: true,
  });
  try {
    try {
      await write();
    } catch (error) {
      // Παλιότερα Android (10–12) ζητούν άδεια για τον φάκελο Έγγραφα.
      if ((await Filesystem.requestPermissions()).publicStorage !== 'granted') throw error;
      await write();
    }
  } catch (error) {
    console.error(error);
    await ask({ title: 'Δεν αποθηκεύτηκε', text: 'Το κινητό δεν επέτρεψε την εγγραφή στα Έγγραφα. Δοκίμασε την «Κοινή χρήση» και διάλεξε «Αποθήκευση».', ok: 'Εντάξει', cancel: false });
    return;
  }
  await backupDone(`Αποθηκεύτηκε στα Έγγραφα › Exoda › ${name}`);
}

// Ελέγχει το αρχείο πριν αγγίξουμε τη βάση και κρατάει μόνο τα γνωστά πεδία.
// Δέχεται και αντίγραφα της 1ης έκδοσης (μόνο έξοδα).
function readBackup(data) {
  const fail = () => { throw new Error('invalid'); };
  const text = v => (typeof v === 'string' ? v : fail());
  const list = v => (v === undefined ? [] : Array.isArray(v) ? v : fail());
  if (data?.app !== 'exoda' || ![1, 2].includes(data.version) ||
      !Array.isArray(data.categories) || !Array.isArray(data.expenses)) fail();
  const categories = data.categories.map((c, i) => ({
    id: text(c.id),
    name: text(c.name),
    icon: text(c.icon),
    order: Number.isFinite(c.order) ? c.order : i,
    hidden: c.hidden === true,
    kind: c.kind === 'income' ? 'income' : 'expense',
  }));
  // Παλιό αντίγραφο: πρόσθεσε τις βασικές κατηγορίες εσόδων.
  for (const c of defaultCategories().filter(x => x.kind === 'income')) {
    if (!categories.some(x => x.id === c.id)) categories.push(c);
  }
  const ids = new Set(categories.map(c => c.id));
  const entries = data.expenses.map(e => {
    if (!isDate(e.date) || !Number.isSafeInteger(e.amountCents) || e.amountCents <= 0 || !ids.has(e.categoryId)) fail();
    return {
      id: text(e.id),
      date: e.date,
      amountCents: e.amountCents,
      categoryId: e.categoryId,
      note: text(e.note),
      createdAt: Number.isFinite(e.createdAt) ? e.createdAt : 0,
    };
  });
  const goals = list(data.goals).map((g, i) => ({
    id: text(g.id),
    name: text(g.name),
    icon: text(g.icon),
    targetCents: Number.isSafeInteger(g.targetCents) && g.targetCents >= 0 ? g.targetCents : fail(),
    order: Number.isFinite(g.order) ? g.order : i,
    createdAt: Number.isFinite(g.createdAt) ? g.createdAt : 0,
  }));
  const goalIds = new Set(goals.map(g => g.id));
  const moves = list(data.goalMoves).map(m => {
    if (!goalIds.has(m.goalId) || !isDate(m.date) || !Number.isSafeInteger(m.amountCents) || !m.amountCents) fail();
    return {
      id: text(m.id),
      goalId: m.goalId,
      date: m.date,
      amountCents: m.amountCents,
      note: text(m.note),
      createdAt: Number.isFinite(m.createdAt) ? m.createdAt : 0,
    };
  });
  return { categories, entries, goals, moves };
}

async function importBackup(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let backup;
  try {
    backup = readBackup(JSON.parse(await file.text()));
  } catch {
    await ask({ title: 'Μη έγκυρο αρχείο', text: 'Δεν είναι αντίγραφο αυτής της εφαρμογής.', ok: 'Εντάξει', cancel: false });
    return;
  }
  const goalsText = backup.goals.length ? ` και ${backup.goals.length} στόχους κουμπαρά` : '';
  const replace = await ask({
    title: 'Αντικατάσταση δεδομένων;',
    text: `Όλα τα τωρινά (${state.entries.length} κινήσεις) θα αντικατασταθούν με τις ${backup.entries.length} κινήσεις του αρχείου${goalsText}.`,
    ok: 'Αντικατάσταση',
    danger: true,
  });
  if (!replace) return;
  await replaceAll(backup);
  state.report.cats.clear();
  await refresh();
  toast(`Επαναφέρθηκαν ${backup.entries.length} κινήσεις`);
}

/* ---------- Εκκίνηση ---------- */
const VIEWS = ['add', 'dash', 'report', 'savings', 'settings'];
function render() {
  for (const name of VIEWS) $(`view-${name}`).hidden = state.view !== name;
  document.querySelectorAll('[data-view]').forEach(b => {
    if (b.dataset.view === state.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (state.view === 'add') renderAdd();
  if (state.view === 'dash') renderDash();
  if (state.view === 'report') renderReport();
  if (state.view === 'savings') renderSavings();
  if (state.view === 'settings') renderSettings();
}

function openPicker(event) {
  try { event.target.showPicker(); } catch { /* ο browser ανοίγει τον επιλογέα μόνος του */ }
}

function bind() {
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
    state.view = b.dataset.view;
    render();
    scrollTo(0, 0);
  }));
  document.querySelectorAll('[data-close]').forEach(b =>
    b.addEventListener('click', () => b.closest('dialog').close()));

  // Νέα κίνηση
  document.querySelectorAll('[data-add-kind]').forEach(b => b.addEventListener('click', () => {
    if (state.addKind === b.dataset.addKind) return;
    state.addKind = b.dataset.addKind;
    state.addCategory = null;
    clearInvalid('category-field');
    renderAdd();
  }));
  $('add-form').addEventListener('submit', saveNew);
  $('add-date').addEventListener('change', () => { state.addDateTouched = true; syncDateButtons(); });
  $('add-amount').addEventListener('input', () => clearInvalid('amount-field'));
  $('add-today').addEventListener('click', () => setAddDate(today(), false));
  $('add-yesterday').addEventListener('click', () => setAddDate(addDays(today(), -1), true));

  // Πίνακας
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    const next = b.dataset.mode;
    if (next === state.mode) return;
    // Από τον τρέχοντα μήνα στην ημέρα: πήγαινε στο σήμερα, όχι στην 1η του μήνα.
    if (next === 'day') {
      state.date = state.pickedDay?.startsWith(state.date.slice(0, 7)) ? state.pickedDay
        : today().startsWith(state.date.slice(0, 7)) ? today() : `${state.date.slice(0, 7)}-01`;
    }
    state.mode = next;
    state.filter = null;
    renderDash();
  }));
  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('period-picker').addEventListener('click', openPicker);
  $('period-picker').addEventListener('change', event => {
    const value = event.target.value;
    if (!value) return;
    state.date = state.mode === 'month' ? `${value}-01` : value;
    state.filter = null;
    renderDash();
  });
  $('clear-filter').addEventListener('click', () => { state.filter = null; renderDash(); });

  // Αναφορά
  const r = state.report;
  document.querySelectorAll('[data-rmode]').forEach(b => b.addEventListener('click', () => {
    if (r.mode === b.dataset.rmode) return;
    // Το εύρος ξεκινά από τον μήνα που κοιτούσες.
    if (b.dataset.rmode === 'range') Object.assign(r, reportRange());
    else r.month = r.to.slice(0, 7);
    r.mode = b.dataset.rmode;
    r.picked = null;
    renderReport();
  }));
  document.querySelectorAll('[data-rkind]').forEach(b => b.addEventListener('click', () => {
    r.kind = b.dataset.rkind;
    // Κράτα μόνο τις κατηγορίες του είδους που διάλεξες.
    if (r.kind !== 'all') r.cats = new Set([...r.cats].filter(id => category(id).kind === r.kind));
    r.picked = null;
    renderReport();
  }));
  $('r-prev').addEventListener('click', () => stepReportMonth(-1));
  $('r-next').addEventListener('click', () => stepReportMonth(1));
  $('r-month-picker').addEventListener('click', openPicker);
  $('r-month-picker').addEventListener('change', event => {
    if (!event.target.value) return;
    r.month = event.target.value;
    r.picked = null;
    renderReport();
  });
  for (const id of ['r-from', 'r-to']) {
    $(id).addEventListener('click', openPicker);
    $(id).addEventListener('change', event => {
      if (!isDate(event.target.value)) return;
      r[id === 'r-from' ? 'from' : 'to'] = event.target.value;
      r.picked = null;
      renderReport();
    });
  }
  let searchTimer;
  $('r-search').addEventListener('input', event => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { r.search = event.target.value; r.picked = null; renderReport(); }, 200);
  });
  $('r-cats-btn').addEventListener('click', openCatsFilter);
  $('cats-form').addEventListener('submit', applyCatsFilter);
  $('cats-all').addEventListener('click', () => $('cats-list').querySelectorAll('input').forEach(b => { b.checked = true; }));
  $('cats-none').addEventListener('click', () => $('cats-list').querySelectorAll('input').forEach(b => { b.checked = false; }));
  $('r-export').addEventListener('click', exportCsv);

  // Κουμπαράς
  $('new-goal').addEventListener('click', () => openGoalEdit(null));
  $('goal-edit').addEventListener('click', () => openGoalEdit(goalById(state.goalId)));
  $('goal-form').addEventListener('submit', saveGoal);
  $('goal-delete').addEventListener('click', deleteGoal);
  $('move-form').addEventListener('submit', saveMove);
  goalEmoji = emojiPicker($('goal-emoji'), $('goal-icon'), $('goal-preview'), '🐷');

  // Επεξεργασία κίνησης
  $('expense-form').addEventListener('submit', saveEntry);
  $('edit-delete').addEventListener('click', deleteEntry);

  // Ρυθμίσεις
  document.querySelectorAll('[data-skind]').forEach(b => b.addEventListener('click', () => {
    state.settingsKind = b.dataset.skind;
    renderSettings();
  }));
  $('new-category').addEventListener('click', () => openCategory(null));
  $('category-form').addEventListener('submit', saveCategory);
  $('cat-delete').addEventListener('click', deleteCategory);
  categoryEmoji = emojiPicker($('cat-emoji'), $('cat-icon'), $('cat-preview'), '🏷️');
  $('export').addEventListener('click', saveBackupLocally);
  $('share-backup').addEventListener('click', shareBackup);
  $('import').addEventListener('change', importBackup);

  // Η εφαρμογή μένει ανοιχτή στο κινητό: ενημέρωσε το «σήμερα» όταν επιστρέφεις.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (!state.addDateTouched) $('add-date').value = today();
    syncDateButtons();
    render();
  });
}

// Με το «πίσω» κλείνει πρώτα το παράθυρο που είναι από πάνω.
const DIALOG_ORDER = ['ask-dialog', 'move-dialog', 'goal-edit-dialog', 'category-dialog', 'cats-dialog', 'expense-dialog', 'goal-dialog'];

async function start() {
  await openDb();
  await load();
  bind();
  setAddDate(today(), false);
  render();

  // Κουμπί «πίσω» του Android: κλείνει παράθυρο, μετά γυρίζει στο «Νέο», μετά βγαίνει.
  const { App } = window.Capacitor.Plugins;
  App.addListener('backButton', () => {
    const top = DIALOG_ORDER.map($).find(d => d.open);
    if (top) {
      top.close('');
    } else if (state.view !== 'add') {
      state.view = 'add';
      render();
      scrollTo(0, 0);
    } else {
      App.exitApp();
    }
  });
  $('storage-info').textContent = 'Τα δεδομένα είναι σε βάση SQLite μέσα στην εφαρμογή.';
}

start().catch(error => {
  console.error(error);
  document.querySelector('main').textContent = 'Η εφαρμογή δεν μπόρεσε να ανοίξει τη βάση δεδομένων.';
});
