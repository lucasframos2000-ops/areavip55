import { useEffect, useId, useRef, useState } from 'react';
import { animate, motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import './CodeSlots.css';

type CodeStatus = 'idle' | 'error' | 'success';

type CodeSlotsProps = {
  length?: number;
  value?: string;
  defaultValue?: string;
  onChange?: (code: string) => void;
  onComplete?: (code: string) => void;
  status?: CodeStatus;
  mask?: boolean;
  caret?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  accentColor?: string;
  inkColor?: string;
  slotColor?: string;
  digitColor?: string;
  dangerColor?: string;
  slotSize?: number;
  gap?: number;
  radius?: number;
  className?: string;
  ariaLabel?: string;
};

const digitsOnly = (value: unknown) => String(value ?? '').replace(/\D/g, '');

export default function CodeSlots({
  length = 6,
  value,
  defaultValue = '',
  onChange,
  onComplete,
  status = 'idle',
  mask = false,
  caret = true,
  disabled = false,
  autoFocus = false,
  accentColor = '#ebbc2b',
  inkColor = '#ffffff',
  slotColor = '#171717',
  digitColor = '#111111',
  dangerColor = '#ff5b5b',
  slotSize = 44,
  gap = 8,
  radius = 12,
  className = '',
  ariaLabel = 'Código de recuperação de seis dígitos',
}: CodeSlotsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const reducedMotion = useReducedMotion();
  const [internal, setInternal] = useState(() => digitsOnly(value ?? defaultValue).slice(0, length));
  const code = value === undefined ? internal : digitsOnly(value).slice(0, length);
  const [focused, setFocused] = useState(false);
  const previousStatus = useRef(status);
  const previousCode = useRef(code);

  useEffect(() => {
    if (value !== undefined) setInternal(digitsOnly(value).slice(0, length));
  }, [value, length]);

  useEffect(() => {
    if (previousStatus.current !== 'error' && status === 'error') {
      setTimeout(() => inputRef.current?.focus(), reducedMotion ? 0 : 250);
    }
    previousStatus.current = status;
  }, [status, reducedMotion]);

  useEffect(() => {
    const before = previousCode.current;
    if (!before && code) animate('.code-slots__digit', { y: [8, 0], opacity: [0, 1] }, { duration: reducedMotion ? 0 : 0.25 });
    previousCode.current = code;
  }, [code, reducedMotion]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const update = (raw: string) => {
    if (disabled || status === 'success') return;
    const next = digitsOnly(raw).slice(0, length);
    if (value === undefined) setInternal(next);
    onChange?.(next);
    if (next.length === length) onComplete?.(next);
  };

  const onInput = (event: React.ChangeEvent<HTMLInputElement>) => update(event.target.value);
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && code.length === length) onComplete?.(code);
  };
  const slots = Array.from({ length }, (_, index) => code[index] || '');
  const active = Math.min(code.length, length - 1);
  const height = Math.round(slotSize * 1.18);

  return (
    <div
      className={`code-slots ${className}`}
      style={{
        ['--cs-accent' as string]: accentColor,
        ['--cs-ink' as string]: inkColor,
        ['--cs-slot' as string]: slotColor,
        ['--cs-digit' as string]: digitColor,
        ['--cs-danger' as string]: dangerColor,
        ['--cs-size' as string]: `${slotSize}px`,
        ['--cs-height' as string]: `${height}px`,
        ['--cs-gap' as string]: `${gap}px`,
        ['--cs-radius' as string]: `${Math.min(radius, slotSize / 2)}px`,
      } as React.CSSProperties}
    >
      <div className="code-slots__row" data-status={status} data-focused={focused ? '' : undefined}>
        <input
          ref={inputRef}
          className="code-slots__input"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={length}
          value={code}
          aria-label={ariaLabel}
          aria-invalid={status === 'error'}
          disabled={disabled || status === 'success'}
          onChange={onInput}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {slots.map((digit, index) => (
          <motion.span key={`${id}-${index}`} className="code-slots__slot" data-active={focused && active === index ? '' : undefined} data-filled={digit ? '' : undefined}>
            <motion.span className="code-slots__fill" initial={{ scale: 0 }} animate={{ scale: digit ? 1 : 0 }} transition={{ duration: reducedMotion ? 0 : 0.24 }} />
            {digit && <span className="code-slots__digit">{mask ? '•' : digit}</span>}
          </motion.span>
        ))}
        {status === 'success' && (
          <motion.span className="code-slots__wash" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <HugeiconsIcon icon={Tick02Icon} size={Math.round(slotSize * 0.58)} strokeWidth={2.2} />
          </motion.span>
        )}
        {caret && focused && status === 'idle' && code.length < length && <span className="code-slots__caret" style={{ left: `calc(${active} * (var(--cs-size) + var(--cs-gap)) + var(--cs-size) / 2)` }} />}
      </div>
      <span className="code-slots__sr" aria-live="polite">{status === 'success' ? 'Código aceito' : `${code.length} de ${length} dígitos preenchidos`}</span>
    </div>
  );
}
