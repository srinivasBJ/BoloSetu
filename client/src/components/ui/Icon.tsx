import React from 'react';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';

interface IconProps {
  icon: IconSvgElement;
  className?: string;
  size?: number;
  strokeWidth?: number;
}

export const Icon: React.FC<IconProps> = ({
  icon,
  className = 'h-4 w-4',
  size,
  strokeWidth = 1.65,
}) => {
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      strokeWidth={strokeWidth}
      color="currentColor"
      className={className}
    />
  );
};
