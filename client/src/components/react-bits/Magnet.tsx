import React, { useRef } from 'react';

interface MagnetProps {
  children: React.ReactNode;
  className?: string;
  strength?: number;
  disabled?: boolean;
}

/**
 * Magnetic hover pull (compositor transform), respecting prefers-reduced-motion.
 */
export const Magnet: React.FC<MagnetProps> = ({
  children,
  className = '',
  strength = 0.25,
  disabled = false,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  const shouldDisable = () =>
    disabled ||
    strength === 0 ||
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldDisable()) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) * strength;
    const dy = (e.clientY - cy) * strength;
    el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  };

  const handleLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = 'translate3d(0, 0, 0)';
  };

  const handleEnter = () => {
    if (shouldDisable()) return;
    const el = ref.current;
    if (el) {
      el.style.transition = 'transform 0.08s linear';
    }
  };

  return (
    <div
      ref={ref}
      className={className}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      onMouseEnter={handleEnter}
    >
      {children}
    </div>
  );
};
