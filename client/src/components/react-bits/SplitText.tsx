import React from 'react';

interface SplitTextProps {
  text: string;
  className?: string;
  delayMs?: number;
  as?: 'h1' | 'h2' | 'p' | 'span';
}

/**
 * Editorial word-stagger entrance (compositor-only opacity + transform).
 * Preserves literal whitespace between words so screen readers and text selectors
 * read the exact phrase cleanly. Falls back to static under prefers-reduced-motion.
 */
export const SplitText: React.FC<SplitTextProps> = ({
  text,
  className = '',
  delayMs = 45,
  as: Tag = 'h1',
}) => {
  const words = text.split(' ');
  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag className={className}>
      {words.map((word, index) => (
        <React.Fragment key={`${word}-${index}`}>
          <span
            className="inline-block fade-up"
            style={{ animationDelay: `${index * delayMs}ms` }}
          >
            {word}
          </span>
          {index < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </Tag>
  );
};
