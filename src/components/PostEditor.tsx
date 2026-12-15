import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from 'react';
import { Button } from 'konsta/react';
import { ArrowLeft, Bold, Check, ChevronDown, Code2, FileText, Heading2, ImagePlus, IndentIncrease, Italic, Link2, List, ListOrdered, LoaderCircle, Pilcrow, Quote, Redo2, Save, Send, Strikethrough, Table2, Trash2, Undo2, Upload, X } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { FORUM_ORIGIN } from '../lib/native';
import { EditorError, alignEditorAsset, cancelEditorUpload, canRetryEditorUpload, editorAssetToken, editorImageAlignment, editorBoard, editorBumpDisabled, editorLength, editorLinkTarget, editorColors, editorSizes, styleEditorText, type EditorStyle, editorValue, formatEditorText, importEditorText, initialEditorValues, loadEditorPage, previewEditor, publishEditor, removeEditorAsset, saveEditorDraft, uploadEditorFile, withoutEditorAsset, type EditorAsset, type EditorContext, type EditorControl, type EditorFormat, type EditorSelection, type EditorUploadProgress, type EditorValue, type EditorValues } from '../lib/editor';
import './PostEditor.css';

export interface PostEditorProps { path: string; user: HomeData['user']; active?: boolean; onBack: () => void; onLogin: () => void; onNavigate: (path: string) => void }
interface Recovery { controls: EditorControl[]; values: EditorValues }
const tools: { format: EditorFormat; label: string; Icon: typeof Bold }[] = [
  { format: 'bold', label: '加粗', Icon: Bold }, { format: 'italic', label: '斜体', Icon: Italic }, { format: 'strike', label: '删除线', Icon: Strikethrough },
  { format: 'heading', label: '小标题', Icon: Heading2 }, { format: 'list', label: '无序列表', Icon: List }, { format: 'olist', label: '有序列表', Icon: ListOrdered },
  { format: 'proseIndent', label: '缩进两格', Icon: IndentIncrease }, { format: 'paragraph', label: '分段', Icon: Pilcrow },
  { format: 'quote', label: '引用', Icon: Quote }, { format: 'table', label: '表格', Icon: Table2 }, { format: 'link', label: '链接', Icon: Link2 }, { format: 'code', label: '代码块', Icon: Code2 },
];

// Match the forum's block spacing, but never overwrite text selected before the Android picker opened.
function insertAsset(body: string, caret: number, asset: EditorAsset, alignment: 'center' | 'left' | 'right') {
  const before = body.slice(0, caret), after = body.slice(caret);
  const gap = asset.kind === 'image' ? 1 : 2;
  const prefix = before && '\n'.repeat(Math.max(0, gap - (before.slice(-gap).match(/\n+$/)?.[0].length || 0)));
  const suffix = after ? '\n'.repeat(Math.max(0, gap - (after.match(/^\n+/)?.[0].length || 0))) : '\n';
  return formatEditorText(body, caret, caret, 'paragraph', { text: prefix + editorAssetToken(asset, alignment) + suffix });
}

