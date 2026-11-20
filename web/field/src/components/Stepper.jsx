// src/components/Stepper.jsx
// Purpose: Tactile mobile touch stepper input with +/-1 and +/-10 buttons
// Owner: Person B

import React from 'react';

// DEMO ASSUMPTION (client UX only)
export const STEP_SMALL = 1;
// DEMO ASSUMPTION (client UX only)
export const STEP_LARGE = 10;

export default function Stepper({
  id,
  label,
  value,
  onChange,
  unit = null,
  min = 0,
  placeholder = 'Not reported',
  disabled = false,
  isCopied = false,
  error = null,
  helperText = null,
  compact = false,
  reportedValue = null,
}) {
  const numValue = value === null || value === undefined || value === '' ? null : Number(value);

  const applyDelta = (delta) => {
    if (disabled) return;
    const base = numValue === null ? 0 : numValue;
    const next = Math.max(min, base + delta);
    onChange(next);
  };

  const handleInputChange = (e) => {
    const raw = e.target.value;
    if (raw === '') {
      onChange(null);
      return;
    }
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed)) {
      onChange(Math.max(min, parsed));
    }
  };

  return (
    <div className="flex flex-col gap-1 w-full">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-semibold text-on-surface flex items-center gap-1.5">
          <span>{label}</span>
          {isCopied && (
            <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-md font-medium">
              copied
            </span>
          )}
        </label>
        {reportedValue !== null && reportedValue !== undefined && (
          <span className="text-xs text-on-surface-variant font-medium">
            reported: {reportedValue}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {/* Large decrement (-10) */}
        {!compact && (
          <button
            type="button"
            onClick={() => applyDelta(-STEP_LARGE)}
            disabled={disabled || numValue === null || numValue <= min}
            aria-label={`Decrease ${label} by 10`}
            className="min-h-[44px] min-w-[40px] px-2 rounded-xl bg-surface-container text-on-surface font-bold hover:bg-surface-container-high active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-xs cursor-pointer"
          >
            -10
          </button>
        )}

        {/* Small decrement (-1) */}
        <button
          type="button"
          onClick={() => applyDelta(-STEP_SMALL)}
          disabled={disabled || numValue === null || numValue <= min}
          aria-label={`Decrease ${label} by 1`}
          className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-surface-container text-on-surface font-bold hover:bg-surface-container-high active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-base cursor-pointer"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M20 12H4" />
          </svg>
        </button>

        {/* Numeric Input */}
        <input
          id={id}
          type="number"
          inputMode="numeric"
          pattern="[0-9]*"
          min={min}
          value={numValue === null ? '' : numValue}
          onChange={handleInputChange}
          placeholder={placeholder}
          disabled={disabled}
          aria-label={label}
          aria-describedby={helperText ? `${id}-helper` : undefined}
          className={`flex-1 min-h-[44px] text-center font-bold text-lg rounded-xl bg-white px-2 focus:outline-none transition border ${
            error
              ? 'border-error focus:border-error bg-error-container/20'
              : 'border-surface-container-high focus:border-primary-container'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        />

        {/* Small increment (+1) */}
        <button
          type="button"
          onClick={() => applyDelta(STEP_SMALL)}
          disabled={disabled}
          aria-label={`Increase ${label} by 1`}
          className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-primary-container text-white font-bold hover:opacity-90 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-base cursor-pointer"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
          </svg>
        </button>

        {/* Large increment (+10) */}
        {!compact && (
          <button
            type="button"
            onClick={() => applyDelta(STEP_LARGE)}
            disabled={disabled}
            aria-label={`Increase ${label} by 10`}
            className="min-h-[44px] min-w-[40px] px-2 rounded-xl bg-surface-container text-on-surface font-bold hover:bg-surface-container-high active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-xs cursor-pointer"
          >
            +10
          </button>
        )}
      </div>

      {/* Unit and Helper Text */}
      <div className="flex items-center justify-between text-xs text-on-surface-variant px-1 mt-0.5">
        {unit && <span>{unit}</span>}
        {helperText && (
          <span id={`${id}-helper`} className="text-primary-container font-medium ml-auto">
            {helperText}
          </span>
        )}
      </div>

      {/* Inline Error */}
      {error && (
        <span role="alert" className="text-xs text-error font-semibold px-1">
          {error}
        </span>
      )}
    </div>
  );
}
