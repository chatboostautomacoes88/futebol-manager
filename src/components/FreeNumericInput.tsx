import { useEffect, useRef, useState } from 'react';

interface FreeNumericInputProps {
  value: number;
  onChange: (value: number) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  maxDigits?: number;
  /** Value emitted when the field is cleared completely (defaults to 0). */
  emptyValue?: number;
}

/**
 * Numeric text input without artificial clamping or lock-in while typing/deleting.
 * Allows erasing all digits freely, pasting formatted numbers, and stays synced
 * when external buttons (e.g., quick presets or counter-offer loaders) update `value`.
 */
export function FreeNumericInput({
  value,
  onChange,
  id,
  disabled = false,
  placeholder,
  className = '',
  ariaLabel,
  maxDigits = 12,
  emptyValue = 0,
}: FreeNumericInputProps) {
  const [draft, setDraft] = useState<string>(() =>
    Number.isFinite(value) ? String(Math.max(0, Math.trunc(value))) : ''
  );
  const lastEmittedRef = useRef<number>(value);

  useEffect(() => {
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value;
      setDraft(Number.isFinite(value) ? String(Math.max(0, Math.trunc(value))) : '');
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawDigits = e.target.value.replace(/\D/g, '').slice(0, maxDigits);
    const normalized =
      rawDigits.length > 1 ? rawDigits.replace(/^0+(?=\d)/, '') : rawDigits;

    setDraft(normalized);

    const nextNumber = normalized === '' ? emptyValue : Number(normalized);
    lastEmittedRef.current = nextNumber;
    onChange(nextNumber);
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={draft}
      onChange={handleChange}
      className={className}
    />
  );
}
