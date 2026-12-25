import React from 'react';

/**
 * Dr Agri AI - Brand Identity Mark
 * Uses the D-shaped forest-green agricultural leaf emblem on a crisp opaque white canvas.
 */

export const LogoImage = ({ size = 40, className = '', alt = 'Dr Agri AI' }) => {
  const iconSrc = Number(size) >= 160 ? '/icons/icon-512x512.png?v=2' : '/icons/icon-192x192.png?v=2';
  return (
    <img
      src={iconSrc}
      alt={alt}
      width={size}
      height={size}
      decoding="async"
      className={`rounded-xl shrink-0 object-contain bg-white transition-transform duration-200 group-hover:scale-105 ${className}`}
      data-testid="app-logo-image"
    />
  );
};

export const LogoIcon = ({ size = 40, className = '', variant = 'image' }) => {
  if (variant === 'image') {
    return <LogoImage size={size} className={className} />;
  }

  // Vector geometric match of the D-shaped agricultural leaf mark
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`rounded-xl bg-white shrink-0 transition-transform duration-200 group-hover:scale-105 ${className}`}
      aria-label="Dr Agri AI Logo"
      data-testid="app-logo-icon"
    >
      <g id="dr-agri-emblem">
        {/* Clean D-shaped forest green leaf body */}
        <path
          d="M20 12 H52 C77 12 88 29 88 50 C88 71 77 88 52 88 H20 C14 88 12 84 12 78 V22 C12 16 14 12 20 12 Z"
          fill="#026312"
        />
        {/* Left curved white leaf */}
        <path
          d="M21 23 C39 23 51 35 51 54 C46 54 41 51 39 45 C37 40 33 36 28 34 C34 39 39 45 41 53 C28 50 21 39 21 23 Z"
          fill="#FFFFFF"
        />
        {/* Right lime accent leaf */}
        <path
          d="M52 51 C53 38 64 31 76 32 C76 44 68 53 56 54 C54 54 53 53 52 51 Z"
          fill="#8EF500"
        />
        {/* Contour farmland furrow ribbons */}
        <path
          d="M12 69 C28 58 51 52 79 62 C55 57 35 63 14 78 L12 78 Z"
          fill="#FFFFFF"
        />
        <path
          d="M24 88 C39 74 58 67 80 65 C62 70 46 77 35 88 Z"
          fill="#FFFFFF"
        />
      </g>
    </svg>
  );
};

const AppLogo = ({
  size = 40,
  showText = false,
  variant = 'image',
  textClassName = '',
  className = '',
  proBadge = false,
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      <LogoIcon size={size} variant={variant} />
      {showText && (
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`font-black tracking-tight text-gray-900 dark:text-white truncate ${textClassName || 'text-xl'}`}>
            Dr Agri
          </span>
          <span className="px-1.5 py-0.5 rounded-md text-xs font-bold uppercase tracking-wider bg-[#00875A] text-white shadow-2xs shrink-0">
            AI
          </span>
          {proBadge && (
            <span className="px-1.5 py-0.5 rounded-md text-xs font-bold uppercase tracking-wider bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-2xs shrink-0">
              PRO
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default AppLogo;
