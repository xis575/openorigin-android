import { SheetHeader } from './SheetHeader';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Link2, List, Share2, X } from 'lucide-react';
import { copyText, forumUrl, shareForumPage } from '../lib/native';
import type { ReaderReply } from '../lib/post';
import { useUiText } from '../lib/ui-language';
import { useImageZoom } from './useImageZoom';
import './ReaderTools.css';

function headings(body: HTMLElement) {
  return Array.from(body.querySelectorAll('h2, h3, h4'))
    .filter(item => item.textContent.trim()).slice(0, 24);
}

export function ReadingTools({ bodyRef, html, collapsed, onCollapse, onDiscuss }: {
  bodyRef: RefObject<HTMLElement | null>; html: string; collapsed: boolean;
  onCollapse: (value: boolean) => void; onDiscuss: () => void;
}) {
  const { t } = useUiText();
  const [sections, setSections] = useState<string[]>([]);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    setSections(headings(body).map(item => item.textContent.trim()));
    setOpen(false);
    const measure = () => { if (!body.hidden) setLong(body.scrollHeight > 680); };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(body);
    body.addEventListener('load', measure, true);
    return () => { observer?.disconnect(); body.removeEventListener('load', measure, true); };
  }, [html, bodyRef]);
  if (!long && !collapsed && sections.length < 2) return null;
  function jump(index: number) {
    setOpen(false);
    onCollapse(false);
    requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (!body) return;
      const target = headings(body)[index];
      if (!target) return;
      for (let parent = target.parentElement; parent && parent !== body; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      target.scrollIntoView({ block: 'start' });
    });
  }
  return <div className="oo-reading-tools">
    {sections.length >= 2 && <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <List size={16}/>{t('正文目录')} <span>{sections.length}</span>
    </button>}
    {(long || collapsed) && <button type="button" aria-expanded={!collapsed} onClick={() => { setOpen(false); onCollapse(!collapsed); }}>
      {collapsed ? <ChevronDown size={16}/> : <ChevronUp size={16}/>}{t(collapsed ? '展开正文' : '收起正文')}
    </button>}
    <button type="button" onClick={() => { setOpen(false); requestAnimationFrame(onDiscuss); }}>
      <ArrowDown size={16}/>{t('查看讨论')}
    </button>
    {open && <nav aria-label={t('正文目录')}>{sections.map((label, index) =>
      <button type="button" key={index} onClick={() => jump(index)}><span>{index + 1}</span>{label}</button>)}</nav>}
  </div>;
}

function useReaderDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  // Open before the gallery reports its initial bounds to Android on the first frame.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (typeof el.showModal === 'function') el.showModal();
    else el.open = true;
    return () => { if (el.open) el.close?.(); };
  }, []);
  return dialog;
}

export interface ReaderGallery { images: string[]; initial: number }

export function readerGallery(root: HTMLElement, target: Element): ReaderGallery | undefined {
  const image = target.closest('img');
  if (!image) return;
  const links = Array.from(root.querySelectorAll<HTMLImageElement>('img:not(.o-sticker)')).filter(item => {
    const link = item.closest('a');
    if (!item.src.startsWith('https://')) return false;
    if (!link || item.closest('.o-inline-image')) return true;
    // The sanitizer keeps local links relative but resolves image sources to HTTPS.
    const href = link.getAttribute('href');
    if (!href) return false;
    try { return new URL(href, forumUrl('/')).href === item.src; } catch { return false; }
  });
  if (!links.includes(image)) return;
  const images = [...new Set(links.map(item => item.src))];
  return { images, initial: images.indexOf(image.src) };
}

function GalleryImage({ src, move, onError }: { src: string; move: (step: -1 | 1) => void; onError: () => void }) {
  const { t } = useUiText();
  const { zoomed, transform, bindings } = useImageZoom(move);
  return <button type="button" aria-label={t(zoomed ? '缩小图片' : '放大图片')} className={zoomed ? 'is-zoomed' : ''} {...bindings}>
    <img referrerPolicy="no-referrer" src={src} alt="" draggable={false} style={{ transform }} onError={onError}/>
  </button>;
}

export function ImageViewer({ gallery, close }: { gallery: ReaderGallery; close: () => void }) {
  const { t } = useUiText();
  const dialog = useReaderDialog();
  const [index, setIndex] = useState(gallery.initial);
  const [failed, setFailed] = useState(false);
  function move(shift: number) {
    if (index + shift < 0 || index + shift >= gallery.images.length) return;
    setFailed(false); setIndex(index + shift);
  }
  return <dialog ref={dialog} className="oo-post-gallery" aria-label={t('查看大图')}
    onKeyDown={event => { if (event.key === 'ArrowLeft') move(-1); if (event.key === 'ArrowRight') move(1); }}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><span aria-live="polite">{index + 1} / {gallery.images.length}</span>
      <button type="button" aria-label={t('关闭图片')} onClick={close}><X/></button></header>
    <div className="oo-gallery-view" key={index}>
      {failed ? <button type="button" onClick={() => setFailed(false)}>{t('图片加载失败')} · {t('重试')}</button>
        : <GalleryImage src={gallery.images[index]} move={move} onError={() => setFailed(true)}/>}
    </div>
    {gallery.images.length > 1 && <footer>
      <button type="button" aria-label={t('上一张')} disabled={!index} onClick={() => move(-1)}><ChevronLeft/></button>
      <button type="button" aria-label={t('下一张')} disabled={index + 1 === gallery.images.length} onClick={() => move(1)}><ChevronRight/></button>
    </footer>}
  </dialog>;
}

export function ReplyShareSheet({ reply, title, close }: { reply: ReaderReply; title: string; close: () => void }) {
  const { t } = useUiText();
  const dialog = useReaderDialog();
  if (!reply.share) return null;
  const { path, excerpt, level } = reply.share;
  const url = forumUrl(path);
  const label = [reply.author, reply.floor].filter(Boolean).join(' · ');
  return <dialog ref={dialog} aria-label={t('分享评论')} className="oo-reader-share-sheet"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <section>
      <SheetHeader onDismiss={close}><strong>{t('分享评论')}</strong><button type="button" aria-label={t('关闭分享')} onClick={close}><X size={20}/></button></SheetHeader>
      <p>{label}{level ? ' · Lv' + level + '+' : ''}</p>
      <button type="button" onClick={() => { close(); void copyText(url); }}><Link2 size={19}/>{t('复制评论链接')}</button>
      {excerpt && <button type="button" onClick={() => { close(); void copyText(`${label}《${title}》「${excerpt}」\n${url}`, 'text'); }}><Copy size={19}/>{t('带摘要复制')}</button>}
      <button type="button" onClick={() => { close(); shareForumPage(title + ' · ' + label, path); }}><Share2 size={19}/>{t('系统分享')}</button>
    </section>
  </dialog>;
}
