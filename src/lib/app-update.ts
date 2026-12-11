import { APP_INFO } from './app-info';

export interface ReleaseUpdate {
  version: string;
  tagName: string;
  notes: string;
  publishedAt?: string;
  releaseUrl: string;
  asset: { name: string; url: string; size: number; sha256?: string };
}
export interface AppUpdateResult { status: 'current' | 'update' | 'no_release'; release?: ReleaseUpdate }
export class AppUpdateError extends Error {
  readonly code: 'network' | 'timeout' | 'rate_limited' | 'server' | 'invalid_release' | 'no_apk';
  readonly retryAfter?: number;
  constructor(message: string, code: AppUpdateError['code'], retryAfter?: number) { super(message); this.name = 'AppUpdateError'; this.code = code; this.retryAfter = retryAfter; }
}

const MAX_API_BYTES = 1_048_576;
const MAX_APK_BYTES = 256 * 1024 * 1024;
const MAX_URL_LENGTH = 4096;
const MAX_NOTES_LENGTH = 200_000;
const CHECK_TIMEOUT_MS = 15000;
interface Version { value: string; core: string[]; prerelease: string[] }
const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function version(value: unknown): Version | undefined {
  if (typeof value !== 'string' || value.length > 128) return undefined;
  const match = value.match(/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/i);
  if (!match) return undefined;
  const prerelease = match[4]?.split('.') || [];
  if (prerelease.some((part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith('0'))) return undefined;
  return { value: value.replace(/^v/i, ''), core: match.slice(1, 4), prerelease };
}
function integerCompare(left: string, right: string): -1 | 0 | 1 { return left.length === right.length ? left === right ? 0 : left < right ? -1 : 1 : left.length < right.length ? -1 : 1; }
export function compareAppVersions(left: string, right: string): -1 | 0 | 1 {
  const a = version(left), b = version(right);
  if (!a || !b) throw new AppUpdateError('版本号不符合语义版本格式，暂时无法比较更新。', 'invalid_release');
  for (let index = 0; index < 3; index++) { const compared = integerCompare(a.core[index], b.core[index]); if (compared) return compared; }
  if (!a.prerelease.length || !b.prerelease.length) return a.prerelease.length === b.prerelease.length ? 0 : a.prerelease.length ? -1 : 1;
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
    const x = a.prerelease[index], y = b.prerelease[index];
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? -1 : 1;
    if (x === y) continue;
    const xNumber = /^\d+$/.test(x), yNumber = /^\d+$/.test(y);
    if (xNumber && yNumber) return integerCompare(x, y);
    if (xNumber !== yNumber) return xNumber ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}
function installedVersion(): string {
  try {
    const raw = window.OpenOriginAndroid?.getAppUpdateState?.();
    if (typeof raw === 'string' && raw.length <= 16384) { const state = record(JSON.parse(raw) as unknown); if (version(state?.currentVersion)) return state!.currentVersion as string; }
  } catch { /* An unavailable bridge does not override the bundled package version. */ }
  if (!version(APP_INFO.version)) throw new AppUpdateError('当前 App 版本信息不完整，暂时无法比较更新。', 'invalid_release');
  return APP_INFO.version;
}
const encodeSegment = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase());
function exactGithubUrl(value: unknown, segments: string[]): string | undefined {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH || /[\\\u0000-\u0020\u007f]/.test(value)) return undefined;
  const raw = value.match(/^https:\/\/[^/?#]+(\/[^?#]*)?$/i);
  if (!raw) return undefined;
  try {
    const url = new URL(value);
    const expected = '/' + segments.map(encodeSegment).join('/');
    if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.username || url.password || url.port || url.search || url.hash || raw[1] !== url.pathname || url.pathname !== expected) return undefined;
    return url.href;
  } catch { return undefined; }
}
function retrySeconds(headers: Headers): number | undefined {
  const retry = headers.get('Retry-After');
  const direct = retry && /^\d+$/.test(retry.trim()) ? Number(retry) : retry ? Math.ceil((Date.parse(retry) - Date.now()) / 1000) : undefined;
  if (direct && Number.isFinite(direct) && direct > 0 && direct <= 86400) return direct;
  const reset = Number(headers.get('X-RateLimit-Reset'));
  const seconds = Math.ceil(reset - Date.now() / 1000);
  return Number.isFinite(seconds) && seconds > 0 && seconds <= 86400 ? seconds : undefined;
}
async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get('Content-Length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_API_BYTES) { void response.body?.cancel().catch(() => {}); throw new AppUpdateError('GitHub 发布信息超过读取上限，请稍后重试。', 'invalid_release'); }
  let raw = '';
  const reader = response.body?.getReader();
  if (reader) {
    let bytes = 0;
    const decoder = new TextDecoder('utf-8', { fatal: true }), parts: string[] = [];
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      for (;;) {
        if (signal.aborted) throw new DOMException('检查已取消', 'AbortError');
        const chunk = await reader.read(); if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > MAX_API_BYTES) { cancel(); throw new AppUpdateError('GitHub 发布信息超过读取上限，请稍后重试。', 'invalid_release'); }
        parts.push(decoder.decode(chunk.value, { stream: true }));
      }
      parts.push(decoder.decode()); raw = parts.join('');
    } finally { signal.removeEventListener('abort', cancel); reader.releaseLock(); }
  } else { raw = await response.text(); if (new TextEncoder().encode(raw).byteLength > MAX_API_BYTES) throw new AppUpdateError('GitHub 发布信息超过读取上限，请稍后重试。', 'invalid_release'); }
  if (signal.aborted) throw new DOMException('检查已取消', 'AbortError');
  try { return JSON.parse(raw) as unknown; } catch { throw new AppUpdateError('GitHub 返回了无法识别的发布信息，请稍后重试。', 'invalid_release'); }
}
interface Candidate { name: string; url: string; size: number; digest: unknown; score: number }
function selectAsset(assets: unknown[], repository: string[], tag: string): ReleaseUpdate['asset'] {
  const candidates: Candidate[] = [];
  let oversized = false;
  const architecture = /(?:^|[._\s-])(?:arm(?:64(?:-?v8a)?|32|v[5-9][a-z0-9-]*|eabi(?:-v7a)?)?|aarch64|x86(?:[_-]64)?|x64|amd64|mips(?:64)?|riscv(?:64)?)(?=$|[._\s-])/i;
  for (const raw of assets) {
    const asset = record(raw);
    if (!asset || typeof asset.name !== 'string' || !asset.name || asset.name.length > 240 || asset.name.trim() !== asset.name || /[\\/%?#\u0000-\u001f\u007f]/.test(asset.name) || !/\.apk$/i.test(asset.name) || architecture.test(asset.name)) continue;
    if (asset.state !== undefined && asset.state !== 'uploaded') continue;
    if (typeof asset.size !== 'number' || !Number.isSafeInteger(asset.size) || asset.size <= 0) continue;
    const url = exactGithubUrl(asset.browser_download_url, [...repository, 'releases', 'download', tag, asset.name]);
    if (!url) continue;
    if (asset.size > MAX_APK_BYTES) { oversized = true; continue; }
    const universal = /(?:^|[._\s-])universal(?=$|[._\s-])/i.test(asset.name);
    const release = /(?:^|[._\s-])release(?=$|[._\s-])/i.test(asset.name);
    candidates.push({ name: asset.name, url, size: asset.size, digest: asset.digest, score: (universal ? 100 : 0) + (release ? 20 : 0) + (/^openorigin(?:[._\s-]|$)/i.test(asset.name) ? 5 : 0) });
  }
  candidates.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const selected = candidates[0];
  if (!selected && oversized) throw new AppUpdateError('该正式版本的 APK 超过 256 MiB 更新上限，请等待维护者提供符合大小限制的安装包。', 'no_apk');
  if (!selected) throw new AppUpdateError('该正式版本没有可确认兼容的通用 APK。请等待维护者提供 universal 或未限定架构的安装包。', 'no_apk');
  let sha256: string | undefined;
  if (selected.digest !== undefined && selected.digest !== null) {
    if (typeof selected.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/i.test(selected.digest)) throw new AppUpdateError('APK 的 SHA-256 摘要格式无效，暂时无法核对该安装包。', 'invalid_release');
    sha256 = selected.digest.slice(7).toLowerCase();
  }
  return { name: selected.name, url: selected.url, size: selected.size, ...(sha256 ? { sha256 } : {}) };
}
function parseRelease(payload: unknown, repository: string[]): ReleaseUpdate | undefined {
  const release = record(payload);
  if (!release || typeof release.draft !== 'boolean' || typeof release.prerelease !== 'boolean') throw new AppUpdateError('GitHub 正式发布状态不完整，请稍后重试。', 'invalid_release');
  if (release.draft || release.prerelease) return undefined;
  const parsed = version(release.tag_name);
  if (!parsed) throw new AppUpdateError('Release 标签不是可比较的语义版本，暂时无法判断更新。', 'invalid_release');
  if (parsed.prerelease.length) return undefined;
  const tagName = release.tag_name as string;
  const releaseUrl = exactGithubUrl(release.html_url, [...repository, 'releases', 'tag', tagName]);
  if (!releaseUrl || !Array.isArray(release.assets)) throw new AppUpdateError('Release 地址或安装包清单不符合当前开源仓库，请稍后重试。', 'invalid_release');
  if (release.body !== undefined && release.body !== null && typeof release.body !== 'string') throw new AppUpdateError('发布说明格式无法识别，请稍后重试。', 'invalid_release');
  const notes = typeof release.body === 'string' ? release.body : '';
  if (notes.length > MAX_NOTES_LENGTH) throw new AppUpdateError('发布说明过长，暂时无法完整读取。', 'invalid_release');
  const publishedAt = typeof release.published_at === 'string' && release.published_at.length <= 64 && Number.isFinite(Date.parse(release.published_at)) ? release.published_at : undefined;
  return { version: parsed.value, tagName, notes, ...(publishedAt ? { publishedAt } : {}), releaseUrl, asset: selectAsset(release.assets, repository, tagName) };
}

// Importing the service never contacts GitHub. The caller invokes this only after
// the user asks to check; this function never downloads or opens an APK.
export async function checkForAppUpdate(signal?: AbortSignal): Promise<AppUpdateResult> {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(APP_INFO.repository)) throw new AppUpdateError('开源仓库配置不完整，暂时无法检查更新。', 'invalid_release');
  if (signal?.aborted) throw new DOMException('检查已取消', 'AbortError');
  const current = installedVersion(), repository = APP_INFO.repository.split('/');
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, CHECK_TIMEOUT_MS);
  let onAbort: () => void = () => {};
  const cancelled = new Promise<never>((_resolve, reject) => { onAbort = () => reject(new DOMException('检查已取消', 'AbortError')); controller.signal.addEventListener('abort', onAbort, { once: true }); });
  try {
    return await Promise.race([cancelled, (async (): Promise<AppUpdateResult> => {
      const response = await fetch(`https://api.github.com/repos/${APP_INFO.repository}/releases/latest`, { method: 'GET', credentials: 'omit', mode: 'cors', redirect: 'error', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      if (response.status === 404) return { status: 'no_release' };
      if (response.status === 429 || response.status === 403 && response.headers.get('X-RateLimit-Remaining') === '0') { const retry = retrySeconds(response.headers); throw new AppUpdateError(`GitHub 请求频率已达上限，请${retry ? `约 ${retry} 秒后` : '稍后'}重试。`, 'rate_limited', retry); }
      if (response.status >= 500) throw new AppUpdateError(`GitHub 服务暂时不可用（${response.status}），请稍后重试。`, 'server');
      if (!response.ok) throw new AppUpdateError(`GitHub 更新检查失败（${response.status}），请稍后重试。`, 'network');
      if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) throw new AppUpdateError('GitHub 返回了非 JSON 内容，暂时无法确认更新。', 'invalid_release');
      const release = parseRelease(await readJson(response, controller.signal), repository);
      if (!release) return { status: 'no_release' };
      return { status: compareAppVersions(release.version, current) > 0 ? 'update' : 'current', release };
    })()]);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('检查已取消', 'AbortError');
    if (timedOut) throw new AppUpdateError('检查更新超时，请检查网络后重试。', 'timeout');
    if (error instanceof AppUpdateError) throw error;
    throw new AppUpdateError('无法连接 GitHub 检查更新，请检查网络后重试。', 'network');
  } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); controller.signal.removeEventListener('abort', onAbort); }
}
