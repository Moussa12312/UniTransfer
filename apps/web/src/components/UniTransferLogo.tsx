'use client';

import React, { useId } from 'react';

interface UniTransferLogoProps {
  size?: number;
  className?: string;
}

/**
 * Emblème vectoriel officiel UniTransfer (fidèle à la maquette de référence :
 * globe bleu dégradé + méridiens + flèches orbitales + badge de vérification).
 */
export function UniTransferLogo({
  size = 42,
  className = '',
}: UniTransferLogoProps) {
  const uid = useId().replace(/:/g, '');
  const globeId = `ut-globe-${uid}`;
  const arrowId = `ut-arrow-${uid}`;
  const badgeId = `ut-badge-${uid}`;
  const clipId = `ut-clip-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      role="img"
      aria-label="Logo UniTransfer"
    >
      <defs>
        <radialGradient id={globeId} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="48%" stopColor="#1D64F2" />
          <stop offset="100%" stopColor="#0A2558" />
        </radialGradient>
        <linearGradient id={arrowId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#93C5FD" />
        </linearGradient>
        <linearGradient id={badgeId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#1D64F2" />
        </linearGradient>
        <clipPath id={clipId}>
          <circle cx="30" cy="30" r="21" />
        </clipPath>
      </defs>

      <circle
        cx="30"
        cy="30"
        r="23.5"
        stroke="#60A5FA"
        strokeOpacity="0.38"
        strokeWidth="1.5"
      />
      <circle cx="30" cy="30" r="21" fill={`url(#${globeId})`} />

      <g
        clipPath={`url(#${clipId})`}
        stroke="#E0F2FE"
        strokeOpacity="0.85"
        strokeWidth="1.5"
        fill="none"
      >
        <path d="M8 30 H52" />
        <path d="M11 21 C18 24.5 42 24.5 49 21" />
        <path d="M11 39 C18 35.5 42 35.5 49 39" />
        <path d="M30 8 V52" />
        <ellipse cx="30" cy="30" rx="10.5" ry="21" />
        <ellipse cx="30" cy="30" rx="17" ry="21" strokeOpacity="0.45" />
      </g>

      <ellipse
        cx="22.5"
        cy="18.5"
        rx="8.5"
        ry="4.5"
        transform="rotate(-24 22.5 18.5)"
        fill="#FFFFFF"
        fillOpacity="0.22"
      />

      <path
        d="M12 18.5 C18 8.5 34 5.5 45.5 12"
        stroke={`url(#${arrowId})`}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M43 7.5 L47.2 12.8 L40.8 14.3"
        stroke="#E0F2FE"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <path
        d="M29 53.5 C16.5 53 7.5 43.5 7 31.5"
        stroke={`url(#${arrowId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M3.8 34.8 L6.9 29.8 L10.8 34.4"
        stroke="#E0F2FE"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx="48" cy="48" r="12.5" fill="#0A2558" />
      <circle
        cx="48"
        cy="48"
        r="10.2"
        fill={`url(#${badgeId})`}
        stroke="#E0F2FE"
        strokeWidth="1.3"
      />
      <path
        d="M43.2 48.3 L46.6 51.6 L53.2 44.6"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
