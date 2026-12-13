import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}

export function ToggleSwitch({ checked, onChange, ariaLabel, disabled = false }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`app-no-drag relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-colors duration-200 focus-visible:outline-2 ${
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      } ${
        checked
          ? 'bg-[var(--lime-active-nav)] border-[var(--lime-border-strong)]'
          : 'bg-[var(--lime-tan)] border-[var(--lime-border)]'
      }`}
    >
      <span
        className={`inline-block size-[16px] rounded-full bg-[#1a1a17] dark:bg-[#161614] shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
        } ${!checked ? 'bg-white dark:bg-[#b8b8aa]' : ''}`}
      />
    </button>
  );
}
