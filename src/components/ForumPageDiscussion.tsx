import { useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, LoaderCircle, MessageCircle, RefreshCw, Reply, Send, X } from 'lucide-react';
import type { AppPageDiscussion, AppPageForm, AppPageNode, AppPageValues } from '../lib/app-page';
import { useUiText } from '../lib/ui-language';

interface Props {
  label: string;
  state?: { loading?: boolean; data?: AppPageDiscussion; error?: string };
  composer?: AppPageForm;
  values?: AppPageValues;
  disabled: boolean;
  needsReload: boolean;
  render: (nodes: AppPageNode[]) => ReactNode;
  change: (name: string, value: string) => void;
  submit: (button: string, values: AppPageValues) => void;
  load: () => void;
}

// Discussion data and drafts belong to ForumPage. Folding a thread must not
// remove its target or cause another network read when the reader returns.
export default function ForumPageDiscussion({ label, state, composer, values, disabled, needsReload, render, change, submit, load }: Props) {
  const { t } = useUiText();
  const [folded, setFolded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const region = useId();
  const data = state?.data;
  const open = !!data && !folded;
  const locked = disabled || !!state?.loading;
  const content = String(values?.content || '');
  const selected = String(values?.reply_to_id || '');
  const field = composer?.fields.find(f => f.name === 'content');
  const options = composer?.fields.find(f => f.name === 'reply_to_id')?.options;
  const allowed = new Map(options?.filter(o => !o.disabled).map(o => [o.value, o.label]));
  const option = allowed.get(selected);
  const send = composer?.buttons[0];
  const ready = !locked && !needsReload && !!option && !!field && !field.disabled && !field.readOnly && !!send && !send.disabled && !send.confirmation && !!content.trim();
  function target(id: string) {
    if (!composer || locked) return;
    change('reply_to_id', id);
    input.current?.focus({ preventScroll: true });
    input.current?.form?.scrollIntoView?.({ block: 'nearest' });
  }
  return <section className="oo-forum-remote oo-box-discussion">
    <button type="button" disabled={locked} aria-expanded={open} aria-controls={region}
      onClick={() => data ? setFolded(!folded) : load()}>
      {state?.loading && !data ? <LoaderCircle size={17} className="oo-spin" /> : <MessageCircle size={17} />}
      {open ? t('收起讨论') : label}<ChevronDown size={16} />
    </button>
    {open && <button type="button" disabled={locked} aria-label={t('刷新讨论')} onClick={load}>
      <RefreshCw size={16} className={state?.loading ? 'oo-spin' : undefined} /></button>}
    {folded && content && <span className="oo-box-draft">{t('草稿')}</span>}
    {state?.error && <p role="alert">{state.error}</p>}
    <div id={region} hidden={!open} aria-busy={state?.loading}>
      {open && data.nodes.map(node => {
        if (node.kind === 'form' && node.formKey === composer?.key && field && send) {
          return <form key={node.key} className="oo-box-compose" aria-label={t('参与讨论')} onSubmit={e => {
            e.preventDefault();
            if (ready) submit(send.key, { content, reply_to_id: selected });
          }}>
            {selected && <div className="oo-box-target"><Reply size={16} />
              <span role="status">{option || t('回复对象已不可用，请取消或重新选择')}</span>
              <button type="button" disabled={locked} aria-label={t('取消回复对象')} onClick={() => target('')}><X size={18} /></button>
            </div>}
            <textarea ref={input} name="content" value={content} aria-label={t(field.label)} required={field.required}
              placeholder={t(selected ? '写下你的回复…' : '参与讨论…')} rows={2} maxLength={field.maxLength}
              disabled={locked || field.disabled} readOnly={field.readOnly} onChange={e => change('content', e.currentTarget.value)}
              onKeyDown={e => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  if (ready) e.currentTarget.form?.requestSubmit?.();
                }
              }} />
            <div className="oo-box-send"><span>{content.length} / {field.maxLength}</span>
              <button type="submit" disabled={!ready}><Send size={16} />{t(send.label)}</button>
            </div>
          </form>;
        }
        if (node.kind !== 'group' || !node.feedbackReply) return render([node]);
        const reply = node.feedbackReply;
        const allow = allowed.has(reply.id);
        return <article key={node.key} className="oo-box-reply">
          <div>{render(node.children.filter(child => child.kind !== 'form'))}</div>
          <div className="oo-box-actions">
            {reply.role && <span>{reply.role}</span>}{reply.op && <span>{t('提出者')}</span>}
            {render(node.children.filter(child => child.kind === 'form'))}
            {allow && <button type="button" disabled={locked} aria-label={t('回复') + ' ' + reply.author}
              onClick={() => target(reply.id)}><Reply size={16} />{t('回复')}</button>}
          </div>
        </article>;
      })}
    </div>
  </section>;
}
