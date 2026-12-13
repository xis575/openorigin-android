import { FORUM_ORIGIN } from './native';

const text = (el?: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() || '';
export interface AccountIdentity {
  uid: string;
  name: string;
  level?: string;
  avatar?: string;
  copy: boolean;
  save: boolean;
  profile?: string;
  uploadKey?: string;
}
export interface SecurityItem {
  title: string;
  caption: string;
  action: string;
  symbol: 'email' | 'password' | 'github' | 'security';
}

export function setupHeader(node: Element, base: string) {
  const row = node.querySelector('.o-setup-uid-row');
  const ids = row?.querySelectorAll('[data-account-uid]');
  const uid = text(ids?.[0]);
  const name = text(node.querySelector('[data-profile-name],.o-setup-who-name h2'));
  if (!row || ids?.length !== 1 || !/^\d{6,10}$/.test(uid) || !name ||
      node.closest('article,blockquote,form,.o-content,[hidden]')) return;
  const enabled = (attr: string) => Array.from(row.querySelectorAll('button[' + attr + ']')).some(b =>
    b.getAttribute(attr)?.trim() === uid && !b.closest(':disabled,[hidden],[aria-disabled="true"],[aria-hidden="true"]'));
  const identity: AccountIdentity = { uid, name, level: text(node.querySelector('.o-level')) || undefined,
    copy: enabled('data-copy-uid'), save: enabled('data-save-uid') };
  const src = node.querySelector('[data-profile-avatar] img,.o-setup-avatar-trigger img')?.getAttribute('src');
  if (src) {
    try {
      const img = new URL(src, new URL(base, FORUM_ORIGIN));
      if ([FORUM_ORIGIN, 'https://media.openorigin.link'].includes(img.origin) && !img.username && !img.password &&
          !img.pathname.startsWith('/actions/')) identity.avatar = img.href;
    } catch { /* initials provide the fallback */ }
  }
  return identity;
}

export function securityItem(node: Element) {
  const heading = node.querySelector(':scope > .o-setup-row-head, :scope > summary');
  if (!heading) return;
  const title = text(heading.querySelector('.o-setup-row-info strong, strong'));
  if (!title) return;
  const github = node.matches('.is-static') && Boolean(node.querySelector('.o-setup-gh-act'));
  const action = text(heading.querySelector('.o-setup-gh-unlink > summary, :scope > .o-setup-row-act'));
  const symbol: SecurityItem['symbol'] = github || /github/i.test(title) ? 'github'
    : /邮箱/.test(title) ? 'email' : /密码/.test(title) ? 'password' : 'security';
  const value = text(heading.querySelector('.o-setup-row-info span'));
  const protectedMail = /\[\s*email\s*protected\s*\]/i.test(value) ||
    Boolean(heading.querySelector('.__cf_email__,[data-cfemail]'));
  // Display only what the page intentionally exposes. Never decode masked mail.
  const caption = symbol === 'email' && protectedMail ? '邮箱地址已隐藏' : value;
  const item: SecurityItem = { title, caption, action, symbol };
  return { item, heading, body: github ? heading.querySelector('.o-setup-gh-act') : node };
}
