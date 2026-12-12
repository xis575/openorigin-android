import { useEffect, useRef, useState } from 'react';
import { Copy, FilePlus2, ImagePlus, X } from 'lucide-react';
import type { AppPageField, AppPageNode, AppPageValues } from '../lib/app-page';
import { copyText } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import './AccountControls.css';

export function MemberId({ member }: { member: Extract<AppPageNode, { kind: 'member-id' }> }) {
  const { t } = useUiText();
  return <section className="oo-account-member" aria-label={t('成员资料')}>
    {(member.name || member.level) && <div>
      {member.name && <strong>{member.name}</strong>}
      {member.level && <span className="oo-forum-level">{member.level}</span>}
    </div>}
    <div className="oo-account-uid">
      <span>UID</span><strong dir="ltr">{member.uid}</strong>
      <button type="button" onClick={() => void copyText(member.uid, 'text')}><Copy size={16} />{t('复制 UID')}</button>
    </div>
  </section>;
}

interface FilePickerProps {
  field: AppPageField;
  value: AppPageValues[string];
  disabled: boolean;
  onChange: (value: File[] | '') => void;
}

export function FilePicker({ field, value, disabled, onChange }: FilePickerProps) {
  const { t } = useUiText();
  const input = useRef<HTMLInputElement>(null);
  const files = Array.isArray(value) ? value.filter((entry): entry is File => entry instanceof File) : [];
  const first = files[0];
  const [preview, setPreview] = useState('');
  const image = field.accept?.includes('image/');
  useEffect(() => {
    if (!first && input.current) input.current.value = '';
    if (!first || !/^image\/(?:gif|png|jpe?g|webp|avif)$/i.test(first.type) || !URL.createObjectURL) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(first);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [first]);
  return <div className="oo-file-picker">
    <span>{field.label}{field.required && <small> *</small>}</span>
    <div>
      {first && preview && <img src={preview} alt={t('图片预览')} onError={() => setPreview('')} />}
      <label className={disabled ? 'is-disabled' : undefined}>
        {image ? <ImagePlus size={18} /> : <FilePlus2 size={18} />}
        {first ? t('重新选择') : image ? t('选择图片') : t('选择文件')}
        <input ref={input} type="file" name={field.name} aria-label={field.label}
          accept={field.accept} multiple={field.multiple} required={field.required && !first}
          disabled={disabled} onChange={event => {
            const selected = Array.from(event.currentTarget.files || []);
            if (selected.length) onChange(selected);
          }} />
      </label>
      {first && <button type="button" className="oo-file-reset" disabled={disabled} onClick={() => {
        if (input.current) input.current.value = '';
        onChange('');
        input.current?.focus();
      }}><X size={16} />{t('清除选择')}</button>}
    </div>
    <output>{files.map(file => file.name).join('、')}</output>
    {field.help && <small>{field.help}</small>}
  </div>;
}
