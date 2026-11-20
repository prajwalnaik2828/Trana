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
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-semibold text-gray-800 flex items-center gap-1.5">
          <span>{label}</span>
          {isCopied && (
            <span className="text-[10px] px-1.5 py-0.2 bg-blue-50 text-blue-700 border border-blue-200 rounded font-normal">
              copied
            </span>
          )}
        </label>
      </div>

      <div className="flex items-center gap-1.5">
        {/* Large decrement (-10) */}
        <button
          type="button"
          onClick={() => applyDelta(-STEP_LARGE)}
          disabled={disabled || numValue === null || numValue <= min}
          aria-label={`Decrease ${label} by 10`}
          className="min-h-[48px] min-w-[48px] px-2 rounded-lg bg-gray-200 text-gray-800 font-bold hover:bg-gray-300 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-xs"
        >
          -10
        </button>

        {/* Small decrement (-1) */}
        <button
          type="button"
          onClick={() => applyDelta(-STEP_SMALL)}
          disabled={disabled || numValue === null || numValue <= min}
          aria-label={`Decrease ${label} by 1`}
          className="min-h-[48px] min-w-[48px] px-3 rounded-lg bg-gray-200 text-gray-800 font-bold hover:bg-gray-300 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-base"
        >
          -1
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
          className={`flex-1 min-h-[48px] text-center font-mono text-lg font-bold border-2 rounded-lg bg-white px-2 focus:outline-none transition ${
            error
              ? 'border-rose-500 focus:border-rose-600 bg-rose-50'
              : 'border-gray-300 focus:border-sky-600'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        />

        {/* Small increment (+1) */}
        <button
          type="button"
          onClick={() => applyDelta(STEP_SMALL)}
          disabled={disabled}
          aria-label={`Increase ${label} by 1`}
          className="min-h-[48px] min-w-[48px] px-3 rounded-lg bg-sky-100 text-sky-900 font-bold hover:bg-sky-200 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-base"
        >
          +1
        </button>

        {/* Large increment (+10) */}
        <button
          type="button"
          onClick={() => applyDelta(STEP_LARGE)}
          disabled={disabled}
          aria-label={`Increase ${label} by 10`}
          className="min-h-[48px] min-w-[48px] px-2 rounded-lg bg-sky-100 text-sky-900 font-bold hover:bg-sky-200 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center text-xs"
        >
          +10
        </button>
      </div>

      {/* Unit and Helper Text */}
      <div className="flex items-center justify-between text-xs text-gray-500 px-1">
        {unit && <span>{unit}</span>}
        {helperText && (
          <span id={`${id}-helper`} className="text-sky-800 font-medium ml-auto">
            {helperText}
          </span>
        )}
      </div>

      {/* Inline Error */}
      {error && (
        <span role="alert" className="text-xs text-rose-700 font-semibold px-1">
          {error}
        </span>
      )}
    </div>
  );
}
