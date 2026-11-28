const $ = id => document.getElementById(id);
const movementForm = $('movement-form');
const categoryForm = $('category-form');
const deleteForm = $('delete-form');
const month = $('month');
const typeFilter = $('type-filter');
const categoryFilter = $('category-filter');
const allMonths = $('all-months');

const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const bogotaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => {
  const parts = Object.fromEntries(bogotaDate.formatToParts(new Date()).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
};
const money = cents => peso.format(cents / 100);
month.value = today().slice(0, 7);
$('today-label').textContent = new Intl.DateTimeFormat('es-CO', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota',
}).format(new Date());

const views = {
  inicio: ['Inicio', 'Lleva el control de tus ingresos y gastos en un solo lugar.'],
  movimientos: ['Movimientos', 'Consulta y actualiza tus ingresos y gastos.'],
  categorias: ['Categorías', 'Personaliza cómo agrupas tus movimientos.'],
  resumen: ['Resúmenes', 'Compara tus ingresos y gastos y revisa el saldo de cada mes.'],
};
let view = 'inicio';
let categories = [];
let summary;
let page = 1;
let revision = 0;
let toastTimeout;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function message(node, text = '') {
  node.textContent = text;
  node.hidden = !text;
}

function notify(text) {
  clearTimeout(toastTimeout);
  $('toast').textContent = text;
  toastTimeout = setTimeout(() => { $('toast').textContent = ''; }, 3300);
}

async function api(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No se pudo conectar con Pa’l Gasto. Comprueba que el servidor esté activo.');
  }
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo completar la operación.');
  return data;
}

function categoryOptions(select, type, firstLabel, selected = '') {
  select.replaceChildren(new Option(firstLabel, ''));
  for (const category of categories) {
    if (!type || category.tipo === type) select.add(new Option(category.nombre, category._id));
  }
  select.value = Array.from(select.options).some(option => option.value === selected) ? selected : '';
}

