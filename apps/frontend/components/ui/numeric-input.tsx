'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface NumericInputProps
  extends Omit<React.ComponentProps<'input'>, 'type' | 'inputMode' | 'value' | 'defaultValue' | 'onChange'> {
  value?: string | number | null;
  defaultValue?: string | number;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  maxDecimals?: number;
  onValueChange?: (value: string) => void;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
}

/**
 * Sanitizes free-form numeric text input while preserving legitimate decimals (e.g. "0.5")
 * and eliminating sticky leading zeroes (e.g. "05" -> "5", "00" -> "0", "-05" -> "-5").
 */
export function sanitizeNumericText(
  raw: string,
  options: { allowDecimal?: boolean; allowNegative?: boolean; maxDecimals?: number } = {},
): string {
  const { allowDecimal = false, allowNegative = false, maxDecimals } = options;
  if (!raw) return '';

  const isNegative = allowNegative && raw.startsWith('-');
  let body = isNegative ? raw.slice(1) : raw;

  if (allowDecimal) {
    body = body.replace(/[^0-9.]/g, '');
    const firstDot = body.indexOf('.');
    if (firstDot !== -1) {
      const intPart = body.slice(0, firstDot);
      let fracPart = body.slice(firstDot + 1).replace(/\./g, '');
      if (typeof maxDecimals === 'number' && maxDecimals >= 0) {
        fracPart = fracPart.slice(0, maxDecimals);
      }
      const normalizedInt = intPart === '' ? '0' : intPart.replace(/^0+(?=\d)/, '');
      body = `${normalizedInt}.${fracPart}`;
    } else {
      body = body.replace(/^0+(?=\d)/, '');
    }
  } else {
    body = body.replace(/\D/g, '');
    body = body.replace(/^0+(?=\d)/, '');
  }

  return `${isNegative ? '-' : ''}${body}`;
}

function formatExternalValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isNaN(value) ? '' : String(value);
  }
  return value;
}

const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  (
    {
      className,
      value,
      defaultValue,
      allowDecimal = false,
      allowNegative = false,
      maxDecimals,
      onValueChange,
      onChange,
      onBlur,
      ...props
    },
    ref,
  ) => {
    const isControlled = value !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(() =>
      formatExternalValue(defaultValue),
    );
    const displayValue = isControlled ? formatExternalValue(value) : uncontrolledValue;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const sanitized = sanitizeNumericText(e.target.value, {
        allowDecimal,
        allowNegative,
        maxDecimals,
      });

      if (e.target.value !== sanitized) {
        e.target.value = sanitized;
      }

      if (!isControlled) {
        setUncontrolledValue(sanitized);
      }

      onValueChange?.(sanitized);
      onChange?.(e);
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      let current = e.target.value;
      if (allowDecimal && current.endsWith('.')) {
        current = current.slice(0, -1);
      }
      if (current === '-') {
        current = '';
      }
      if (current !== e.target.value) {
        e.target.value = current;
        if (!isControlled) {
          setUncontrolledValue(current);
        }
        onValueChange?.(current);
        onChange?.({
          ...e,
          target: e.target,
          currentTarget: e.currentTarget,
        } as unknown as React.ChangeEvent<HTMLInputElement>);
      }
      onBlur?.(e);
    };

    return (
      <Input
        ref={ref}
        type="text"
        inputMode={allowDecimal ? 'decimal' : 'numeric'}
        autoComplete={props.autoComplete ?? 'off'}
        className={cn('numeric', className)}
        value={displayValue}
        onChange={handleChange}
        onBlur={handleBlur}
        {...props}
      />
    );
  },
);
NumericInput.displayName = 'NumericInput';

export { NumericInput };
