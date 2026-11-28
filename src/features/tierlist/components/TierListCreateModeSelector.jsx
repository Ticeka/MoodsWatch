import React, { useState } from 'react';
import { ArrowDown, Captions, Check, Film, Music2, Tv, Users } from 'lucide-react';
import { ENTITY_TYPE_OPTIONS } from '@/features/tierlist/constants';
import { getEntityTypeLabel } from '@/features/tierlist/lib/tierlistLabels';
import { CHARACTER_ENTITY_TYPE, TEXT_ENTITY_TYPE, THEME_SONG_ENTITY_TYPE, TITLE_ENTITY_TYPE, YOUTUBE_ENTITY_TYPE } from '@/shared/lib/catalogEntities';

const icons = {
  [TITLE_ENTITY_TYPE]: Tv,
  [CHARACTER_ENTITY_TYPE]: Users,
  [THEME_SONG_ENTITY_TYPE]: Music2,
  [YOUTUBE_ENTITY_TYPE]: Film,
  [TEXT_ENTITY_TYPE]: Captions,
};

export function TierListCreateModeSelector({
  entityType,
  hasSelection,
  isBusy,
  modeSummary,
  onSelectEntityType,
  pick,
}) {
  const [pendingMode, setPendingMode] = useState(null);

  function selectMode(nextMode) {
    setPendingMode(null);
    onSelectEntityType(nextMode);
  }

  return (
    <section className="container tierlist-create-stage" id="tierlist-create-source" aria-labelledby="tierlist-create-source-heading" tabIndex={-1}>
      <h2 id="tierlist-create-source-heading">{pick('เลือกแหล่งรายการ', 'Choose a source')}</h2>
      <div className="tierlist-create-mode-row" role="group" aria-labelledby="tierlist-create-source-heading">
        {ENTITY_TYPE_OPTIONS.map((option) => {
          const active = option.value === entityType;
          const Icon = icons[option.value];
          return (
            <button
              key={option.value}
              type="button"
              className={`tierlist-create-mode-card${active ? ' is-active' : ''}`}
              onClick={() => {
                if (active) setPendingMode(null);
                else if (hasSelection) setPendingMode(option.value);
                else selectMode(option.value);
              }}
              aria-pressed={active}
              disabled={isBusy}
            >
              <Icon size={19} aria-hidden="true" />
              <strong>{getEntityTypeLabel(option.value, pick)}</strong>
              {active && <Check className="tierlist-create-mode-check" size={15} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {pendingMode && hasSelection ? (
        <div className="tierlist-create-mode-confirm">
          <p role="status">
            {pick(
              `เปลี่ยนเป็น${getEntityTypeLabel(pendingMode, pick)}หรือไม่? รายการที่เลือกไว้จะถูกล้าง`,
              `Switch to ${getEntityTypeLabel(pendingMode, pick)}? This clears the current selection.`,
            )}
          </p>
          <button type="button" className="btn btn-sm btn-outline" disabled={isBusy} onClick={() => selectMode(pendingMode)}>
            {pick('เปลี่ยนแหล่งรายการ', 'Switch source')}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPendingMode(null)}>
            {pick('ยกเลิก', 'Cancel')}
          </button>
        </div>
      ) : null}
      <div className="tierlist-create-stage-links">
        <p role="status">{modeSummary.description}</p>
        <a href="#tierlist-create-items">
          {pick('ไปเพิ่มรายการ', 'Add items')} <ArrowDown size={16} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
