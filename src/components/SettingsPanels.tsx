import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { ArrowUpRight, AtSign, Bell, BellRing, Camera, ChevronDown, CircleCheck, CodeXml, Copy, Eye, EyeOff, Heart, IdCard, KeyRound, LoaderCircle, Mail, Medal, MessageCircle, PencilLine, Rss, ShieldCheck, Undo2, UserRound, X } from 'lucide-react';
import type { AccountIdentity, SecurityItem } from '../lib/setup-ui';
import type { AppPageField } from '../lib/app-page';
import { copyText, saveAccountCard } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import AvatarStudio from './AvatarStudio';
import './SettingsPanels.css';

interface IdentityProps {
  identity: AccountIdentity;
  field?: AppPageField;
  file?: File;
  disabled: boolean;
  onFile?: (file: File | null) => void;
  navigate: (path: string) => void;
}
export function IdentityCard({ identity, field, file, disabled, onFile, navigate }: IdentityProps) {
  const { t } = useUiText();
  const [editing, setEditing] = useState<File>();
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState('');
  const [failed, setFailed] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const picker = input.current;
    if (!picker) return;
    const reset = () => { delete picker.dataset.picking; };
    picker.addEventListener('cancel', reset);
    return () => picker.removeEventListener('cancel', reset);
  }, [field]);
  const choose = () => {
    if (!input.current) return;
    input.current.dataset.picking = 'true';
    input.current.click();
  };
  const busy = disabled || !!field?.disabled || !!field?.readOnly;
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const src = (file && preview) || identity.avatar;
  const avatar = src && src !== failed ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
    : <span>{Array.from(identity.name)[0] || <UserRound />}</span>;
  return <>
    <section className="oo-identity" aria-label={t('成员资料')}>
      <div className="oo-id-orbit" aria-hidden="true" />
      <div className="oo-id-main">
        {field ? <button className="oo-id-portrait" type="button" onClick={choose} disabled={busy} aria-label={t('选择头像')}>
          {avatar}<i><Camera size={14} /></i></button> : <div className="oo-id-portrait">{avatar}</div>}
        <div className="oo-id-info">
          <div><h2>{identity.name}</h2>{identity.level && <bdi>{identity.level}</bdi>}</div>
          <div className="oo-id-number"><span>UID</span><strong dir="ltr">{identity.uid}</strong>
            {identity.copy && <button type="button" aria-label={t('复制 UID')} onClick={() => void copyText(identity.uid, 'text')}><Copy size={16} /></button>}
          </div>
        </div>
        {identity.profile && <button type="button" className="oo-id-home" aria-label={t('个人主页')} onClick={() => navigate(identity.profile!)}>
          <ArrowUpRight size={20} /></button>}
      </div>
      <div className="oo-id-actions">
        {field && <button type="button" disabled={busy} onClick={choose} aria-label={t('更换头像')}><Camera size={17} />{t(file ? '重新选择' : '更换头像')}</button>}
        {identity.save && <button type="button" disabled={saving} onClick={async () => {
          setSaving(true);
          try { await saveAccountCard(identity.uid); } finally { setSaving(false); }
        }}>{saving ? <LoaderCircle className="oo-spin" size={17} /> : <IdCard size={18} />}{t('保存账号卡')}</button>}
      </div>
    </section>
    {field && <input type="file" className="oo-id-input" name={field.name} accept={field.accept || 'image/jpeg,image/png,image/webp'}
      aria-label={t('头像图片')} ref={input} disabled={busy} tabIndex={-1} onChange={event => {
        delete event.currentTarget.dataset.picking;
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) setEditing(file);
      }} />}
    {file && <div className="oo-avatar-pending"><CircleCheck size={17} /><span>{t('头像已裁剪，上传后生效')}</span>
      <button type="button" disabled={busy} onClick={() => onFile?.(null)}><Undo2 size={15} />{t('撤销')}</button></div>}
    {editing && <AvatarStudio file={editing} disabled={busy} onCancel={() => setEditing(undefined)}
      onApply={file => { onFile?.(file); setEditing(undefined); }} />}
  </>;
}

