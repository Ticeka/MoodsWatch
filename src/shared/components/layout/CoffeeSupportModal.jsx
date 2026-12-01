import React, { useLayoutEffect, useRef } from 'react';
import { Coffee, QrCode, X } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { DEFAULT_SUPPORT_CONFIG, SUPPORT_STRIPE_COFFEE_URL } from '@/shared/config/support';

export function CoffeeSupportModal({
  pick,
  open,
  onClose,
  onSupport,
  onPromptPay,
  config = DEFAULT_SUPPORT_CONFIG,
  donateEnabled = false,
  dismissToday = false,
  onDismissTodayChange,
}) {
  const dialogRef = useRef(null);
  const hasStripeLink = Boolean(SUPPORT_STRIPE_COFFEE_URL);
  const hasPaymentOption = hasStripeLink || donateEnabled;
  const kicker = pick(config.kickerTh, config.kickerEn);
  const description = pick(config.bodyTh, config.bodyEn);
  const defaultDescription = pick(DEFAULT_SUPPORT_CONFIG.bodyTh, DEFAULT_SUPPORT_CONFIG.bodyEn);
  const unavailable = pick('ยังไม่มีช่องทางสนับสนุนในตอนนี้', 'Support options are currently unavailable.');
  const showDescription = hasPaymentOption || description !== defaultDescription;

  useLayoutEffect(() => {
    if (!open) {
      return undefined;
    }

    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';

    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="coffee-support-modal"
      aria-labelledby="coffee-support-title"
      aria-describedby="coffee-support-desc"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button
        type="button"
        className="coffee-support-close"
        onClick={onClose}
        aria-label={pick('ปิดหน้าต่างสนับสนุน', 'Close support prompt')}
      >
        <X size={20} aria-hidden="true" />
      </button>

      <div className="coffee-support-content">
        <div className="coffee-support-heading">
          <span className="coffee-support-icon" aria-hidden="true"><Coffee size={24} /></span>
          <div>
            {kicker && <p className="coffee-support-kicker">{kicker}</p>}
            <h2 id="coffee-support-title">{pick(config.titleTh, config.titleEn)}</h2>
          </div>
        </div>
        <p id="coffee-support-desc" className="coffee-support-description">{showDescription ? description : unavailable}</p>

        {hasPaymentOption && (
          <div className="coffee-support-actions">
            {hasStripeLink && (
              <Button type="button" onClick={onSupport} icon={<Coffee size={17} />}>
                {pick(config.primaryCtaTh, config.primaryCtaEn)}
              </Button>
            )}
            {donateEnabled && (
              <Button type="button" variant={hasStripeLink ? 'secondary' : 'primary'} onClick={onPromptPay} icon={<QrCode size={17} />}>
                {pick('โดเนทผ่าน PromptPay', 'Donate via PromptPay')}
              </Button>
            )}
          </div>
        )}
        {!hasPaymentOption && showDescription && <p className="coffee-support-note">{unavailable}</p>}

        <div className="coffee-support-footer">
          <label className="coffee-support-dismiss-today">
            <input
              type="checkbox"
              checked={dismissToday}
              onChange={(e) => onDismissTodayChange?.(e.target.checked)}
            />
            <span>{pick('ไม่แสดงอีกในวันนี้', "Don't show again today")}</span>
          </label>
          <Button type="button" variant="ghost" className="coffee-support-secondary" onClick={onClose}>
            {pick(config.secondaryCtaTh, config.secondaryCtaEn)}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
