import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpToLine, Copy, Ellipsis, Share2, X } from 'lucide-react';
import { copyText, forumUrl, notify, shareForumPage } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import { dismissSurface } from './dismissSurface';
import './ForumPageTools.css';

interface Props { path: string; title: string; onTop: () => void; active: boolean; disabled?: boolean }

export default function ForumPageTools({ path, title, onTop, active, disabled = false }: Props) {
  const { t } = useUiText();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const actionTaken = useRef(false);
  const usable = () => active && !disabled && !document.hidden && (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive !== false && !trigger.current?.closest('[inert],[aria-hidden="true"],[hidden]');
  function finish() { setOpen(false); trigger.current?.focus({ preventScroll: true }); }
  function close() {
    actionTaken.current = true;
    dismissSurface(shade, finish);
  }
  useEffect(() => { setOpen(false); actionTaken.current = false; }, [path, active, disabled]);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>('[data-page-tool]')?.focus({ preventScroll: true });
    const back = (event: Event) => {
      if (!usable()) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation(); close();
    };
    window.addEventListener('openorigin:back', back, true);
    return () => window.removeEventListener('openorigin:back', back, true);
  }, [open, active, disabled]);
  function action(kind: 'copy' | 'share' | 'top') {
    if (!usable() || actionTaken.current) return;
    actionTaken.current = true; finish();
    try {
      if (kind === 'top') onTop();
      else if (kind === 'copy') void copyText(forumUrl(path));
      else shareForumPage(title || 'openorigin 社区', path);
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
  return <>
    <button ref={trigger} type="button" className="oo-forum-tools-trigger" aria-label={t("页面操作")} aria-haspopup="dialog" aria-expanded={open} disabled={disabled || !active} onClick={() => { if (usable()) { actionTaken.current = false; setOpen(value => !value); } }}><Ellipsis size={21} /><span>{t("更多")}</span></button>
    {open && <div ref={shade} className="oo-forum-tools-shade"><button type="button" className="oo-forum-tools-dismiss" aria-label={t("关闭页面操作")} tabIndex={-1} onClick={close} /><section ref={panel} className="oo-forum-tools-panel" role="dialog" aria-modal="true" aria-label={t("页面操作")} onKeyDown={keyboard}>
      <header><h2>{t("页面操作")}</h2><button type="button" aria-label={t("关闭")} onClick={close}><X size={22} /></button></header>
      <button type="button" data-page-tool onClick={() => action('copy')}><Copy size={20} /><span>{t("复制页面链接")}</span></button>
      <button type="button" data-page-tool onClick={() => action('share')}><Share2 size={20} /><span>{t("系统分享")}</span></button>
      <button type="button" data-page-tool onClick={() => action('top')}><ArrowUpToLine size={20} /><span>{t("回到顶部")}</span></button>
    </section></div>}
  </>;
}