export function SecurityRow({ item, children, anchor }: { item: SecurityItem; children: ReactNode; anchor?: string }) {
  const { t } = useUiText();
  const Icon = { github: CodeXml, password: KeyRound, email: Mail, security: ShieldCheck }[item.symbol];
  const label = <><span className={'oo-security-icon is-' + item.symbol}><Icon size={19} /></span>
    <span className="oo-security-label"><strong>{item.title}</strong>{item.caption && <small>{item.caption}</small>}</span></>;
  if (!children) return <div className="oo-security-static" data-page-anchor={anchor}>{label}</div>;
  return <details className="oo-security-row" data-page-anchor={anchor}>
    <summary>{label}<span className={'oo-security-action' + (/解绑|解除/.test(item.action) ? ' is-danger' : '')}>
      {item.action || t('管理')}<ChevronDown size={16} /></span></summary>
    <div className="oo-security-body">{children}</div>
  </details>;
}

export function ProfileText({ field, value, disabled, onChange }: {
  field: AppPageField; value: string; disabled: boolean; onChange: (value: string) => void;
}) {
  const { t } = useUiText();
  const bio = field.name === 'jiesao';
  const label = t(bio ? '个人简介' : '昵称');
  const help = field.help || (!bio && field.label.match(/[（(](.*?)[）)]/)?.[1]);
  const Icon = bio ? PencilLine : UserRound;
  const shared = { disabled, name: field.name, readOnly: field.readOnly, required: field.required,
    value, minLength: field.minLength, maxLength: field.maxLength, placeholder: field.placeholder,
    'aria-label': label };
  return <div className="oo-profile-field"><span><Icon size={16} />{label}{field.required && <i>*</i>}
    {field.maxLength && <small>{value.length} / {field.maxLength}</small>}</span>
    <div>{bio ? <textarea {...shared} rows={2} onChange={e => onChange(e.currentTarget.value.replace(/[\r\n]+/g, ' '))} />
      : <input {...shared} type="text" autoComplete="nickname" pattern={field.pattern} onChange={e => onChange(e.currentTarget.value)} />}
      {!disabled && !field.readOnly && !!value && <button type="button" aria-label={t('清除') + label}
        onClick={() => onChange('')}><X size={15} /></button>}</div>
    {help && <small>{help}</small>}
  </div>;
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useUiText();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const mask = () => setShow(false);
    window.addEventListener('blur', mask);
    document.addEventListener('visibilitychange', mask);
    return () => { window.removeEventListener('blur', mask); document.removeEventListener('visibilitychange', mask); };
  }, []);
  return <span className="oo-secure-input"><input {...props} type={show ? 'text' : 'password'} />
    <button type="button" disabled={props.disabled} aria-label={t(show ? '隐藏密码' : '显示密码')} aria-pressed={show}
      onClick={() => setShow(v => !v)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>;
}

export function PreferenceSwitch({ field, value, disabled, onChange }: {
  field: AppPageField; value: string; disabled: boolean; onChange: (v: string) => void;
}) {
  const on = field.options!.find(o => o.label === '接收')!;
  const off = field.options!.find(o => o.label === '不接收')!;
  const checked = value === on.value;
  const Icon = /喜欢|投币/.test(field.label) ? Heart : /回复/.test(field.label) ? AtSign :
    /作者/.test(field.label) ? Rss : /等级/.test(field.label) ? Medal : /审核/.test(field.label) ? ShieldCheck :
      /留言/.test(field.label) ? MessageCircle : checked ? BellRing : Bell;
  return <button type="button" role="switch" className="oo-pref-switch" aria-checked={checked}
    disabled={disabled || (checked ? off : on).disabled} onClick={() => onChange(checked ? off.value : on.value)}>
    <span><Icon size={18} /></span><strong>{field.label}</strong><i aria-hidden="true" />
  </button>;
}
