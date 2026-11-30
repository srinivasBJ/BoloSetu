import React from 'react';

interface ShinyTextProps {
  text: string;
  className?: string;
}

/**
 * Subtle editorial ink-to-royal sheen for the brand wordmark on #FDFCF2 cream.
 * Animation rules live in index.css behind reduced-motion and forced-colors guards.
 */
export const ShinyText: React.FC<ShinyTextProps> = ({ text, className = '' }) => {
  return <span className={`bolsetu-shiny font-bold tracking-tight ${className}`}>{text}</span>;
};
