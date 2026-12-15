import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUpdateAlerts } from './update-alerts';

let root: Root;
let state: ReturnType<typeof useUpdateAlerts>;
function Probe() { state = useUpdateAlerts(); return null; }
const render = () => act(async () => root.render(createElement(Probe)));
const result = (detail: string) => act(async () => { window.dispatchEvent(new CustomEvent('openorigin:update-alerts', { detail })); });

function native() {
  const bridge = {
    getUpdateAlerts: vi.fn(() => 'off'),
    setUpdateAlerts: vi.fn(),
    openUpdateAlertSettings: vi.fn(),
    openPage: vi.fn(), share: vi.fn(), setTheme: vi.fn(), beginGithub: vi.fn(),
  };
  window.OpenOriginAndroid = bridge;
  return bridge;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  delete window.OpenOriginAndroid;
  vi.useRealTimers(); vi.unstubAllGlobals();
});

it('无原生通知能力时不展示，不调用其他更新功能', async () => {
  await render(); expect(state.status).toBe('unsupported');
  await act(async () => state.toggle()); expect(state.busy).toBe(false);
});
it('默认不请求权限，重复点击只调用一次，拒绝后允许转到系统设置', async () => {
  const bridge = native();
  await render();
  expect(bridge.setUpdateAlerts).not.toHaveBeenCalled();
  await act(async () => { state.toggle(); state.toggle(); });
  expect(bridge.setUpdateAlerts.mock.calls).toEqual([[true]]);
  expect(state.busy).toBe(true);
  await result('unknown'); expect(state.busy).toBe(true);
  await result('blocked'); expect(state.status).toBe('blocked');
  state.openSettings(); expect(bridge.openUpdateAlertSettings).toHaveBeenCalledOnce();
  bridge.getUpdateAlerts.mockReturnValue('on');
  await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
  expect(state.status).toBe('on');
  await act(async () => state.toggle()); expect(bridge.setUpdateAlerts).toHaveBeenLastCalledWith(false);
  await result('off'); expect(state.busy).toBe(false); expect(state.status).toBe('off');
});
it('权限被系统拦截时仍能关闭，错误状态不误报成功', async () => {
  const bridge = native();
  bridge.getUpdateAlerts.mockReturnValue('blocked');
  await render();
  await act(async () => state.toggle());
  expect(bridge.setUpdateAlerts).toHaveBeenCalledWith(false);
  await result('failed'); expect(state.status).toBe('failed');
  bridge.setUpdateAlerts.mockImplementation(() => { throw Error('bridge'); });
  await act(async () => state.toggle());
  expect(state.status).toBe('failed'); expect(state.busy).toBe(false);
});
it('回调丢失时只回读，不再次请求系统授权', async () => {
  vi.useFakeTimers();
  const bridge = native();
  await render(); await act(async () => state.toggle());
  bridge.getUpdateAlerts.mockReturnValue('on');
  await act(async () => vi.advanceTimersByTimeAsync(30001));
  expect(state.status).toBe('on');
  expect(bridge.setUpdateAlerts).toHaveBeenCalledOnce();
});
