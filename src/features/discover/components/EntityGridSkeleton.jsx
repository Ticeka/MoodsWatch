import React from 'react';

export function EntityGridSkeleton({ variant = 'entity' }) {
  const isTitleGrid = variant === 'titles';
  return (
    <div className={isTitleGrid ? 'dv2-title-grid' : 'dv2-entity-grid'} aria-hidden="true">
      {Array.from({ length: isTitleGrid ? 6 : 3 }).map((_, index) => (
        <div key={index} className={isTitleGrid ? 'dv2-title-skeleton' : 'dv2-entity-skeleton'} />
      ))}
    </div>
  );
}
