import { act, createElement, Fragment, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguagePage from '../components/LanguagePage';
import { UI_CATALOG_VERSION, UI_LANGUAGE_CACHE_KEY, UI_LANGUAGE_PREF_KEY, UI_LANGUAGES, UI_SOURCE_TEXTS, UiLanguageProvider, loadUiCatalog, useUiText, type UiLanguageId, type UiTextContextValue } from './ui-language';

const fetchMock = vi.fn<typeof fetch>();
let host: HTMLDivElement, root: Root | undefined, current: UiTextContextValue;
const translated = (target: string, source: string) => `${target}:${source}`;
function response(language: UiLanguageId): Response {
  const target = UI_LANGUAGES.find(option => option.id === language)!.lang;
  return new Response(JSON.stringify(UI_SOURCE_TEXTS.map(source => ({ detectedLanguage: { language: 'zh-Hans' }, translations: [{ text: translated(target, source), to: target }] }))), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
function Probe() { current = useUiText(); return createElement('p', { id: 'ui-language-probe' }, current.t('首页'), '|', current.t('私人帖子标题-不属于固定界面')); }
async function mount(children: ReactNode = createElement(UiLanguageProvider, null, createElement(Probe))) { root = createRoot(host); await act(async () => root!.render(children)); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetchMock);
  localStorage.clear(); fetchMock.mockReset();
  host = document.createElement('div'); document.body.append(host);
});
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('固定界面翻译协议', () => {
  it.each(UI_LANGUAGES)('$id 使用网站的目标映射，简中为零请求，其余仅发送固定白名单', async option => {
    fetchMock.mockResolvedValue(response(option.id));
    const values = await loadUiCatalog(option.id);
    if (option.id === 'chinese_simplified') { expect(values).toEqual(UI_SOURCE_TEXTS); expect(fetchMock).not.toHaveBeenCalled(); return; }
    expect(values[0]).toBe(translated(option.lang, UI_SOURCE_TEXTS[0]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain(`to=${encodeURIComponent(option.edgeTo)}`);
    expect(options).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', mode: 'cors', redirect: 'error' });
    expect(JSON.parse(String(options?.body))).toEqual(UI_SOURCE_TEXTS);
    expect(String(options?.body)).not.toContain('私人帖子标题');
  });

  it('拒绝不在允许列表内的目标、错误语言、缺项及无文本响应', async () => {
    await expect(loadUiCatalog('unknown' as UiLanguageId)).rejects.toThrow('Unknown UI language');
    expect(fetchMock).not.toHaveBeenCalled();
    for (const body of [[], UI_SOURCE_TEXTS.map(() => ({ translations: [{ text: 'valid', to: 'ja' }] })), UI_SOURCE_TEXTS.map(() => ({ translations: [{ text: '', to: 'en' }] }))]) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body)));
      await expect(loadUiCatalog('english')).rejects.toThrow();
    }
  });

  it('请求在超时后终止，不自动重试或换认证通道', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })));
    const request = loadUiCatalog('english');
    const rejection = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(15000); await rejection;
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});

