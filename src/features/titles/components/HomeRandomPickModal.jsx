import React, { useLayoutEffect, useRef } from 'react';
import { Dices, Loader2, X } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { TitleCard } from '@/shared/components/ui/Card';
import { EmptyState } from '@/shared/components/ui/EmptyState';

export function HomeRandomPickModal({
  isOpen,
  isLoading,
  randomPick,
  onClose,
  onPickAgain,
  t,
}) {
  const dialogRef = useRef(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen) dialog.showModal();
    else dialog.close();
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      className="random-modal-overlay"
      aria-labelledby="home-random-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="random-modal">
        <div className="random-modal-header">
          <h2 id="home-random-title">{t('home.randomTitle')}</h2>
          <button type="button" className="finder-close" aria-label={t('home.closeRandom')} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {isLoading ? (
          <div className="random-modal-loading">
            <div className="random-modal-skeleton"></div>
          </div>
        ) : randomPick ? (
          <div className="random-modal-card">
            <TitleCard title={randomPick} hideActions />
          </div>
        ) : (
          <EmptyState
            className="empty-state random-modal-empty"
            title={t('home.noRandomTitle')}
            message={t('home.tryRandomAgain')}
          />
        )}

        <div className="random-modal-actions">
          <Button
            type="button"
            size="lg"
            variant="secondary"
            onClick={onPickAgain}
            disabled={isLoading}
            icon={isLoading ? <Loader2 size={18} className="animate-spin" /> : <Dices size={18} />}
            className={`random-modal-button ${isLoading ? 'spinning-icon' : ''}`}
          >
            {isLoading ? t('home.picking') : t('home.pickAgain')}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
