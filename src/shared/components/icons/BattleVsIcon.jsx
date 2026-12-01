import React from 'react';

export function BattleVsIcon({ size = 20, className = '', title, ...props }) {
  const labelId = title ? `battle-vs-icon-${String(size).replace(/[^a-zA-Z0-9_-]/g, '')}` : undefined;

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={title ? 'img' : 'presentation'}
      aria-hidden={title ? undefined : 'true'}
      aria-labelledby={labelId}
      {...props}
    >
      {title ? <title id={labelId}>{title}</title> : null}
      <path
        d="M3.8 7.2L7.3 17.2L10.8 7.2"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.8 7.8C19.1 7.25 18.25 6.95 17.35 6.95C15.8 6.95 14.8 7.75 14.8 8.95C14.8 10.05 15.65 10.6 17.15 11.05C18.55 11.45 19.2 11.95 19.2 13.05C19.2 14.25 18.1 15.15 16.55 15.15C15.65 15.15 14.75 14.85 13.95 14.3"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M13.6 4.6L10.6 19.4"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        opacity="0.55"
      />
    </svg>
  );
}
