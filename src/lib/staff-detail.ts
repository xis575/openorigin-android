const rowSelector = '.o-staff-detail,.o-message-item';
const content = '.o-message-body,.o-content,blockquote,pre,template,[hidden],[aria-hidden="true"]';

function topLevel(main: Element, selector: string) {
  return Array.from(main.querySelectorAll(selector)).filter(row =>
    !row.closest(content + ',form') && !row.parentElement?.closest(rowSelector));
}

/** Use the same detail for rendering and for checking the requested staff ID. */
export function findStaffDetail(main: Element): Element | null {
  const details = topLevel(main, '.o-staff-detail');
  return details.length === 1 && details[0].hasAttribute('data-staff-message') ? details[0] : null;
}

function matchesLegacyRow(row: Element, id: string) {
  const ids: string[] = [];
  if (row.hasAttribute('data-message-id')) ids.push(row.getAttribute('data-message-id')!);
  for (const form of row.querySelectorAll('form')) {
    if (form.closest(content) || form.closest(rowSelector) !== row) continue;
    const fields = Array.from(form.querySelectorAll<HTMLInputElement>('input[name]:not(:disabled)'))
      .filter(field => !field.closest(content) && field.closest(rowSelector) === row);
    const actions = fields.filter(field => field.name === 'action');
    if (!actions.some(field => field.value === 'staff_message_read')) continue;
    const target = fields.filter(field => ['id', 'staff_message_id', 'message_id'].includes(field.name));
    if (actions.length !== 1 || target.length !== 1) return false;
    ids.push(target[0].value);
  }
  return ids.length > 0 && ids.every(value => value === id);
}

/** A redirected list or a different announcement is not the requested detail. */
export function matchesStaffDetail(main: Element, pageUrl: URL): boolean {
  const params = pageUrl.searchParams;
  const views = params.getAll('view');
  if (pageUrl.pathname !== '/notice' || !views.includes('staff')) return true;
  const ids = ['id', 'staff_message_id', 'message_id'].flatMap(key => params.getAll(key));
  if (!ids.length) return true;
  const [id] = ids;
  if (views.length !== 1 || ids.length !== 1 || !/^[1-9]\d{0,18}$/.test(id)) return false;

  const rows = topLevel(main, rowSelector);
  const details = rows.filter(row => row.matches('.o-staff-detail'));
  const row = details.length ? details[0] : rows[0];
  if (!row || row.closest('[data-notice-view]:not([data-notice-view="staff"])')) return false;
  if (details.length) return details.length === 1 && row.getAttribute('data-staff-message') === id;
  return rows.length === 1 && matchesLegacyRow(row, id);
}
