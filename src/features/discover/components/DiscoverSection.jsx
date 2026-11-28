import React from 'react';
import { EmptyState } from '@/shared/components/ui/EmptyState';
import { ErrorState } from '@/shared/components/ui/ErrorState';
import { SectionHeader } from '@/shared/components/ui/SectionHeader';
import { EntityGridSkeleton } from './EntityGridSkeleton';

export function DiscoverSection({
  title,
  subtitle,
  action,
  isLoading,
  error,
  onRetry,
  hasItems,
  emptyTitle,
  emptyMessage,
  emptyAction,
  children,
  emptyIcon,
  loadingVariant = 'entity',
}) {
  return (
    <section className="discover-result-section" aria-busy={isLoading}>
      <SectionHeader
        title={title}
        subtitle={!isLoading && !error ? <p className="discover-section-subtitle">{subtitle}</p> : undefined}
        action={action}
        level="h2"
      />
      {error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : isLoading ? (
        <EntityGridSkeleton variant={loadingVariant} />
      ) : hasItems ? (
        children
      ) : (
        <EmptyState
          className="discover-empty-state"
          icon={emptyIcon}
          title={emptyTitle}
          message={emptyMessage}
          action={emptyAction}
        />
      )}
    </section>
  );
}