function renderLayout() {
  const [title, description] = views[view];
  $('page-title').textContent = title;
  $('breadcrumb').textContent = title;
  $('page-description').textContent = description;
  document.title = title + " · Pa'l Gasto";
  $('new-label').textContent = view === 'categorias' ? 'Nueva categoría' : 'Nuevo movimiento';
  for (const link of document.querySelectorAll('[data-view]')) {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const listing = view === 'movimientos';
  const reporting = view === 'resumen';
  $('dashboard').hidden = view !== 'inicio' && !reporting;
  $('movements-panel').hidden = view !== 'inicio' && !listing;
  $('period-toolbar').hidden = view === 'categorias';
  $('categories-panel').hidden = view !== 'categorias';
  $('movement-filters').hidden = !listing;
  $('all-movements').hidden = listing;
  $('summary-filter').hidden = !reporting;
  $('section-label').textContent = listing ? 'Historial' : 'Tu actividad del mes';
  $('movements-title').textContent = listing ? 'Historial de movimientos' : 'Movimientos recientes';
  $('movements-description').textContent = listing ? 'Filtra los registros por fecha, tipo o categoría' : 'Últimos registros de este mes';
  $('balance-label').textContent = reporting ? 'Saldo del mes' : 'Saldo total';
  $('balance-note').textContent = reporting ? 'Ingresos menos gastos del mes' : 'Todos tus movimientos';
  month.disabled = listing && allMonths.checked;
}

function renderChart(days, period) {
  const [year, monthNumber] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const ranges = [1, 8, 15, 22].map((start, index) => ({
    start, end: index === 3 ? lastDay : start + 6, ingreso: 0, gasto: 0,
  }));
  for (const entry of days) {
    const day = Number(entry.fecha.slice(-2));
    ranges.find(range => day >= range.start && day <= range.end)[entry.tipo] += entry.monto;
  }
  const max = Math.max(...ranges.flatMap(range => [range.ingreso, range.gasto]), 1);
  const plot = element('div', 'plot');
  const axis = element('div', 'axis');
  axis.setAttribute('aria-hidden', 'true');
  for (const range of ranges) {
    const label = range.start + '–' + range.end;
    axis.append(element('span', '', label));
    const group = element('div', 'bar-group');
    if (days.length) {
      group.tabIndex = 0;
      group.setAttribute('role', 'img');
      group.title = 'Días ' + label + ' · Ingresos ' + money(range.ingreso) + ' · Gastos ' + money(range.gasto);
      group.setAttribute('aria-label', group.title);
    }
    for (const [type, className] of [['ingreso', 'income'], ['gasto', 'expense']]) {
      const bar = element('span', 'bar ' + className);
      bar.style.height = (range[type] ? Math.max(2, range[type] / max * 100) : 0) + '%';
      group.append(bar);
    }
    plot.append(group);
  }
  if (!days.length) {
    const empty = element('div', 'chart-empty');
    empty.append(element('span', '', 'Sin movimientos para este mes'));
    plot.append(empty);
  }
  $('chart').replaceChildren(plot, axis);
}

function renderBreakdown() {
  const type = view === 'resumen' ? $('summary-type').value : 'gasto';
  const expenses = type === 'gasto';
  $('breakdown-title').textContent = expenses ? 'Gastos por categoría' : 'Ingresos por categoría';
  $('category-chart').replaceChildren();
  if (!summary) return;
  const rows = summary.categorias.filter(category => category.tipo === type);
  if (!rows.length) {
    const empty = element('div', 'breakdown-empty');
    empty.append(element('span', 'ring'), element('strong', '', expenses ? 'Aún no hay gastos' : 'Aún no hay ingresos'),
      element('span', '', 'Aquí verás los totales por categoría.'));
    $('category-chart').append(empty);
    return;
  }
  const list = element('ul', 'breakdown-list');
  const total = expenses ? summary.periodo.gastos : summary.periodo.ingresos;
  for (const row of rows) {
    const percent = Math.round(row.monto / total * 100);
    const item = element('li');
    const label = element('div');
    label.append(element('span', '', row.nombre), element('strong', '', money(row.monto) + ' · ' + percent + '%'));
    const meter = element('div', 'meter');
    meter.setAttribute('aria-hidden', 'true');
    const fill = element('span');
    fill.style.width = (row.monto / total * 100) + '%';
    meter.append(fill);
    item.append(label, meter);
    list.append(item);
  }
  $('category-chart').append(list);
}

function renderSummary(data, period) {
  summary = data;
  $('balance').textContent = money(view === 'resumen' ? data.periodo.saldo : data.historico.saldo);
  $('income').textContent = money(data.periodo.ingresos);
  $('expense').textContent = money(data.periodo.gastos);
  renderChart(data.dias, period);
  renderBreakdown();
}

function action(label, handler, className = '') {
  const button = element('button', 'text-button ' + className, label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

function renderMovements(data, limit) {
  const { movimientos, total } = data;
  const panel = $('movement-list');
  const pages = Math.max(1, Math.ceil(total / limit));
  $('pagination').hidden = view !== 'movimientos' || pages <= 1;
  $('previous-page').disabled = page <= 1;
  $('next-page').disabled = page >= pages;
  $('page-number').textContent = 'Página ' + page + ' de ' + pages;
  if (!movimientos.length) {
    const empty = element('div', 'empty-movements');
    empty.append(element('strong', '', 'No hay movimientos para mostrar'),
      element('p', '', view === 'inicio' ? 'Registra un ingreso o un gasto para empezar.' : 'Cambia los filtros o registra un movimiento.'));
    panel.replaceChildren(empty);
    return;
  }
  const wrapper = element('div', 'table-wrap');
  const table = element('table');
  const head = table.createTHead().insertRow();
  for (const label of ['Descripción', 'Categoría', 'Fecha', 'Monto', 'Acciones']) {
    const cell = element('th', label === 'Monto' ? 'amount' : '', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const item of movimientos) {
    const row = body.insertRow();
    row.insertCell().textContent = item.descripcion;
    row.insertCell().textContent = item.categoria?.nombre ?? 'Sin categoría';
    row.insertCell().textContent = shortDate.format(new Date(item.fecha + 'T00:00:00Z'));
    const incoming = item.tipo === 'ingreso';
    const amount = row.insertCell();
    amount.className = 'amount ' + (incoming ? 'income-text' : 'expense-text');
    amount.textContent = (incoming ? '+' : '−') + money(item.monto);
    const actions = row.insertCell();
    actions.className = 'row-actions';
    const edit = action('Editar', () => openMovement(item));
    const remove = action('Eliminar', () => openDelete(item, 'movimientos'), 'delete-action');
    edit.setAttribute('aria-label', 'Editar ' + item.descripcion);
    remove.setAttribute('aria-label', 'Eliminar ' + item.descripcion);
    actions.append(edit, remove);
  }
  wrapper.append(table);
  panel.replaceChildren(wrapper);
}

function renderCategories() {
  for (const [type, id] of [['ingreso', 'income-categories'], ['gasto', 'expense-categories']]) {
    const entries = categories.filter(category => category.tipo === type);
    const rows = entries.map(category => {
      const row = element('div', 'category-row');
      const edit = action('Editar', () => openCategory(category));
      const remove = action('Eliminar', () => openDelete(category, 'categorias'), 'delete-action');
      edit.setAttribute('aria-label', 'Editar categoría ' + category.nombre);
      remove.setAttribute('aria-label', 'Eliminar categoría ' + category.nombre);
      const actions = element('div', 'category-actions');
      actions.append(edit, remove);
      row.append(element('span', '', category.nombre), actions);
      return row;
    });
    $(id).replaceChildren(...(rows.length ? rows : [element('p', 'empty-movements', 'Aún no hay categorías.')]));
  }
}

async function refresh() {
  const request = ++revision;
  const period = month.value || today().slice(0, 7);
  month.value = period;
  renderLayout();
  message($('feedback'));
  const listing = view === 'movimientos';
  const showSummary = view === 'inicio' || view === 'resumen';
  const showMovements = view === 'inicio' || listing;
  const limit = listing ? 20 : 5;
  const params = new URLSearchParams({ pagina: listing ? page : 1, limite: limit });
  if (!listing || !allMonths.checked) params.set('mes', period);
  if (listing && typeFilter.value) params.set('tipo', typeFilter.value);
  if (listing && categoryFilter.value) params.set('categoria', categoryFilter.value);
  if (showSummary) {
    summary = undefined;
    for (const id of ['balance', 'income', 'expense']) $(id).textContent = '—';
    $('chart').replaceChildren();
    renderBreakdown();
  }
  if (showMovements) {
    $('movement-list').replaceChildren(element('p', 'empty-movements', 'Cargando movimientos…'));
    $('pagination').hidden = true;
  }
  try {
    const [categoryData, summaryData, movementData] = await Promise.all([
      api('categorias'),
      showSummary ? api('resumen?mes=' + encodeURIComponent(period)) : null,
      showMovements ? api('movimientos?' + params) : null,
    ]);
    if (request !== revision) return;
    categories = categoryData;
    categoryOptions(categoryFilter, typeFilter.value, 'Todas las categorías', categoryFilter.value);
    if (view === 'categorias') renderCategories();
    if (summaryData) renderSummary(summaryData, period);
    if (movementData) {
      const lastPage = Math.max(1, Math.ceil(movementData.total / limit));
      if (listing && page > lastPage) {
        page = lastPage;
        return refresh();
      }
      renderMovements(movementData, limit);
    }
  } catch (error) {
    if (request !== revision) return;
    if (showMovements) $('movement-list').replaceChildren();
    message($('feedback'), error.message);
  }
}

function openMovement(item) {
  movementForm.reset();
  movementForm.dataset.id = item?._id ?? '';
  $('movement-heading').textContent = item ? 'Editar movimiento' : 'Nuevo movimiento';
  const fields = movementForm.elements;
  fields.tipo.value = item?.tipo ?? 'gasto';
  fields.descripcion.value = item?.descripcion ?? '';
  fields.monto.value = item ? String(item.monto / 100).replace('.', ',') : '';
  fields.fecha.value = item?.fecha ?? today();
  categoryOptions(fields.categoria, fields.tipo.value, 'Selecciona una categoría', item?.categoria?._id);
  message(movementForm.querySelector('.form-error'));
  $('movement-dialog').showModal();
}

function openCategory(item) {
  categoryForm.reset();
  categoryForm.dataset.id = item?._id ?? '';
  $('category-heading').textContent = item ? 'Editar categoría' : 'Nueva categoría';
  $('category-type-label').hidden = Boolean(item);
  categoryForm.elements.nombre.value = item?.nombre ?? '';
  categoryForm.elements.tipo.value = item?.tipo ?? 'gasto';
  message(categoryForm.querySelector('.form-error'));
  $('category-dialog').showModal();
}

function openDelete(item, resource) {
  const category = resource === 'categorias';
  deleteForm.dataset.id = item._id;
  deleteForm.dataset.resource = resource;
  $('delete-heading').textContent = category ? 'Eliminar categoría' : 'Eliminar movimiento';
  $('delete-description').textContent = category
    ? '¿Quieres eliminar «' + item.nombre + '»? Puedes eliminarla si no tiene movimientos asociados.'
    : 'Se eliminará «' + item.descripcion + '» y se recalcularán los saldos.';
  message(deleteForm.querySelector('.form-error'));
  $('delete-dialog').showModal();
}

function bindForm(form, save) {
  const dialog = form.closest('dialog');
  const submit = form.querySelector('[type="submit"]');
  for (const button of form.querySelectorAll('[data-close]')) button.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const errorBox = form.querySelector('.form-error');
    message(errorBox);
    const values = Object.fromEntries(new FormData(form));
    for (const button of form.querySelectorAll('button')) button.disabled = true;
    try {
      const result = await save(values, form.dataset.id);
      dialog.close();
      notify(result);
      await refresh();
    } catch (error) {
      message(errorBox, error.message);
    } finally {
      for (const button of form.querySelectorAll('button')) button.disabled = false;
    }
  });
}

bindForm(movementForm, async (values, id) => {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(values.monto.trim());
  if (!match) throw new Error('Escribe un monto positivo, sin separador de miles y con hasta dos decimales.');
  const monto = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  await api(id ? 'movimientos/' + id : 'movimientos', id ? 'PUT' : 'POST', {
    descripcion: values.descripcion, tipo: values.tipo, categoria: values.categoria, fecha: values.fecha, monto,
  });
  if (!id && view !== 'categorias' && !(view === 'movimientos' && allMonths.checked)) {
    month.value = values.fecha.slice(0, 7);
    page = 1;
    if (view === 'movimientos') {
      typeFilter.value = '';
      categoryFilter.value = '';
    }
  }
  return id ? 'Movimiento actualizado.' : 'Movimiento registrado.';
});

bindForm(categoryForm, async (values, id) => {
  await api(id ? 'categorias/' + id : 'categorias', id ? 'PATCH' : 'POST', values);
  return id ? 'Categoría actualizada.' : 'Categoría creada.';
});

bindForm(deleteForm, async (_values, id) => {
  const resource = deleteForm.dataset.resource;
  await api(resource + '/' + id, 'DELETE');
  return resource === 'categorias' ? 'Categoría eliminada.' : 'Movimiento eliminado.';
});

function navigate(focus = false) {
  const route = location.hash.slice(1);
  view = Object.hasOwn(views, route) ? route : 'inicio';
  page = 1;
  refresh();
  if (focus) $('page-title').focus();
}

$('new-item').addEventListener('click', () => {
  if (view === 'categorias') openCategory();
  else openMovement();
});
movementForm.addEventListener('change', event => {
  if (event.target.name === 'tipo') categoryOptions(movementForm.elements.categoria, event.target.value, 'Selecciona una categoría');
});
typeFilter.addEventListener('change', () => categoryOptions(categoryFilter, typeFilter.value, 'Todas las categorías'));
for (const control of [month, typeFilter, categoryFilter, allMonths]) control.addEventListener('change', () => {
  page = 1;
  refresh();
});
$('summary-type').addEventListener('change', renderBreakdown);
$('previous-page').addEventListener('click', () => { page--; refresh(); });
$('next-page').addEventListener('click', () => { page++; refresh(); });
window.addEventListener('hashchange', () => navigate(true));
navigate();
