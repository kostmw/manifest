import { useState, type ChangeEvent } from 'react';

/**
 * An on/off switch: the knob springs across and stretches as it goes, and a ring pulses out when
 * it turns on (index.css's `.switch` rules). Underneath is a real checkbox with iOS's `switch`
 * attribute, invisible over the drawing, so labels, keyboards, screen readers and the iPhone's
 * haptic tick all work as they did.
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** For a switch with no visible label around it. */
  label?: string;
  disabled?: boolean;
}) {
  // No ring or stretch on first draw: only after a tap.
  const [touched, setTouched] = useState(false);
  return (
    <span className={`switch ${touched ? 'touched' : ''}`}>
      <input
        type="checkbox"
        ref={(element) => element?.setAttribute('switch', '')}
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          setTouched(true);
          onChange(event.target.checked);
        }}
      />
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
    </span>
  );
}
