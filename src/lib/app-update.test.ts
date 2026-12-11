import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_INFO } from './app-info';
import { checkForAppUpdate, compareAppVersions } from './app-update';

const repo = APP_INFO.repository;
const tag = 'v99.0.0';
const filename = 'openorigin-universal-release.apk';
const download = (name = filename, releaseTag = tag) => `https://github.com/${repo}/releases/download/${encodeURIComponent(releaseTag)}/${encodeURIComponent(name)}`;
const asset = (name = filename, overrides: Record<string, unknown> = {}) => ({ name, browser_download_url: download(name), size: 123456, state: 'uploaded', ...overrides });
const release = (overrides: Record<string, unknown> = {}) => ({ draft: false, prerelease: false, tag_name: tag, html_url: `https://github.com/${repo}/releases/tag/${tag}`, body: '更新说明\n保留原始纯文本 <script>doNotExecute()</script>', published_at: '2026-12-10T12:00:00Z', assets: [asset()], ...overrides });
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); delete window.OpenOriginAndroid; });
afterEach(() => { delete window.OpenOriginAndroid; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('应用版本与Release元数据', () => {
  it('APP_INFO读取受控配置，单纯导入模块没有网络或下载', () => {
    expect(APP_INFO).toMatchObject({ name: 'openorigin', packageId: 'link.openorigin.app', repository: 'xis575/openorigin-android', repositoryUrl: 'https://github.com/xis575/openorigin-android' });
    expect(APP_INFO.version).toMatch(/^\d+\.\d+\.\d+/); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('按语义版本比较v前缀、构建号、预发布数字及大整数，不用字符串排序', () => {
    expect(compareAppVersions('v1.10.0', '1.9.9')).toBe(1);
    expect(compareAppVersions('1.0.0+build.7', 'v1.0.0+build.8')).toBe(0);
    expect(compareAppVersions('1.0.0-rc.2', '1.0.0-rc.10')).toBe(-1);
    expect(compareAppVersions('1.0.0-rc.10', '1.0.0')).toBe(-1);
    expect(compareAppVersions('1.0.0-1', '1.0.0-alpha')).toBe(-1);
    expect(compareAppVersions('9007199254740993.0.0', '9007199254740992.0.0')).toBe(1);
    for (const bad of ['1.2', '01.2.3', '1.0.0-rc.01', 'v1.2.3/../../', 'latest']) expect(() => compareAppVersions(bad, '1.0.0')).toThrow();
  });
  it('显式GET准确仓库API，返回纯文本说明与APK元数据，不下载文件', async () => {
    fetchMock.mockResolvedValueOnce(json(release()));
    const result = await checkForAppUpdate();
    expect(result).toMatchObject({ status: 'update', release: { version: '99.0.0', tagName: tag, notes: release().body, publishedAt: '2026-12-10T12:00:00Z', asset: { name: filename, size: 123456, url: download() } } });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.github.com/repos/${repo}/releases/latest`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit', mode: 'cors', redirect: 'error', cache: 'no-store' });
    expect(JSON.stringify(fetchMock.mock.calls[0][1]?.headers)).not.toMatch(/authorization|cookie/i);
    expect(result.release?.notes).toContain('<script>doNotExecute()</script>');
  });
  it('404真实无Release，不能误报已经是最新版', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }));
    expect(await checkForAppUpdate()).toEqual({ status: 'no_release' }); expect(fetchMock).toHaveBeenCalledOnce();
  });
  it('草稿、预发布标志与预发布标签不成为正式更新', async () => {
    for (const data of [release({ draft: true }), release({ prerelease: true }), release({ tag_name: 'v99.0.0-beta.1' })]) {
      fetchMock.mockResolvedValueOnce(json(data)); expect(await checkForAppUpdate()).toEqual({ status: 'no_release' });
    }
  });
  it('GitHub版本比当前版本旧时为current，但仍要求发布包有效', async () => {
    const old = 'v0.0.1'; fetchMock.mockResolvedValueOnce(json(release({ tag_name: old, html_url: `https://github.com/${repo}/releases/tag/${old}`, assets: [asset(filename, { browser_download_url: download(filename, old) })] })));
    expect(await checkForAppUpdate()).toMatchObject({ status: 'current', release: { version: '0.0.1' } });
  });
  it('优先合法Native当前版本；桥不可用或版本无效时回退package版本', async () => {
    window.OpenOriginAndroid = { openPage() {}, share() {}, setTheme() {}, beginGithub() {}, getAppUpdateState: () => JSON.stringify({ currentVersion: '100.0.0' }) };
    fetchMock.mockResolvedValueOnce(json(release())); expect((await checkForAppUpdate()).status).toBe('current');
    window.OpenOriginAndroid.getAppUpdateState = () => JSON.stringify({ currentVersion: 'unknown' });
    fetchMock.mockResolvedValueOnce(json(release())); expect((await checkForAppUpdate()).status).toBe('update');
    window.OpenOriginAndroid.getAppUpdateState = () => { throw new Error('bridge unavailable'); };
    fetchMock.mockResolvedValueOnce(json(release())); expect((await checkForAppUpdate()).status).toBe('update');
  });
  it('接受稳定构建元数据和规范URL编码', async () => {
    const built = 'v99.0.0+build.8';
    fetchMock.mockResolvedValueOnce(json(release({ tag_name: built, html_url: `https://github.com/${repo}/releases/tag/${encodeURIComponent(built)}`, assets: [asset(filename, { browser_download_url: download(filename, built) })] })));
    expect(await checkForAppUpdate()).toMatchObject({ status: 'update', release: { version: '99.0.0+build.8' } });
  });
});

describe('APK选择与精确下载边界', () => {
  it('APK大小与安卓原生256MiB上限一致，允许边界并拒绝大于上限的包', async () => {
    const limit = 256 * 1024 * 1024;
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { size: limit })] })));
    expect((await checkForAppUpdate()).release?.asset.size).toBe(limit);
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { size: limit + 1 })] })));
    await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'no_apk', message: expect.stringContaining('256 MiB') });
  });
  it('优先包超出原生限制时仍能选择另一份合法通用APK', async () => {
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset('openorigin-universal-release.apk', { size: 256 * 1024 * 1024 + 1 }), asset('openorigin-release.apk', { size: 123456 })] })));
    expect((await checkForAppUpdate()).release?.asset.name).toBe('openorigin-release.apk');
  });
  it('优先universal/release，不凭空选择专用ABI安装包', async () => {
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset('app-release.apk'), asset('openorigin-arm64-v8a-release.apk'), asset('openorigin-universal.apk'), asset()] })));
    expect((await checkForAppUpdate()).release?.asset.name).toBe(filename);
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset('app-arm64-v8a-release.apk'), asset('app-armeabi-v7a-release.apk'), asset('app-x86_64-release.apk')] })));
    await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'no_apk' });
  });
  it('没有APK、空包或仍在上传的包明确报错，不能当成current', async () => {
    for (const assets of [[], [asset('app-release.aab')], [asset(filename, { size: 0 })], [asset(filename, { size: -1 })], [asset(filename, { state: 'open' })]]) {
      fetchMock.mockResolvedValueOnce(json(release({ assets }))); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'no_apk' });
    }
  });
  it('拒绝站外、其他仓库/标签、凭据、非默认端口、片段、查询及路径混淆', async () => {
    const base = download();
    const invalid = [
      base.replace('https:', 'http:'), base.replace('github.com', 'github.com.example.test'), base.replace('github.com', 'api.github.com'),
      base.replace('github.com', 'user:password@github.com'), base.replace('github.com', 'github.com:444'), base + '?download=1', base + '#fragment',
      base.replace(repo, 'other-owner/other-repo'), base.replace('/v99.0.0/', '/v98.0.0/'),
      base.replace('/v99.0.0/', '/v99.0.0/../v99.0.0/'), base.replace('/v99.0.0/', '/v99.0.0/%2e%2e/v99.0.0/'),
      base.replace(filename, '%6f' + filename.slice(1)), base.replace(filename, filename.replace('.apk', '%2eapk')),
      base.replace(filename, 'folder%2F' + filename), base.replace(filename, 'folder%252f' + filename), base.replace('/releases/', '\\releases/'),
      base + ' ', 'https://github.com/' + 'x'.repeat(4097) + '.apk',
    ];
    for (const browser_download_url of invalid) {
      fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { browser_download_url })] })));
      await expect(checkForAppUpdate(), browser_download_url).rejects.toMatchObject({ code: 'no_apk' });
    }
  });
  it('默认443可规范化，非默认或错误仓库的Release页面仍被拒绝', async () => {
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { browser_download_url: download().replace('github.com/', 'github.com:443/') })] })));
    expect((await checkForAppUpdate()).release?.asset.url).toBe(download());
    for (const html_url of [`https://github.com/other/repository/releases/tag/${tag}`, `https://user@github.com/${repo}/releases/tag/${tag}`, `https://github.com/${repo}/releases/tag/${tag}?x=1`]) {
      fetchMock.mockResolvedValueOnce(json(release({ html_url }))); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'invalid_release' });
    }
  });
  it('可选SHA256摘要严格为64位hex；不下载文件也不声称算出了文件哈希', async () => {
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { digest: 'sha256:' + 'A1'.repeat(32) })] })));
    expect((await checkForAppUpdate()).release?.asset.sha256).toBe('a1'.repeat(32));
    fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { digest: null })] })));
    expect((await checkForAppUpdate()).release?.asset.sha256).toBeUndefined();
    for (const digest of ['sha256:abc', 'sha256:' + 'z'.repeat(64), 'sha512:' + 'a'.repeat(128), '', 123]) {
      fetchMock.mockResolvedValueOnce(json(release({ assets: [asset(filename, { digest })] }))); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'invalid_release' });
    }
  });
});

