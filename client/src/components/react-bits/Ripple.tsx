import React from 'react';

interface RippleProps {
  color?: string;
  numCircles?: number;
  className?: string;
}

/**
 * Concentric compositor-safe CSS ripple rings for active voice capture.
 * Animation only runs inside @media (prefers-reduced-motion: no-preference).
 */
export const Ripple: React.FC<RippleProps> = ({
  color = '#D13B3B',
  numCircles = 3,
  className = '',
}) => {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden rounded-2xl ${className}`}
    >
      {Array.from({ length: numCircles }, (_, i) => (
        <span
          key={i}
          className="ripple-ring absolute rounded-full border-2"
          style={{
            width: `${76 + i * 52}px`,
            height: `${76 + i * 52}px`,
            borderColor: color,
            animationDelay: `${i * 0.55}s`,
          }}
        />
      ))}
    </div>
  );
};
