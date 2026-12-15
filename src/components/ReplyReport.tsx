import { SheetHeader } from './SheetHeader';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Flag, LoaderCircle, X } from 'lucide-react';
import { AppPageError, submitAppPageForm, type AppPageData } from '../lib/app-page';
import type { ReaderReply } from '../lib/post';
import { useUiText } from '../lib/ui-language';
import './ReplyReport.css';

interface Props {
  reply: ReaderReply;
  page: AppPageData;
  onDismiss: () => void;
  onSent: () => void;
}

export default function ReplyReport({ reply, page, onDismiss, onSent }: Props) {
  const { t } = useUiText();
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [discard, setDiscard] = useState(false);
  const form = page.forms[0], field = form.fields[0], button = form.buttons[0];
  const close = () => {
    if (request.current) return;
    if (discard) setDiscard(false);
    else if (confirm) setConfirm(false);
    else if (reason.trim()) setDiscard(true);
    else onDismiss();
  };
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    return () => { request.current?.abort(); el.close?.(); };
  }, []);
  useEffect(() => {
    const back = (event: Event) => {
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation(); close();
    };
    window.addEventListener('openorigin:back', back, true);
    return () => window.removeEventListener('openorigin:back', back, true);
  });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (request.current || discard || stale || !reason.trim() || button.disabled) return;
    if (button.confirmation && !confirm) { setConfirm(true); return; }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      const result = await submitAppPageForm(page, form.key, { [field.name]: reason.trim() }, button.key,
        { signal: controller.signal, confirmed: confirm });
      if (controller.signal.aborted) return;
      if (result.kind !== 'confirmed') throw new AppPageError('举报结果尚未确认，请勿重复提交。', 'uncertain', true);
      onSent();
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure instanceof Error ? failure.message : '举报结果尚未确认，请勿重复提交。');
      setStale(!(failure instanceof AppPageError) || failure.requiresReload);
      setConfirm(false);
    } finally {
      if (!controller.signal.aborted) { setBusy(false); request.current = null; }
    }
  };
  return createPortal(<dialog ref={dialog} aria-modal="true" aria-labelledby={title} className="oo-reply-report-sheet"
    onCancel={event => { event.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <form onSubmit={submit}>
      <SheetHeader onDismiss={close} disabled={busy}><span><Flag size={19} /></span><h2 id={title}>{t('举报评论')}</h2>
        <button type="button" disabled={busy} aria-label={t('关闭')} onClick={close}><X size={21}/></button></SheetHeader>
      <blockquote><strong>{reply.author}</strong>{reply.floor && <bdi>{reply.floor}</bdi>}
        {reply.excerpt && <p>{reply.excerpt}</p>}</blockquote>
      <label><span>{t('举报说明')}{field.maxLength && <small>{reason.length} / {field.maxLength}</small>}</span>
        <textarea rows={4} name={field.name} placeholder={field.placeholder || t('请说明这条评论的问题')}
          required aria-label={t('举报说明')} value={reason} disabled={busy || discard || confirm}
          minLength={field.minLength} maxLength={field.maxLength} onChange={event => setReason(event.currentTarget.value)} /></label>
      {error && <p role="alert">{error}</p>}
      {confirm && <p>{button.confirmation}</p>}
      {discard ? <><p>{t('放弃已填写的举报说明？')}</p><footer>
        <button type="button" onClick={() => setDiscard(false)}>{t('继续填写')}</button>
        <button type="button" className="is-discard" onClick={onDismiss}>{t('放弃')}</button></footer></> :
        <footer><button type="button" onClick={close} disabled={busy}>{t('取消')}</button>
          <button type="submit" disabled={busy || stale || !reason.trim() || reason.trim().length < (field.minLength || 1)}>
            {busy ? <LoaderCircle className="oo-spin" size={18} /> : <Flag size={16} />}{t(confirm ? '确认举报' : '提交举报')}</button></footer>}
    </form>
  </dialog>, document.body);
}
