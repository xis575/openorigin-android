import { Check } from 'lucide-react';
import './ChoiceGroup.css';

interface Props {
  label: string;
  name: string;
  value: string;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  disabled?: boolean;
  required?: boolean;
  hint?: string;
  onChange: (value: string) => void;
}

// Keep native radio keyboard/validation behavior with the entire tile as its target.
export default function ChoiceGroup({ label, name, value, options, disabled, required, hint, onChange }: Props) {
  return <fieldset className="oo-choice-group" disabled={disabled}>
    <legend>{label}{required && ' *'}</legend>
    <div>{options.map(option => <label key={option.value}>
      <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={option.disabled}
        required={required} onChange={() => onChange(option.value)} />
      <span>{option.label}{value === option.value && <Check size={15} aria-hidden="true" />}</span>
    </label>)}</div>
    {hint && <small>{hint}</small>}
  </fieldset>;
}