describe('GitHub API失败与资源边界', () => {
  it('429及限额403保留可重试信息，5xx与其他失败不会返回current', async () => {
    for (const [status, headers, code] of [[429, { 'Retry-After': '30' }, 'rate_limited'], [403, { 'X-RateLimit-Remaining': '0', 'Retry-After': '12' }, 'rate_limited'], [503, {}, 'server'], [403, {}, 'network']] as const) {
      fetchMock.mockResolvedValueOnce(json({ message: 'test response' }, status, headers)); await expect(checkForAppUpdate()).rejects.toMatchObject({ code });
    }
  });
  it('非JSON、坏JSON、非对象、不完整发布状态都明确失败', async () => {
    const responses = [new Response('<html>blocked</html>', { headers: { 'Content-Type': 'text/html' } }), new Response('{bad', { headers: { 'Content-Type': 'application/json' } }), json([]), json({ tag_name: tag }), json(release({ assets: null })), json(release({ body: 12 }))];
    for (const response of responses) { fetchMock.mockResolvedValueOnce(response); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'invalid_release' }); }
  });
  it('限制声明长度、实际流式字节数与发布说明长度', async () => {
    fetchMock.mockResolvedValueOnce(json(release(), 200, { 'Content-Length': '1048577' })); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'invalid_release' });
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(1_048_577)); controller.close(); } });
    fetchMock.mockResolvedValueOnce(new Response(stream, { headers: { 'Content-Type': 'application/json' } })); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'invalid_release' });
    fetchMock.mockResolvedValueOnce(json(release({ body: 'n'.repeat(200001) }))); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'invalid_release' });
  });
  it('网络异常不会被当成暂无Release或最新版', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network failed')); await expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'network' });
  });
  it('请求超时即中止，即使mock不监听signal也会结束', async () => {
    vi.useFakeTimers(); fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}));
    const assertion = expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(15000); await assertion;
    expect((fetchMock.mock.calls[0][1]!.signal as AbortSignal).aborted).toBe(true); expect(vi.getTimerCount()).toBe(0);
  });
  it('响应体停顿同样超时并取消读取', async () => {
    vi.useFakeTimers(); const cancel = vi.fn();
    fetchMock.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel }), { headers: { 'Content-Type': 'application/json' } }));
    const assertion = expect(checkForAppUpdate()).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(15000); await assertion; expect(cancel).toHaveBeenCalledOnce();
  });
  it('调用方取消中止请求，已取消时不发任何GET', async () => {
    const before = new AbortController(); before.abort(); await expect(checkForAppUpdate(before.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {})); const after = new AbortController();
    const assertion = expect(checkForAppUpdate(after.signal)).rejects.toMatchObject({ name: 'AbortError' }); after.abort(); await assertion;
    expect((fetchMock.mock.calls[0][1]!.signal as AbortSignal).aborted).toBe(true);
  });
});
