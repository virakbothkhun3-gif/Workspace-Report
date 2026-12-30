/*
 * From Uiverse.io by FH638 - https://uiverse.io/FH638/fuzzy-cow-8
 * MIT License, Copyright (c) HetPatel69 (Het), FH638
 */
import { KeyboardEvent, ReactNode, useRef } from 'react';

export interface UiverseRadioOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  count?: number;
}

interface UiverseRadioMenuProps<T extends string = string> {
  ariaLabel: string;
  options: Array<UiverseRadioOption<T>>;
  value: T;
  onChange: (nextValue: T) => void;
  className?: string;
}

export function UiverseRadioMenu<T extends string = string>({
  ariaLabel,
  options,
  value,
  onChange,
  className = '',
}: UiverseRadioMenuProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (options.length === 0) return;

    let nextIndex = -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (index + 1) % options.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + options.length) % options.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = options.length - 1;
    }

    if (nextIndex !== -1) {
      event.preventDefault();
      const target = options[nextIndex];
      onChange(target.value);
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`uiverse-radio-menu ${className}`.trim()}
    >
      {options.map((option, index) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            data-active={isActive ? 'true' : 'false'}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className="uiverse-radio-value"
          >
            {option.icon && (
              <span className="uiverse-radio-value-icon" aria-hidden="true">
                {option.icon}
              </span>
            )}
            <span className="uiverse-radio-value-label">{option.label}</span>
            {typeof option.count === 'number' && (
              <span className="uiverse-radio-value-count">{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