describe('React 固定界面语言状态', () => {
  it('无Provider时为无副作用identity；默认简中也不发任何请求', async () => {
    await mount(createElement(Probe));
    expect(current.t('首页')).toBe('首页'); expect(current.status).toBe('original');
    await act(async () => root!.render(createElement(UiLanguageProvider, null, createElement(Probe))));
    expect(current.language).toBe('chinese_simplified'); expect(fetchMock).not.toHaveBeenCalled();
  });

  it('英文只替换白名单，动态内容保持原样，并使用独立偏好键保存', async () => {
    fetchMock.mockResolvedValue(response('english'));
    localStorage.setItem('to', 'japanese');
    await mount(); await act(async () => current.setLanguage('english'));
    expect(current.status).toBe('ready'); expect(current.t('首页')).toBe('en:首页');
    expect(current.t('私人帖子标题-不属于固定界面')).toBe('私人帖子标题-不属于固定界面');
    expect(current.t('动态错误：账号123')).toBe('动态错误：账号123');
    expect(localStorage.getItem(UI_LANGUAGE_PREF_KEY)).toBe('english'); expect(localStorage.getItem('to')).toBe('japanese');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(UI_SOURCE_TEXTS); expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('恢复当前版本缓存时无需联网；旧catalog版本不复用', async () => {
    localStorage.setItem(UI_LANGUAGE_PREF_KEY, 'english');
    const values = UI_SOURCE_TEXTS.map(source => 'cached:' + source);
    localStorage.setItem(UI_LANGUAGE_CACHE_KEY, JSON.stringify({ revision: UI_CATALOG_VERSION, translations: { english: values } }));
    await mount(); expect(current.t('首页')).toBe('cached:首页'); expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => root!.unmount()); root = undefined;
    localStorage.setItem(UI_LANGUAGE_CACHE_KEY, JSON.stringify({ revision: 'old', translations: { english: values } }));
    fetchMock.mockResolvedValue(response('english')); await mount();
    expect(current.t('首页')).toBe('en:首页'); expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('StrictMode恢复非简中偏好时只实际请求一次', async () => {
    localStorage.setItem(UI_LANGUAGE_PREF_KEY, 'english'); fetchMock.mockResolvedValue(response('english'));
    await mount(createElement(StrictMode, null, createElement(UiLanguageProvider, null, createElement(Probe))));
    expect(current.status).toBe('ready'); expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('失败明确保持原文，可显式重试，恢复简中不发请求', async () => {
    fetchMock.mockResolvedValueOnce(new Response('rate limited', { status: 429 })).mockResolvedValueOnce(response('english'));
    await mount(); await act(async () => current.setLanguage('english'));
    expect(current.status).toBe('error'); expect(current.error).toContain('当前显示简体中文'); expect(current.t('首页')).toBe('首页'); expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => current.retry()); expect(current.status).toBe('ready'); expect(current.t('首页')).toBe('en:首页');
    await act(async () => current.resetLanguage()); expect(current.status).toBe('original'); expect(current.t('首页')).toBe('首页'); expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('快速切换时终止旧请求；旧结果或失败不覆盖新语言，恢复简中取消在途请求', async () => {
    const english = deferred<Response>(), japanese = deferred<Response>(), korean = deferred<Response>();
    fetchMock.mockReturnValueOnce(english.promise).mockReturnValueOnce(japanese.promise).mockReturnValueOnce(korean.promise);
    await mount(); await act(async () => current.setLanguage('english')); expect(current.status).toBe('loading');
    const oldSignal = fetchMock.mock.calls[0][1]?.signal;
    await act(async () => current.setLanguage('japanese')); expect(oldSignal?.aborted).toBe(true);
    await act(async () => japanese.resolve(response('japanese'))); expect(current.t('首页')).toBe('ja:首页');
    await act(async () => english.resolve(response('english'))); expect(current.t('首页')).toBe('ja:首页'); expect(current.language).toBe('japanese');
    await act(async () => current.setLanguage('korean')); const latestSignal = fetchMock.mock.calls[2][1]?.signal;
    await act(async () => current.resetLanguage()); expect(latestSignal?.aborted).toBe(true); expect(current.t('首页')).toBe('首页');
    await act(async () => korean.resolve(response('korean'))); expect(current.status).toBe('original'); expect(current.t('首页')).toBe('首页');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('缓存损坏或存储被禁用时仍可选择并取得翻译', async () => {
    localStorage.setItem(UI_LANGUAGE_CACHE_KEY, '{bad json');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('disabled'); });
    fetchMock.mockResolvedValue(response('english')); await mount();
    await act(async () => current.setLanguage('english'));
    expect(current.status).toBe('ready'); expect(current.t('首页')).toBe('en:首页');
  });

  it('语言页提供12个真实选择、失败重试、返回及恢复原文，RTL只作用于页面固定UI', async () => {
    const onBack = vi.fn();
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(response('arabic'));
    await mount(createElement(UiLanguageProvider, null, createElement(Fragment, null, createElement(LanguagePage, { onBack }), createElement(Probe))));
    expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(12);
    const arabic = host.querySelector<HTMLInputElement>('input[value="arabic"]')!;
    await act(async () => arabic.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('当前显示简体中文'); expect(host.querySelector('.oo-language-page')?.getAttribute('dir')).toBe('ltr');
    await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes('重试翻译'))!.click());
    expect(current.status).toBe('ready'); expect(host.querySelector('.oo-language-page')?.getAttribute('dir')).toBe('rtl');
    expect(document.documentElement.getAttribute('dir')).not.toBe('rtl');
    await act(async () => host.querySelector<HTMLButtonElement>('header button')!.click()); expect(onBack).toHaveBeenCalledOnce();
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-language-reset')!.click()); expect(current.status).toBe('original');
    expect(host.querySelector<HTMLInputElement>('input[value="chinese_simplified"]')?.checked).toBe(true); expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
