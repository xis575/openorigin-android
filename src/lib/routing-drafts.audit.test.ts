import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { loadHome, loadPosts } from './forum';
import { loadPost } from './post';

// Navigation is tested against App itself; editor/auth mocks expose only their lifecycle.
vi.mock('konsta/react', () => {
  const Box = ({ children, className }: { children?: React.ReactNode; className?: string }) => React.createElement('div', { className }, children);
  const Button = ({ children, onClick, disabled, type, className }: { children?: React.ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit'; className?: string }) => React.createElement('button', { type: type || 'button', onClick, disabled, className }, children);
  return { App: Box, Page: Box, Navbar: Box, Searchbar: Box, Button };
});
vi.mock('./forum', async original => ({ ...await original<typeof import('./forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('./post', async original => ({ ...await original<typeof import('./post')>(), loadPost: vi.fn() }));
vi.mock('../components/PostEditor', () => ({ default: ({ onLogin, onBack }: { onLogin: () => void; onBack: () => void }) => {
  const [text, setText] = useState('');
  return React.createElement('section', { 'data-testid': 'audit-editor' }, React.createElement('textarea', { 'aria-label': 'audit-draft', value: text, onInput: (event: React.FormEvent<HTMLTextAreaElement>) => setText(event.currentTarget.value) }), React.createElement('button', { type: 'button', onClick: onLogin }, 'audit-login'), React.createElement('button', { type: 'button', onClick: onBack }, 'audit-back'));
} }));
vi.mock('../components/AuthPanel', () => ({ default: ({ onSuccess }: { onSuccess: () => void }) => React.createElement('section', { 'data-testid': 'audit-auth' }, React.createElement('button', { type: 'button', onClick: onSuccess }, 'audit-auth-success'), React.createElement('button', { type: 'button', onClick: () => window.dispatchEvent(new CustomEvent('openorigin:navigate', { cancelable: true, detail: { path: '/register' } })) }, 'audit-register')) }));
vi.mock('../components/RegistrationPanel', () => ({ default: ({ onBack }: { onBack: () => void }) => React.createElement('section', { 'data-testid': 'audit-register' }, React.createElement('button', { type: 'button', onClick: onBack }, 'audit-register-back')) }));
vi.mock('../components/PostReader', () => ({ default: () => null }));
vi.mock('../components/MessageCenter', () => ({ default: () => null }));
vi.mock('../components/CommunityHeader', () => ({ default: () => null }));
vi.mock('../components/CommunityHighlights', () => ({ default: () => null }));
vi.mock('../components/ForumNavigation', () => ({ default: () => null }));
vi.mock('../components/FeedPostCard', () => ({ default: () => null }));
vi.mock('../components/ProfileCenter', () => ({ default: () => null }));
vi.mock('../components/SearchFilters', () => ({ default: () => null }));
vi.mock('../components/MessageThread', () => ({ default: () => null }));
vi.mock('../components/ForumPage', () => ({ default: () => null }));
vi.mock('../components/AppPanels', () => ({ default: () => null, ContentLinkSheet: () => null }));

const { default: ActualPostReader } = await vi.importActual<typeof import('../components/PostReader')>('../components/PostReader');
let root: Root | null = null, host: HTMLDivElement | null = null;
const home = { sections: [], latest: [], announcements: [], events: [], user: { name: '成员', profileUrl: '/user?id=1' } };
async function settle() { await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 35)); }); }
async function mount(element: React.ReactNode) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => root!.render(element)); await settle(); }
async function click(text: string) { const button = Array.from(host!.querySelectorAll('button')).find(node => node.textContent === text); expect(button).toBeDefined(); await act(async () => button!.click()); await settle(); }
async function route(path: string) { await act(async () => { window.dispatchEvent(new CustomEvent('openorigin:navigate', { cancelable: true, detail: { path } })); }); await settle(); }
async function type(area: HTMLTextAreaElement, text: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text); area.dispatchEvent(new Event('input', { bubbles: true })); }); }
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0)); vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:mock-image'); static revokeObjectURL = vi.fn(); });
  Element.prototype.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn();
  history.replaceState({ ooTab: 'home' }, '', '#home');
  vi.mocked(loadHome).mockReset().mockResolvedValue(home); vi.mocked(loadPosts).mockReset().mockResolvedValue({ posts: [], hasNext: false });
});
afterEach(async () => { if (root) await act(async () => root?.unmount()); root = null; host?.remove(); host = null; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('独立路由与草稿复核', () => {
  it('登录成功消费 auth 历史项，返回编辑器后再返回直接离开而不重开空编辑器', async () => {
    await mount(React.createElement(App)); await route('/add'); const area = host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')!; await type(area, '未保存的帖子');
    await click('audit-login'); expect(host!.querySelector('[data-testid="audit-auth"]')).not.toBeNull();
    await click('audit-auth-success'); await settle(); expect(host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')?.value).toBe('未保存的帖子');
    await click('audit-back'); await settle(); expect(host!.querySelector('[data-testid="audit-editor"]')).toBeNull(); expect(history.state?.ooEditor).toBeFalsy();
  });
  it('从登录转注册并返回保留底层编辑器实例与尚未保存的输入', async () => {
    await mount(React.createElement(App)); await route('/add'); await type(host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')!, '注册流程之前的草稿'); await click('audit-login'); await click('audit-register');
    expect(host!.querySelector('[data-testid="audit-register"]')).not.toBeNull(); expect(host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')?.value).toBe('注册流程之前的草稿');
    await click('audit-register-back'); await settle(); expect(host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')?.value).toBe('注册流程之前的草稿');
  });
  it('注册返回登录后再成功仍消费auth历史项，不重开底层空编辑器', async () => {
    await mount(React.createElement(App)); await route('/add'); await type(host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')!, '往返注册后保留草稿');
    await click('audit-login'); await click('audit-register'); await click('audit-register-back'); await settle(); await click('audit-auth-success'); await settle();
    expect(host!.querySelector<HTMLTextAreaElement>('[aria-label="audit-draft"]')?.value).toBe('往返注册后保留草稿');
    await click('audit-back'); await settle(); expect(host!.querySelector('[data-testid="audit-editor"]')).toBeNull();
  });
  it('图片回复结果不明时仍允许只读 GET 核对，保留回复文字', async () => {
    const html = '<meta name="csrf-token" content="audit-only-csrf-12345"><details class="o-account"></details><article class="o-op-card"></article><form data-reply-compose data-v2-form action="/actions/community"><input type="hidden" name="action" value="reply"><input type="hidden" name="id" value="42"><input type="hidden" name="expected_visibility_version" value="9"><input type="hidden" name="image_draft" value="audit-only-draft"><input type="hidden" name="operation_id" value="audit-only-reply-op"><textarea name="reply"></textarea><input type="file" data-reply-image-input><button type="submit">发表</button></form>';
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => { if (init?.method === 'POST') { if ((init.body as FormData).get('action') === 'reply_image_upload') return new Response(JSON.stringify({ id: 17 }), { headers: { 'content-type': 'application/json' } }); throw new TypeError('acknowledgement lost'); } return new Response(html, { headers: { 'content-type': 'text/html' } }); }); vi.stubGlobal('fetch', fetchMock);
    vi.mocked(loadPost).mockReset().mockResolvedValue({ status: 'ready', sourcePath: '/msg?id=42', id: '42', title: '测试帖子', html: '', tags: [], attachments: [], replies: [], repliesKnown: true, commentsNeedLogin: false } as Awaited<ReturnType<typeof loadPost>>);
    await mount(React.createElement(ActualPostReader, { path: '/msg?id=42', user: home.user, onBack: vi.fn(), onLogin: vi.fn() }));
    const reply = host!.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!; await act(async () => reply.click());
    const area = host!.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!; await type(area, '图片提交结果待核对时保留文字');
    const picker = host!.querySelector<HTMLInputElement>('input[type="file"]')!; Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['mock-image'], 'test.png', { type: 'image/png' })] }); await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true }))); await settle();
    expect(host!.querySelector('.oo-reader-reply-images')?.textContent).toContain('已上传');
    await act(async () => host!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await settle();
    const before = fetchMock.mock.calls.filter(call => call[1]?.method !== 'POST').length;
    await act(async () => host!.querySelector<HTMLButtonElement>('.oo-reader-action-error footer button')!.click()); await settle();
    expect(fetchMock.mock.calls.filter(call => call[1]?.method !== 'POST').length).toBeGreaterThan(before); expect(host!.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')?.value).toBe('图片提交结果待核对时保留文字');
  });
});
