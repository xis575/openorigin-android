export const FORUM_ORIGIN = 'https://openorigin.link';

declare global {
  interface Window {
    OpenOriginAndroid?: {
      openPage(url: string): void;
      share(title: string, url: string): void;
      setTheme(mode: string): void;
      beginGithub(authorizeUrl: string): void;
      download?(url: string, fileName: string): void;
      ready?(): void;
      downloadAppUpdate?(url: string, sha256: string, size: number): void;
      cancelAppUpdate?(): void;
      installAppUpdate?(): void;
      getAppUpdateState?(): string;
    };
  }
}

export function forumUrl(path: string): string {
  const url = new URL(path, FORUM_ORIGIN);
  if (url.origin !== FORUM_ORIGIN || url.username || url.password) {
    throw new Error('链接不属于 openorigin');
  }
  return url.href;
}

export function openForumPage(path: string): void {
  const url = forumUrl(path);
  const navigation = new CustomEvent('openorigin:navigate', { detail: { path: url }, cancelable: true });
  if (window.dispatchEvent(navigation)) notify('页面暂未就绪，请稍后重试。');
}

export function openAppPage(path: string): void {
  const url = forumUrl(path);
  const navigation = new CustomEvent('openorigin:navigate', { detail: { path: url, mode: 'page' }, cancelable: true });
  if (window.dispatchEvent(navigation)) notify('页面暂未就绪，请稍后重试。');
}

export function notify(message: string): void {
  window.dispatchEvent(new CustomEvent('openorigin:notification', { detail: { message } }));
}

export function showContentLink(path: string): void {
  try {
    const url = new URL(path, FORUM_ORIGIN);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) { notify('链接格式不受支持。'); return; }
    if (url.origin === FORUM_ORIGIN) openForumPage(url.href);
    else window.dispatchEvent(new CustomEvent('openorigin:content-link', { detail: { url: url.href } }));
  } catch { notify('链接格式不正确。'); }
}

export async function copyText(value: string, fallback: 'link' | 'text' = 'link'): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
    else {
      const input = document.createElement('textarea'); input.value = value; input.readOnly = true;
      input.style.position = 'fixed'; input.style.opacity = '0'; document.body.append(input);
      try { input.select(); if (!document.execCommand('copy')) throw new Error(); }
      finally { input.remove(); }
    }
    notify('已复制');
  } catch {
    if (fallback === 'text') { notify('未能复制，请长按文字手动复制。'); return; }
    window.dispatchEvent(new CustomEvent('openorigin:content-link', { detail: { url: value } }));
    notify('可长按链接选择并复制。');
  }
}

export function downloadForumFile(path: string, fileName?: string): void {
  let url: URL;
  let decodedPath: string;
  try { url = new URL(path, FORUM_ORIGIN); decodedPath = decodeURIComponent(url.pathname); }
  catch { notify('下载链接格式不正确。'); return; }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !['openorigin.link', 'media.openorigin.link'].includes(url.hostname) || decodedPath.startsWith('/__openorigin_android__/')) {
    notify('下载链接不属于论坛附件服务。'); return;
  }
  if (window.OpenOriginAndroid?.download) { window.OpenOriginAndroid.download(url.href, fileName || ''); return; }
  notify('请在安卓 App 中保存附件。');
}

export function shareForumPage(title: string, path: string): void {
  const url = forumUrl(path);
  if (window.OpenOriginAndroid) window.OpenOriginAndroid.share(title, url);
  else if (navigator.share) void navigator.share({ title, url }).catch((error: unknown) => { if (!(error instanceof DOMException && error.name === 'AbortError')) void copyText(url); });
  else void copyText(url);
}

export function syncNativeTheme(mode: 'system' | 'light' | 'dark'): void {
  window.OpenOriginAndroid?.setTheme(mode);
}
