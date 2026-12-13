import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveAccountCard } from './native';

const messages: string[] = [];
function listen(event: Event) { messages.push((event as CustomEvent).detail.message); }
const network = vi.fn();
function install() {
  const request = vi.fn<(uid: string, requestId: string) => void>();
  window.OpenOriginAndroid = { openPage() {}, share() {}, setTheme() {}, beginGithub() {}, saveAccountCard: request };
  return request;
}
function receipt(requestId: string, status: string) {
  window.dispatchEvent(new CustomEvent('openorigin:account-card', { detail: { requestId, status } }));
}

beforeEach(() => {
  messages.length = 0;
  vi.stubGlobal('fetch', network);
  window.addEventListener('openorigin:notification', listen);
});
afterEach(async () => {
  window.dispatchEvent(new Event('pagehide'));
  await Promise.resolve();
  window.removeEventListener('openorigin:notification', listen);
  delete window.OpenOriginAndroid;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(network).not.toHaveBeenCalled();
});

describe('保存 UID 账号卡', () => {
  it('只接受原站要求的 6–10 位数字，不接受换行、路径、空白或昵称', async () => {
    const request = install();
    for (const id of ['1', '12345', '12345678901', '１２３４５６', '12/3456', '123456\n', ' 123456', '昵称']) await saveAccountCard(id);
    expect(request).not.toHaveBeenCalled();
    expect(messages.every(msg => msg.includes('UID 格式'))).toBe(true);
  });
  it('等待系统写入回执、忽略错误 ID 和重复回执，打开选择器时不能并发保存', async () => {
    const request = install();
    const first = saveAccountCard('001234');
    const [uid, id] = request.mock.calls[0];
    expect(uid).toBe('001234');
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    receipt('wrong', 'saved');
    expect(messages).toEqual([]);
    await saveAccountCard('654321');
    expect(request).toHaveBeenCalledTimes(1);
    expect(messages).toEqual(['请先完成当前文件操作']);
    receipt(id, 'saved');
    await first;
    receipt(id, 'failed');
    expect(messages).toEqual(['请先完成当前文件操作', '账号卡已保存']);
  });
  it.each([
    ['cancelled', '已取消保存账号卡'],
    ['busy', '请先完成当前文件操作'],
    ['failed', '账号卡保存失败'],
    ['unexpected', '账号卡保存失败'],
  ])('系统返回 %s 时不显示已保存', async (status, message) => {
    const request = install();
    const pending = saveAccountCard('1234567890');
    receipt(request.mock.calls[0][1], status);
    await pending;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(message);
    expect(messages[0]).not.toContain('已保存');
  });
  it('页面更替和回执超时不误报成功，允许重试', async () => {
    vi.useFakeTimers();
    const request = install();
    const first = saveAccountCard('123456');
    window.dispatchEvent(new Event('pagehide'));
    await first;
    const next = saveAccountCard('654321');
    receipt(request.mock.calls[0][1], 'saved');
    expect(messages).toEqual([]);
    await vi.advanceTimersByTimeAsync(300001);
    await next;
    receipt(request.mock.calls[1][1], 'saved');
    expect(messages).toEqual(['账号卡保存结果未确认，请检查所选位置。']);
  });
  it('系统桥抛错或旧客户端缺少接口，不降级为无法核验的附件下载', async () => {
    const request = install();
    request.mockImplementation(() => { throw new Error('native error'); });
    await saveAccountCard('123456');
    delete window.OpenOriginAndroid!.saveAccountCard;
    await saveAccountCard('123456');
    expect(messages[0]).toContain('保存失败');
    expect(messages[1]).toContain('不支持');
  });
  it('浏览器只发起下载，文件仅含原始网站 UID 模板并在下载后释放 URL', async () => {
    vi.useFakeTimers();
    const create = vi.fn((_blob: Blob) => 'blob:fixture');
    const revoke = vi.fn();
    vi.stubGlobal('URL', class extends URL { static createObjectURL = create; static revokeObjectURL = revoke; });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('openorigin-uid-012345.txt');
      expect(this.href).toBe('blob:fixture');
      expect(this.isConnected).toBe(true);
    });
    await saveAccountCard('012345');
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('[download]')).toBeNull();
    const blob = create.mock.calls[0][0];
    expect(blob.type).toBe('text/plain;charset=utf-8');
    const content = await blob.text();
    expect(content).toBe('openorigin / O站\n登录网站：https://openorigin.link/login\n登录 UID：012345\n昵称不用于登录。\n此文件不包含密码，请独立妥善保管密码。\n');
    expect(messages).toEqual(['已发起账号卡下载，请确认文件是否保存。']);
    await vi.advanceTimersByTimeAsync(10000);
    expect(revoke).toHaveBeenCalledWith('blob:fixture');
  });
});
