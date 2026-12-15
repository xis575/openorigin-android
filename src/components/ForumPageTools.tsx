import { SheetHeader } from './SheetHeader';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpToLine, Bell, Copy, Ellipsis, Share2, ShieldCheck, SquarePen, X } from 'lucide-react';
import { copyText, forumUrl, notify, shareForumPage } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import { dismissSurface } from './dismissSurface';
import './ForumPageTools.css';

interface Props { path: string; title: string; onTop: () => void; active: boolean; disabled?: boolean }

const tools = {
  copy: { title: '复制页面链接', icon: Copy },
  share: { title: '系统分享', icon: Share2 },
  top: { title: '回到顶部', icon: ArrowUpToLine },
  profile: { title: '个人资料', icon: SquarePen, target: '.oo-forum-form.is-profile-edit' },
  security: { title: '账号与安全', icon: ShieldCheck, target: '.oo-security-row, .oo-security-static' },
  preferences: { title: '通知偏好', icon: Bell, target: '.oo-pref-switch' },
} as const;
type Tool = keyof typeof tools;
const sections = ['profile', 'security', 'preferences'] as const;

function pageActions(page: HTMLElement | null): Tool[] {
  const scroll = page?.querySelector('.oo-forum-scroll');
  const actions: Tool[] = page?.hasAttribute('data-settings')
    ? sections.filter(key => scroll?.querySelector(tools[key].target))
    : ['copy', 'share'];
  if (!scroll || scroll.scrollTop > 40 || !actions.length) actions.push('top');
  return actions;
}

export default function ForumPageTools({ path, title, onTop, active, disabled = false }: Props) {
  const { t } = useUiText();
  const [actions, setActions] = useState<Tool[] | null>(null);
  const open = actions !== null;
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const actionTaken = useRef(false);
  const destination = useRef<HTMLElement | null>(null);
  const page = trigger.current?.closest<HTMLElement>('.oo-forum-page') ?? null;
  const usable = () => active && !disabled && !document.hidden && (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive !== false && !(page ?? trigger.current)?.closest('[inert],[aria-hidden="true"],[hidden]');
  function finish() { setActions(null); }
  function close() {
    actionTaken.current = true;
    dismissSurface(shade, finish);
  }
  useLayoutEffect(() => { setActions(null); actionTaken.current = false; }, [path, active, disabled]);
  // The page owns the sheet, not the toolbar's stacking context. Keep form
  // controls out of keyboard navigation and touch handling until exit finishes.
  useLayoutEffect(() => {
    if (!open) return;
    const opener = trigger.current;
    const background = Array.from(page?.querySelectorAll<HTMLElement>(
      ':scope > .oo-forum-toolbar:not([inert]), :scope > .oo-forum-scroll:not([inert])',
    ) ?? []);
    panel.current?.querySelector<HTMLButtonElement>('[data-page-tool]')?.focus({ preventScroll: true });
    background.forEach(node => node.setAttribute('inert', ''));
    return () => {
      background.forEach(node => node.removeAttribute('inert'));
      const target = destination.current;
      destination.current = null;
      const focus = target?.isConnected ? target : opener;
      if (focus?.isConnected && !focus.closest('[inert],[hidden],[aria-hidden="true"]')) focus.focus({ preventScroll: true });
    };
  }, [open, page]);
  useEffect(() => {
    if (!open) return;
    const back = (event: Event) => {
      if (!usable()) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation(); close();
    };
    window.addEventListener('openorigin:back', back, true);
    return () => window.removeEventListener('openorigin:back', back, true);
  }, [open, active, disabled]);
  function action(kind: Tool) {
    if (!usable() || actionTaken.current) return;
    actionTaken.current = true; finish();
    try {
      if (kind === 'top') onTop();
      else if (kind === 'copy') void copyText(forumUrl(path));
      else if (kind === 'share') shareForumPage(title || 'openorigin 社区', path);
      else {
        const target = page?.querySelector<HTMLElement>(tools[kind].target);
        if (!target) return;
        const section = kind === 'profile' ? target : target.closest<HTMLElement>('.oo-forum-group') ?? target;
        destination.current = target.querySelector<HTMLElement>('input[name=nickname]:enabled, summary') ?? (target.matches('button') ? target : null);
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        section.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
        // Small forms can be entirely in view. Still show where the jump landed.
        if (!reduced) section.animate?.([
          { backgroundColor: getComputedStyle(section).getPropertyValue('--oo-primary-soft') },
          { backgroundColor: getComputedStyle(section).backgroundColor },
        ], { duration: 650, easing: 'ease-out' });
      }
    } catch { notify('操作暂未完成，请稍后重试。'); }
  }
  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key !== 'Tab') return;
    const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  const sheet = actions && <div ref={shade} className="oo-forum-tools-shade">
    <button type="button" className="oo-forum-tools-dismiss" aria-label={t('关闭页面操作')} tabIndex={-1} onClick={close} />
    <section ref={panel} className="oo-forum-tools-panel" role="dialog" aria-modal="true" aria-label={t('页面操作')} onKeyDown={keyboard}>
      <SheetHeader onDismiss={close}><h2>{t(page?.hasAttribute('data-settings') ? '个人设置' : '页面操作')}</h2>
        <button type="button" aria-label={t('关闭')} onClick={close}><X size={21} /></button>
      </SheetHeader>
      <div className="oo-forum-tools-actions">
        {actions.map(key => {
          const { title: label, icon: Icon } = tools[key];
          return <button type="button" key={key} data-page-tool={key} onClick={() => action(key)}>
            <span aria-hidden="true"><Icon size={23} /></span>{t(label)}
          </button>;
        })}
      </div>
    </section>
  </div>;
  return <>
    <button ref={trigger} type="button" className="oo-forum-tools-trigger" aria-label={t('页面操作')} aria-haspopup="dialog"
      aria-expanded={open} disabled={disabled || !active} onClick={() => {
        if (open || !usable()) return;
        actionTaken.current = false;
        setActions(pageActions(trigger.current?.closest('.oo-forum-page') ?? null));
      }}><Ellipsis size={23} /></button>
    {sheet && (page ? createPortal(sheet, page) : sheet)}
  </>;
}