export default function PostEditor({ path, user, active = true, onBack, onLogin, onNavigate }: PostEditorProps) {
  const [context, setContext] = useState<EditorContext | null>(null);
  const [values, setValues] = useState<EditorValues>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<'write' | 'compare' | 'preview'>('write');
  const [preview, setPreview] = useState('');
  const [previewDirty, setPreviewDirty] = useState(false);
  const [options, setOptions] = useState<'link' | 'code' | 'style' | null>(null);
  const [styleError, setStyleError] = useState('');
  const [linkTarget, setLinkTarget] = useState<{ start: number; end: number; editing: boolean }>();
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [language, setLanguage] = useState('');
  const [alignments, setAlignments] = useState<Record<string, 'center' | 'left' | 'right'>>({});
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [leave, setLeave] = useState(false);
  const leaveDestination = useRef<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<EditorAsset | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [published, setPublished] = useState('');
  const [pendingUpload, setPendingUpload] = useState<{ file: File; kind: 'image' | 'txt' | 'zip' } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<EditorUploadProgress | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const bodyBar = useRef<HTMLDivElement>(null);
  const selection = useRef({ start: 0, end: 0 });
  const undo = useRef<EditorSelection[]>([]), redo = useRef<EditorSelection[]>([]);
  const fileImage = useRef<HTMLInputElement>(null), fileText = useRef<HTMLInputElement>(null), fileImport = useRef<HTMLInputElement>(null), fileArchive = useRef<HTMLInputElement>(null);
  const loadedUser = useRef(user?.profileUrl || '');
  const draftOwner = useRef(user?.profileUrl || '');
  const request = useRef<AbortController | null>(null);
  const operation = useRef<AbortController | null>(null);
  const live = useRef(true);
  const scrollRef = useRef<HTMLElement>(null);
  const hasUnsaved = Boolean(dirty || pendingUpload || recovery);
  const callbacks = useRef({ onBack, onLogin, onNavigate }); callbacks.current = { onBack, onLogin, onNavigate };
  const identityChanged = Boolean(user?.profileUrl && draftOwner.current && draftOwner.current !== user.profileUrl);
  const ready = Boolean(user) && !identityChanged && context?.status === 'ready';
  const reviewing = ready && recovery && context.canPreview;
  const loadingOrBusy = loading || Boolean(busy);
  const locked = loadingOrBusy || !ready || !context.canPreview || Boolean(recovery) || Boolean(published);
  const removals = context?.assets.filter(asset => asset.removeControl && values[asset.removeControl] === true
    && !context.controls.find(control => control.key === asset.removeControl)?.disabled) || [];
  const edit = context?.mode === 'edit_post';
  const canSaveOnLeave = ready && !edit && context.canDraft && dirty && !locked && !uncertain && !pendingUpload;
  const bump = edit && !editorBumpDisabled(context, values) && context.controls.some(item => item.bump && values[item.key] === true);
  const submitLabel = edit ? bump ? '保存并重新顶帖' : '保存修改' : '发布帖子';
  const body = context ? editorValue(context, values, 'content') : '';

  const load = useCallback(async (retained: Recovery | null = null) => {
    request.current?.abort(); const current = new AbortController(); request.current = current;
    setLoading(true); setError(''); setNote('');
    try {
      const next = await loadEditorPage(path, current.signal);
      if (!live.current || current.signal.aborted) return;
      const initial = initialEditorValues(next);
      // A simple edit is not consent to bump a post, even if a previous form came back pre-checked.
      for (const control of next.controls) if (control.bump && !control.readOnly) initial[control.key] = false;
      setContext(next); setValues(initial); setUncertain(false); setDirty(false); setPreview(''); setMode('write'); setOptions(null); setRecovery(retained); setPendingUpload(null); setUploadProgress(null); undo.current = []; redo.current = [];
      setLanguage(next.codeLanguages[0]?.value || '');
      setPublished(''); setConfirmRemoval(false); setRemoveTarget(null); setAlignments({}); setPreviewDirty(false);
      selection.current = { start: 0, end: 0 };
      setNote(retained ? '已读取服务器最新内容。核对后可选择恢复上次输入。' : next.mode === 'edit_post'
        ? '正在修改已发布的帖子，保存后才会生效。' : '草稿需点击保存，发布前会再次校验。');
    } catch (failure) { if (live.current && !current.signal.aborted) setError(failure instanceof Error ? failure.message : '读取编辑器失败。'); }
    finally { if (live.current && !current.signal.aborted) setLoading(false); }
  }, [path]);

  function reload() {
    // A login wall or missing form must never replace the last local draft.
    const retained = recovery || (context && (dirty || uncertain)
      ? { controls: context.controls.map(control => ({ ...control })), values: { ...values } }
      : null);
    void load(retained);
  }

  useEffect(() => {
    if (!loading && (error || uncertain || recovery) && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [loading, error, uncertain, recovery]);

  useEffect(() => { live.current = true; void load(); return () => { live.current = false; request.current?.abort(); }; }, [load]);
  useEffect(() => {
    const identity = user?.profileUrl;
    if (!identity) {
      if (context?.status === 'login_required') loadedUser.current = '';
      return;
    }
    if (draftOwner.current && draftOwner.current !== identity) {
      request.current?.abort();
      operation.current = null;
      setConfirmRemoval(false); setPublished('');
      setContext(null); setValues({}); setDirty(false); setBusy(''); setUncertain(false);
      setRecovery(null); setPreview(''); setPreviewDirty(false); setMode('write');
      setOptions(null); setLinkUrl(''); setLinkLabel(''); setLanguage(''); setAlignments({});
      setLeave(false); leaveDestination.current = null; setRemoveTarget(null);
      setPendingUpload(null); setUploading(false); setUploadProgress(null);
      selection.current = { start: 0, end: 0 }; undo.current = []; redo.current = [];
      draftOwner.current = identity; loadedUser.current = identity;
      void load();
      return;
    }
    // Keep the last confirmed owner across a temporary expired-login state.
    draftOwner.current = identity;
    if (loadedUser.current !== identity && !dirty && !busy && !loading) { loadedUser.current = identity; void load(recovery); }
  }, [user?.profileUrl, dirty, busy, loading, load, context?.status, recovery]);
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (hasUnsaved || request.current && busy) { event.preventDefault(); event.returnValue = ''; } }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [busy, hasUnsaved]);
  function requestBack() {
    if (busy || operation.current) return;
    if (confirmRemoval) { setConfirmRemoval(false); return; }
    if (leave) { leaveDestination.current = null; setLeave(false); return; }
    if (removeTarget) { setRemoveTarget(null); return; }
    if (options) { setOptions(null); return; }
    if (mode !== 'write' && !published && ready) {
      setMode('write');
      bodyBar.current?.scrollIntoView?.({ block: 'start' });
      return;
    }
    if (hasUnsaved) setLeave(true); else exitEditor();
  }
  useEffect(() => {
    const back = (event: Event) => {
      if (!active) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      requestBack();
    };
    window.addEventListener('openorigin:back', back);
    return () => window.removeEventListener('openorigin:back', back);
  }, [active, busy, leave, removeTarget, confirmRemoval, options, hasUnsaved, mode, published, ready]);

  const remember = () => { if (bodyRef.current) selection.current = { start: bodyRef.current.selectionStart, end: bodyRef.current.selectionEnd }; };
  function fieldValue(control: EditorControl): EditorValue { return values[control.key] ?? control.value; }
  function change(control: EditorControl, value: EditorValue) {
    if (!context) return;
    if (error && !uncertain) setError('');
    const cleared = control.board && value === true
      ? context.controls.filter(item => item.tag && item.sectionId && item.sectionId !== control.choiceValue && fieldValue(item))
      : [];
    setValues(previous => {
      const next = { ...previous, [control.key]: value };
      for (const item of cleared) next[item.key] = false;
      if (control.type === 'radio' && value === true) for (const other of context.controls) if (other.key !== control.key && other.name === control.name && other.type === 'radio') next[other.key] = false;
      if (control.key === context.visibilityKey && value === 'author_only') for (const other of context.controls) if (other.bump) next[other.key] = false;
      return next;
    });
    setDirty(true); setPreviewDirty(true); setNote(cleared.length ? '已切换板块并清除原板块的标签，请重新选择。' : '输入尚未保存。');
  }
  function snapshot(): EditorSelection { return { value: bodyRef.current?.value ?? body, ...selection.current }; }
  function commit(updated: EditorSelection, record = true) {
    if (!context?.bodyKey) return;
    if (options) setOptions(null);
    if (record && updated.value === body) {
      bodyRef.current?.focus({ preventScroll: true });
      bodyRef.current?.setSelectionRange(updated.start, updated.end);
      remember();
      return;
    }
    if (record) { undo.current.push(snapshot()); if (undo.current.length > 100) undo.current.shift(); redo.current = []; }
    setValues(previous => ({ ...previous, [context.bodyKey!]: updated.value })); setDirty(true); setPreviewDirty(true); setNote('输入尚未保存。');
    selection.current = { start: updated.start, end: updated.end };
    requestAnimationFrame(() => { bodyRef.current?.focus({ preventScroll: true }); bodyRef.current?.setSelectionRange(updated.start, updated.end); });
  }
  function format(kind: EditorFormat) {
    if (locked || mode === 'preview') return;
    remember();
    if (kind === 'link' || kind === 'code') {
      if (options === kind) { setOptions(null); return; }
      if (kind === 'link') {
        const target = editorLinkTarget(body, selection.current.start, selection.current.end);
        setLinkTarget({ start: target.start, end: target.end, editing: Boolean(target.url) });
        setLinkLabel(target.label);
        setLinkUrl(target.url);
      }
      setOptions(kind);
      return;
    }
    try { commit(formatEditorText(body, selection.current.start, selection.current.end, kind)); setError(''); } catch (failure) { setError((failure as Error).message); }
  }
  function applyStyle(style: EditorStyle) {
    if (locked || mode === 'preview') return;
    try {
      commit(styleEditorText(body, selection.current.start, selection.current.end, style));
      setStyleError('');
    } catch (failure) { setStyleError((failure as Error).message); }
  }
  function applyOptions() {
    if (locked || !options || options === 'style' || mode === 'preview') return;
    const range = options === 'link' && linkTarget ? linkTarget : selection.current;
    try {
      commit(formatEditorText(body, range.start, range.end, options, { url: linkUrl, label: linkLabel, language }));
      setError('');
    } catch (failure) { setError((failure as Error).message); }
  }
  function history(direction: 'undo' | 'redo') { const from = direction === 'undo' ? undo.current : redo.current, to = direction === 'undo' ? redo.current : undo.current; const next = from.pop(); if (!next) return; to.push(snapshot()); commit(next, false); }

  async function perform(label: string, action: (signal: AbortSignal) => Promise<void>) {
    if (locked || operation.current) return;
    const current = new AbortController(); operation.current = current; request.current = current; setBusy(label); setError('');
    try { await action(current.signal); }
    catch (failure) { if (live.current && !current.signal.aborted) { if (failure instanceof EditorError && failure.code === 'cancelled') { setPendingUpload(null); setUploadProgress(null); setNote(failure.message); setUncertain(false); } else { setError(failure instanceof Error ? failure.message : '操作未完成，请核对后重试。'); if (failure instanceof EditorError && failure.requiresReload) setUncertain(true); } } }
    finally { if (operation.current === current) { operation.current = null; if (live.current && !current.signal.aborted) setBusy(''); } }
  }
  async function showPreview(target: 'preview' | 'compare') {
    if (!context || locked) return;
    setOptions(null);
    if (preview && !previewDirty) { setMode(target); return; }
    await perform('正在生成预览…', async signal => { const html = await previewEditor(context, values, signal); if (live.current && !signal.aborted) { setPreview(html); setPreviewDirty(false); setMode(target); } });
  }
  async function save(andLeave = false) {
    if (!context?.canDraft || locked || uncertain || operation.current || (andLeave && !(leave && canSaveOnLeave))) return;
    const destination = leaveDestination.current;
    if (andLeave) {
      // Show the editor's busy / retry state if saving fails; never replay a stale link on retry.
      leaveDestination.current = null;
      setLeave(false);
    }
    await perform('正在保存草稿…', async signal => {
      const status = await saveEditorDraft(context, values, signal);
      if (!live.current || signal.aborted) return;
      setNote(status);
      setDirty(false);
      if (andLeave) navigateAway(destination);
    });
  }
  async function publish(confirmed = false) {
    if (!context?.canPublish || locked || uncertain || operation.current || leave || removeTarget) return;
    if (removals.length && !confirmed) { setConfirmRemoval(true); return; }
    setConfirmRemoval(false);
    await perform(edit ? '正在提交修改…' : '正在发布…', async signal => {
      const result = await publishEditor(context, values, signal);
      if (!live.current || signal.aborted) return;
      setDirty(false); setPublished(result.location); setNote(result.message);
      callbacks.current.onNavigate(result.location);
    });
  }
  async function startUpload(file: File, kind: 'image' | 'txt' | 'zip') {
    if (!context || locked || mode === 'preview' || (uncertain && !canRetryEditorUpload(context, file))) return;
    const caret = selection.current.end;
    const previousAssets = new Set(context.assets.map(asset => asset.key));
    await perform('正在上传并等待服务器确认…', async signal => {
      setPendingUpload({ file, kind }); setUploading(true); setUploadProgress({ loaded: 0, total: file.size, phase: 'uploading' });
      let asset: EditorAsset;
      try {
        asset = await uploadEditorFile(context, values, file, kind, signal, state => {
          if (live.current && !signal.aborted) setUploadProgress(state);
        });
      } catch (failure) {
        if (live.current && !signal.aborted) {
          if (canRetryEditorUpload(context, file)) {
            setUploadProgress(previous => previous ? { ...previous, phase: 'failed' } : null);
          } else {
            setPendingUpload(null); setUploadProgress(null);
            setUncertain(failure instanceof EditorError && failure.requiresReload);
          }
        }
        throw failure;
      } finally { if (live.current && !signal.aborted) setUploading(false); }
      if (!live.current || signal.aborted) return;
      setUncertain(false); setPendingUpload(null); setUploadProgress(null);
      if (previousAssets.has(asset.key)) { setNote('附件已在列表中，未重复插入。'); return; }
      setValues(previous => ({ ...initialEditorValues(context), ...previous }));
      setDirty(true); setPreviewDirty(true);
      const token = `(oo-${asset.kind === 'image' ? 'image' : 'file'}:${asset.key})`;
      if (body.includes(token)) { setNote('附件已上传，正文已有引用。'); return; }
      try {
        commit(insertAsset(body, caret, asset, 'center'));
        setNote('附件已上传并插入正文，可撤销插入或改为附在帖末。');
      } catch (failure) {
        if (!(failure instanceof EditorError) || failure.code !== 'invalid') throw failure;
        setNote('附件已上传，插入后正文会超过 40000 字。可精简后再插入，或勾选「附在帖末」。');
      }
    });
  }
  async function upload(event: ChangeEvent<HTMLInputElement>, kind: 'image' | 'txt' | 'zip' | 'import') {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file || !context) return;
    if (kind !== 'import') { await startUpload(file, kind); return; }
    if (mode === 'preview') return;
    await perform('正在导入文本…', async signal => {
      const text = await importEditorText(file);
      if (live.current && !signal.aborted) commit(formatEditorText(body, selection.current.end, selection.current.end, 'paragraph', { text }));
    });
  }
  async function removeAsset(asset: EditorAsset) {
    setRemoveTarget(null); if (!context) return;
    await perform('正在移除草稿附件…', async signal => {
      const status = await removeEditorAsset(context, values, asset, signal);
      if (!live.current || signal.aborted) return;
      // A removed draft file no longer exists. Undoing a later edit must not bring its dead reference back.
      for (const entry of [...undo.current, ...redo.current]) entry.value = withoutEditorAsset(entry.value, asset);
      const updated = { ...values };
      if (asset.footerControl) delete updated[asset.footerControl];
      if (asset.removeControl) delete updated[asset.removeControl];
      if (context.bodyKey) updated[context.bodyKey] = withoutEditorAsset(body, asset);
      setValues(updated); setDirty(true); setPreviewDirty(true); setNote(status);
    });
  }
  function restore() {
    if (!recovery || !context) return;
    const restored = { ...values };
    for (const control of context.controls) {
      if (control.asset || control.bump || control.disabled || control.readOnly) continue;
      const sameField = (item: EditorControl) => item.name === control.name && item.type === control.type && !item.asset
        && item.choiceValue === control.choiceValue && item.sectionId === control.sectionId;
      const previous = recovery.controls.filter(sameField)[context.controls.filter(sameField).indexOf(control)];
      if (!previous || previous.disabled || previous.readOnly) continue;
      const value = recovery.values[previous.key];
      if (value === undefined) continue;
      if (control.options) {
        const list = Array.isArray(value) ? value : [String(value)];
        if (list.some(entry => !control.options!.some(option => option.value === entry && !option.disabled))) continue;
      }
      if (control.type === 'radio') {
        if (!value) continue;
        for (const other of context.controls) if (other.name === control.name && other.type === 'radio') restored[other.key] = false;
      }
      restored[control.key] = value;
    }
    setValues(restored); setRecovery(null); setDirty(true); setNote('已恢复输入。附件和版本以服务器最新状态为准，请核对后提交。');
  }
  function field(control: EditorControl) {
    const inactiveFooter = control.asset && removals.some(asset => asset.footerControl === control.key);
    const bumpDisabled = control.bump && context ? editorBumpDisabled(context, values) : false;
    const value = inactiveFooter || bumpDisabled ? false : fieldValue(control);
    const disabled = locked || inactiveFooter || control.disabled && !control.bump || Boolean(bumpDisabled);
    const title = control.key === context?.titleKey;
    const summary = control.name === 'summary' && (control.type === 'textarea' || control.type === 'text');
    const revisionNote = edit && control.name === 'reason';
    const label = summary && control.label.startsWith('简介') ? '简介' : control.label;
    const help = summary && label === '简介' ? control.label.slice(2).trim() : '';
    const common = { id: `editor-${control.key}`, name: control.name, disabled, required: control.required, readOnly: control.readOnly, 'aria-label': label };
    if (control.type === 'checkbox' || control.type === 'radio') {
      const input = <input {...common} type={control.type} disabled={disabled || control.readOnly} value={control.choiceValue} checked={Boolean(value)} onChange={event => change(control, event.target.checked)} />;
      if (control.board || control.tag || control.event) {
        const [heading, detail] = label.split(/(?=勾选后)/, 2);
        return <div key={control.key} className={control.event ? 'oo-editor-event-card' : 'oo-editor-option'}>
          <label className={control.event ? 'oo-editor-event' : 'oo-editor-choice'}>
            {input}
            <span>
              <span>{control.event ? heading : label}</span>
              {control.event && <small>{control.disabled ? '不可选' : value ? '已选择' : '未选择'}</small>}
              {value && <Check aria-hidden="true" size={15} />}
            </span>
          </label>
          {control.event && detail && <details><summary>参与说明</summary><p>{detail}</p></details>}
        </div>;
      }
      return <div className="oo-editor-check" key={control.key}><label>{input}<span>{control.label}</span></label>{control.bump && bumpDisabled && <small>{editorValue(context!, values, 'visibility') === 'author_only' ? '仅作者可见的帖子不支持重新顶帖。' : context?.bumpReason}</small>}</div>;
    }
    if (control.type === 'select' && !control.multiple && control.options?.length
      && (control.key === context?.visibilityKey || ['section', 'section_id', 'tag_board'].includes(control.name))) {
      const visibility = control.key === context?.visibilityKey;
      return <fieldset key={control.key} className={visibility ? 'oo-editor-visibility' : 'oo-editor-board-select'} disabled={disabled}>
        <legend>{visibility ? '可见性' : label}{control.required && ' *'}</legend>
        <div className="oo-editor-choices">{control.options.map((option, index) => (
          <button key={index} type="button" aria-pressed={value === option.value} disabled={disabled || option.disabled}
            onClick={() => { if (value !== option.value) change(control, option.value); }}>
            {value === option.value && <Check size={15} aria-hidden="true" />}{option.label}
          </button>
        ))}</div>
        {visibility && value === 'author_only' && <p className="oo-editor-help">仅你可见。授权站务因必要审查查阅时须留痕。</p>}
        {visibility && value === 'public' && <p className="oo-editor-help">游客与成员均可阅读。</p>}
      </fieldset>;
    }
    return <div className={`oo-editor-field${title ? ' oo-editor-title-field' : summary || revisionNote ? ' oo-editor-summary-field' : ''}`} key={control.key}>
      <label htmlFor={common.id}>{label}{control.required && ' *'}{(summary || title || revisionNote) && control.maxLength && <small>{String(value).length} / {control.maxLength}</small>}</label>
      {control.type === 'select' ? <select {...common} multiple={control.multiple} value={Array.isArray(value) ? value : String(value)} onChange={event => change(control, control.multiple ? Array.from(event.target.selectedOptions).map(option => option.value) : event.target.value)}>{control.options?.map((option, index) => <option key={`${index}-${option.value}`} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select>
        : control.type === 'textarea' ? <textarea {...common} value={String(value)} rows={summary ? 2 : 3} maxLength={control.maxLength} placeholder={control.placeholder} onChange={event => change(control, event.target.value)} />
        : <input {...common} type={control.type} value={String(value)} maxLength={control.maxLength} min={control.min} max={control.max} step={control.step} pattern={control.pattern || undefined} placeholder={control.placeholder || (title ? '写一个清晰的标题' : revisionNote ? '例如：修正错字、补充截图' : undefined)} onChange={event => change(control, event.target.value)}
          onKeyDown={event => { if ((title || revisionNote) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (revisionNote) { event.currentTarget.blur(); return; }
            (event.currentTarget.form?.querySelector<HTMLElement>('[name="summary"]:not(:disabled)') || bodyRef.current)?.focus();
          } }} />}
      {help && <p className="oo-editor-help">{help}</p>}
    </div>;
  }
  function navigateAway(destination: string | null) {
    if (destination) callbacks.current.onNavigate(destination);
    else callbacks.current.onBack();
  }
  function exitEditor(destination: string | null = null) {
    if (operation.current) return;
    request.current?.abort();
    navigateAway(destination);
  }
  function finishLeave() { const destination = leaveDestination.current; leaveDestination.current = null; exitEditor(destination); }
  function previewLink(event: MouseEvent<HTMLDivElement>) {
    const link = (event.target as Element).closest('a[href]');
    if (!link) return;
    event.preventDefault();
    if (locked || operation.current || dialogOpen) return;
    const url = new URL(link.getAttribute('href')!, FORUM_ORIGIN);
    const destination = url.origin === FORUM_ORIGIN ? url.pathname + url.search + url.hash : url.href;
    if (hasUnsaved) { leaveDestination.current = destination; setLeave(true); }
    else callbacks.current.onNavigate(destination);
  }
  const board = context && editorBoard(context, values);
  const metadata = context?.controls.filter(control => !control.asset && control.key !== context.bodyKey && control.key !== context.titleKey
    && (control.name !== 'bump_notify_watchers' || bump)
    && (!control.sectionId || control.sectionId === board)) || [];
  const boards = metadata.filter(control => control.board);
  const tags = metadata.filter(control => control.tag);
  const events = metadata.filter(control => control.event);
  const revisionNotes = metadata.filter(control => edit && control.name === 'reason');
  const other = metadata.filter(control => !control.board && !control.tag && !control.event && control.name !== 'summary'
    && !revisionNotes.includes(control));

  const dialogOpen = leave || Boolean(ready && (confirmRemoval || removeTarget));
  const hasMetadata = boards.length > 0 || tags.length > 0 || events.length > 0 || other.length > 0;
  return <section className="oo-post-editor" aria-label={context?.mode === 'edit_post' ? '编辑帖子' : '发布帖子'}>
    <header className="oo-editor-header" inert={dialogOpen}>
      <button type="button" aria-label="返回" disabled={Boolean(busy)} onClick={requestBack}><ArrowLeft size={23} /></button>
      <div>
        <h1>{edit ? '编辑帖子' : '发布帖子'}</h1>
        {busy ? <small role="status"><LoaderCircle className="oo-spin" size={13} />{busy}</small> : <small>{user?.name || 'openorigin'}</small>}
      </div>
      {ready && hasMetadata && !locked && <button type="button" className="oo-editor-jump" onClick={() => {
        bodyBar.current?.scrollIntoView?.({ block: 'start' });
      }}><ChevronDown size={17} aria-hidden="true" />跳至正文</button>}
    </header>
    <main ref={scrollRef} className="oo-editor-scroll" inert={dialogOpen}>
      {loading && <div className="oo-editor-status" role="status"><LoaderCircle className="oo-spin" size={20} />正在读取编辑权限…</div>}
      {error && <p className="oo-editor-error" role="alert">{error}</p>}
      {ready && uncertain && <div className="oo-editor-notice"><strong>先核对上次操作结果</strong><p>输入仍保留。重新读取会显示服务器最新内容，并提供恢复输入的选项。</p><Button type="button" rounded tonal disabled={locked} onClick={reload}>重新读取并核对</Button></div>}
      {reviewing && <div className="oo-editor-notice" role="status"><strong>正在显示服务器最新内容</strong><p>上次输入仍暂存在本页面。核对草稿、附件和发布结果后，可恢复文字继续编辑。</p><div className="oo-editor-actions"><Button type="button" rounded tonal onClick={restore}>恢复我的输入</Button><Button type="button" rounded clear onClick={() => { setRecovery(null); setNote(''); }}>使用服务器内容</Button></div></div>}
      {!loading && (!user || context?.status === 'login_required') && <div className="oo-editor-notice"><p>{context?.reason || '登录后继续编辑。同一账号重新登录后会保留未保存的输入。'}</p><Button type="button" rounded onClick={() => callbacks.current.onLogin()}>登录后继续</Button></div>}
      {!loading && user && !identityChanged && (!context || context.status === 'unavailable') && <div className="oo-editor-notice"><p>{context?.reason || '编辑器暂未能读取。'}</p><Button type="button" rounded tonal onClick={reload}>重新读取</Button></div>}
      {ready && <form onSubmit={event => { event.preventDefault(); void publish(); }}>
        {published && <div className="oo-editor-notice" role="status"><p>{edit ? '修改已保存。' : '帖子已发布。'}</p>
          <Button type="button" rounded tonal onClick={() => callbacks.current.onNavigate(published)}>查看帖子</Button>
        </div>}
        {context.reason && <p className="oo-editor-notice">{context.reason}</p>}
        {context.controls.filter(control => control.key === context.titleKey).map(field)}
        {metadata.filter(control => control.name === 'summary').map(field)}
        {hasMetadata && <details className="oo-editor-metadata" open>
          <summary>发布选项<ChevronDown size={17} aria-hidden="true" /></summary>
          {boards.length > 0 && <fieldset><legend>发布板块</legend><div className="oo-editor-choices">{boards.map(field)}</div></fieldset>}
          {tags.length > 0 && <fieldset><legend>帖子标签 <small>已选 {tags.filter(tag => fieldValue(tag)).length}{context.tagLimits ? ' / 5 · 至少选 1 个' : ' 个'}</small></legend>
            <div className="oo-editor-choices">{tags.map(field)}</div>
            {note.startsWith('已切换板块') && <p className="oo-editor-help" role="status">{note}</p>}
          </fieldset>}
          {other.map(field)}
          {bump && <p className="oo-editor-help" role="status">保存后帖子将重新排到列表前列，并标注「已更新」。</p>}
          {events.length > 0 && <fieldset><legend>参与活动</legend>{events.map(field)}</fieldset>}
        </details>}
        <div ref={bodyBar} className="oo-editor-body-bar">
          <span>正文 <small>{editorLength(body)} / 40000</small></span>
          <div>{(['write', 'compare', 'preview'] as const).map(tab => (
            <button key={tab} type="button" className={mode === tab ? 'active' : ''} aria-pressed={mode === tab}
              disabled={locked || (tab !== 'write' && !context.canPreview)}
              onClick={() => tab === 'write' ? setMode(tab) : void showPreview(tab)}>
              {tab === 'write' ? '编辑' : tab === 'compare' ? '对照' : '预览'}
            </button>
          ))}</div>
        </div>
        {mode !== 'preview' && <>
          <div className="oo-editor-tools" aria-label="Markdown 格式工具">{tools.map(({ format: kind, label, Icon }) => <button key={kind} type="button" aria-label={label} title={label} aria-expanded={kind === "link" || kind === "code" ? options === kind : undefined} disabled={locked || !context.canPreview} onPointerDown={event => event.preventDefault()} onClick={() => format(kind)}><Icon size={19} /></button>)}<button type="button" aria-label="撤销" disabled={locked || !undo.current.length} onPointerDown={event => event.preventDefault()} onClick={() => history('undo')}><Undo2 size={19} /></button><button type="button" aria-label="重做" disabled={locked || !redo.current.length} onPointerDown={event => event.preventDefault()} onClick={() => history('redo')}><Redo2 size={19} /></button></div>
          <button type="button" className="oo-style-trigger" aria-expanded={options === 'style'} disabled={locked || !context.canPreview}
            onPointerDown={event => event.preventDefault()} onClick={() => {
              remember(); setStyleError(''); setOptions(options === 'style' ? null : 'style');
            }}>字色与字号<ChevronDown size={16} aria-hidden="true" /></button>
          {options === 'style' && <div className="oo-style-panel">
            <div role="group" aria-label="字色">
              {Object.entries(editorColors).map(([color, label]) => <button type="button" key={color}
                aria-label={'字色：' + label} disabled={locked} onClick={() => applyStyle({ color: color as keyof typeof editorColors })}>
                <i className={'o-text-' + color} aria-hidden="true" />{label}
              </button>)}
            </div>
            <div role="group" aria-label="字号">
              {Object.entries(editorSizes).map(([size, label]) => <button type="button" key={size}
                aria-label={'字号：' + label} disabled={locked} onClick={() => applyStyle({ size: size as keyof typeof editorSizes })}>
                {label}
              </button>)}
            </div>
            <button type="button" disabled={locked} onClick={() => applyStyle('clear')}>清除字色和字号</button>
            {styleError && <p role="alert">{styleError}</p>}
          </div>}
          {options && options !== 'style' && <div className="oo-editor-format-options" onKeyDown={event => {
            if (event.key === 'Escape') { event.preventDefault(); setOptions(null); }
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
              event.preventDefault();
              applyOptions();
            }
          }}>
            <button type="button" className="oo-editor-close-options" aria-label="关闭格式设置" onClick={() => setOptions(null)}><X size={18} /></button>
            {options === 'link' ? <>
              <label>链接地址<input type="url" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://" disabled={locked} /></label>
              <label>显示文字<input value={linkLabel} maxLength={200} onChange={event => setLinkLabel(event.target.value)} disabled={locked} /></label>
            </> : <label>代码语言{context.codeLanguages.length
              ? <select value={language} onChange={event => setLanguage(event.target.value)} disabled={locked}>{context.codeLanguages.map(item => <option value={item.value} key={item.value}>{item.label}</option>)}</select>
              : <span>纯文本（服务器未提供语言列表）</span>}</label>}
            <Button type="button" rounded tonal disabled={locked} onClick={applyOptions}>
              {options === 'link' ? linkTarget?.editing ? '更新链接' : '插入链接' : '插入代码'}
            </Button>
          </div>}
        </>}
        <div className={mode === 'compare' ? 'oo-editor-compare' : undefined}>
          <textarea hidden={mode === 'preview'} ref={bodyRef} className="oo-editor-body" aria-label="正文" name="content" value={body} disabled={locked || !context.canPreview} placeholder="使用 Markdown 记录想法…" onSelect={remember} onClick={remember} onKeyUp={remember} onBlur={remember} onChange={event => { const next = event.target.value; if (editorLength(next) > 40000) { setError('正文最多 40000 字。'); return; } if (options) setOptions(null); undo.current.push({ value: body, ...selection.current }); if (undo.current.length > 100) undo.current.shift(); redo.current = []; if (context.bodyKey) change(context.controls.find(control => control.key === context.bodyKey)!, next); selection.current = { start: event.target.selectionStart, end: event.target.selectionEnd }; }} onKeyDown={event => { if (event.key === 'Tab') { event.preventDefault(); remember(); format(event.shiftKey ? 'outdent' : 'indent'); } if ((event.ctrlKey || event.metaKey) && ['b', 'i', 'z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); remember(); const key = event.key.toLowerCase(); if (key === 'z' || key === 'y') history(key === 'y' || event.shiftKey ? 'redo' : 'undo'); else format(key === 'b' ? 'bold' : 'italic'); } }} />
          {mode !== 'write' && <section className="oo-preview-pane" aria-label="正文预览">
            {previewDirty && <p className="oo-editor-help" role="status">内容已变化，点按「{mode === 'compare' ? '对照' : '预览'}」更新预览。</p>}
            <div className="oo-editor-preview" onClick={previewLink} dangerouslySetInnerHTML={{ __html: preview || '<p>暂无预览正文。</p>' }} />
          </section>}
        </div>
        <details className="oo-editor-media" open>
          <summary>图片与附件 <small>{context.assets.length - removals.length}{removals.length > 0 && ` · 待移除 ${removals.length}`}</small></summary>
          {!!context.preservedAssetCount && <p className="oo-editor-help">另有 {context.preservedAssetCount} 个附件保留原样，暂不支持在手机上调整。</p>}
          <div className="oo-editor-media-tools">
            <button type="button" disabled={locked || mode === 'preview' || uncertain || !context.uploads.image} onClick={() => { remember(); fileImage.current?.click(); }}><ImagePlus size={18} />图片</button>
            <button type="button" disabled={locked || mode === 'preview' || uncertain || !context.uploads.txt} onClick={() => { remember(); fileText.current?.click(); }}><Upload size={18} />TXT / MD</button>
            <button type="button" disabled={locked || mode === 'preview'} onClick={() => { remember(); fileImport.current?.click(); }}><FileText size={18} />导入正文</button>
            <button type="button" disabled={locked || mode === 'preview' || uncertain || !context.uploads.zip} aria-describedby="oo-editor-zip-reason" onClick={() => { remember(); fileArchive.current?.click(); }}><Upload size={18} />大附件</button>
          </div>
          {mode === 'preview' ? <p className="oo-editor-help">切换到「编辑」或「对照」后可插入附件和导入正文。</p> :
            <p id="oo-editor-zip-reason" className="oo-editor-help">{context.uploads.reason || `上传后将自动插入正文。单个大附件最多 ${(context.uploads.maxFileBytes / 1073741824).toFixed(2)} GiB。`}</p>}
          <input ref={fileArchive} type="file" hidden onChange={event => void upload(event, 'zip')} /><input ref={fileImage} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={event => void upload(event, 'image')} /><input ref={fileText} type="file" hidden accept=".txt,.md,text/plain,text/markdown" onChange={event => void upload(event, 'txt')} /><input ref={fileImport} type="file" hidden accept=".txt,.md,text/plain,text/markdown" onChange={event => void upload(event, 'import')} />
          {uploadProgress && <div className="oo-editor-upload" role="status"><strong>{pendingUpload?.file.name || '附件'}</strong><progress max={100} value={uploadProgress.percent} /><span>{uploadProgress.phase === 'failed' ? '上传结果未确认，请核对或重试原文件。' : uploadProgress.phase === 'confirmed' ? '已确认上传' : uploadProgress.phase === 'finishing' ? '分片已传输，正在校验合并…' : uploadProgress.phase === 'cancelling' ? '正在取消并核对结果…' : uploadProgress.phase === 'retrying' ? '正在重试分片…' : uploadProgress.percent !== undefined ? `已确认 ${uploadProgress.percent}%` : '正在传输并等待确认…'}</span>{pendingUpload && uploading && <button type="button" disabled={uploadProgress.phase === 'cancelling'} onClick={() => void cancelEditorUpload(context)}>取消上传</button>}{pendingUpload && !uploading && canRetryEditorUpload(context, pendingUpload.file) && <button type="button" disabled={locked} onClick={() => void startUpload(pendingUpload.file, pendingUpload.kind)}>用原文件重试核对</button>}</div>}
          <div className="oo-editor-assets">{context.assets.map(asset => {
            const removed = removals.includes(asset);
            const alignment = asset.kind === 'image' && body.includes(`(oo-image:${asset.key})`)
              ? editorImageAlignment(body, asset.key) : alignments[asset.key] || 'center';
            const readOnly = locked || removed || mode === 'preview';
            return <article key={asset.key} className={removed ? 'oo-editor-asset removed' : 'oo-editor-asset'}>
              {asset.url && <img src={asset.url} alt={asset.label} loading="lazy" />}
              <div className="oo-editor-asset-content">
                <strong>{asset.label}</strong>
                {removed && <small>将随本次保存移除，取消勾选即可保留。</small>}
                <div className="oo-editor-asset-actions">
                  <button type="button" disabled={readOnly || !asset.canInsert} onClick={() => {
                    remember();
                    try { commit(insertAsset(body, selection.current.end, asset, alignment)); setError(''); }
                    catch (failure) { setError((failure as Error).message); }
                  }}>插入正文</button>
                  {asset.kind === 'image' && <select aria-label={`${asset.label}对齐`} value={alignment} disabled={readOnly} onChange={event => {
                    const next = event.target.value as 'center' | 'left' | 'right';
                    setAlignments(previous => ({ ...previous, [asset.key]: next }));
                    const updated = alignEditorAsset(body, asset, next);
                    if (editorLength(updated) > 40000) { setError('调整图片对齐后正文会超过 40000 字，请先精简正文。'); return; }
                    if (updated !== body) commit({ value: updated, ...selection.current });
                  }}><option value="center">居中</option><option value="left">左对齐</option><option value="right">右对齐</option></select>}
                  {asset.canRemove && <button type="button" aria-label={`移除${asset.label}`} disabled={readOnly || uncertain} onClick={() => setRemoveTarget(asset)}><Trash2 size={15} />移除草稿</button>}
                </div>
                {[asset.footerControl, asset.removeControl].map(key => {
                  const control = context.controls.find(item => item.key === key);
                  return control ? field(control) : null;
                })}
              </div>
            </article>;
          })}</div>
        </details>
        {revisionNotes.map(field)}
        <div className="oo-editor-sync">
          <p className="oo-editor-help" role="status">{note}</p>
          {!uncertain && !reviewing && !published && <button type="button" aria-label="重新读取并核对服务器内容" disabled={loadingOrBusy} onClick={reload}>重新读取</button>}
        </div>
        <div className="oo-editor-submit">
          {!edit && <Button type="button" rounded tonal disabled={locked || uncertain || !context.canDraft} onClick={() => void save()}><Save size={17} />保存草稿</Button>}
          <Button type="submit" rounded disabled={locked || uncertain || !context.canPublish}>
            {edit ? <Save size={17} /> : <Send size={17} />}{published ? edit ? '已保存' : '已发布' : submitLabel}
          </Button>
        </div>
        {!edit && !context.canDraft && <p className="oo-editor-help">服务器未提供可用的草稿版本，暂不可保存草稿。</p>}
      </form>}
    </main>
    {leave && <div className="oo-editor-dialog-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby="oo-editor-leave-title" className="oo-editor-dialog">
        <h2 id="oo-editor-leave-title">离开编辑器？</h2>
        <p>{canSaveOnLeave ? '保存后可下次继续编辑，帖子不会发布。' : '尚未保存的文字只保留在本页面，离开后会丢失。已上传的附件以服务器草稿为准。'}</p>
        {canSaveOnLeave && <Button type="button" rounded onClick={() => void save(true)}>保存草稿并离开</Button>}
        <Button type="button" rounded tonal onClick={() => { leaveDestination.current = null; setLeave(false); }}>继续编辑</Button>
        <Button type="button" rounded clear onClick={finishLeave}>放弃未保存输入并离开</Button>
      </div>
    </div>}
    {ready && confirmRemoval && <div className="oo-editor-dialog-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby="oo-editor-confirm-title" className="oo-editor-dialog">
        <h2 id="oo-editor-confirm-title">移除 {removals.length} 个附件？</h2>
        <p>保存后，以下附件及其正文引用将从帖子中移除。</p>
        <ul>{removals.map(asset => <li key={asset.key}>
          {asset.url && <img src={asset.url} alt="" width={42} height={42} />} {asset.label}
        </li>)}</ul>
        <Button type="button" rounded tonal onClick={() => setConfirmRemoval(false)}>返回检查</Button>
        <Button type="button" rounded clear onClick={() => void publish(true)}>确认移除并保存</Button>
      </div>
    </div>}
    {ready && removeTarget && <div className="oo-editor-dialog-backdrop"><div role="dialog" aria-modal="true" aria-labelledby="oo-editor-remove-title" className="oo-editor-dialog"><h2 id="oo-editor-remove-title">移除草稿附件？</h2><p>「{removeTarget.label}」将从服务器草稿中删除，正文对应的引用也会移除。</p><Button type="button" rounded tonal onClick={() => setRemoveTarget(null)}>保留附件</Button><Button type="button" rounded clear onClick={() => void removeAsset(removeTarget)}>确认移除</Button></div></div>}
  </section>;
}
