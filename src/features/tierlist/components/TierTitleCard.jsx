import React, { useRef } from 'react';
import { Play } from 'lucide-react';
import { getDisplayName } from '@/features/tierlist/lib/tierlistLabels';
import { TierListArtworkImage as ArtworkImage } from '@/features/tierlist/components/TierListArtworkImage';
import {
  isCharacterEntity,
  isTextEntity,
  isThemeSongEntity,
  isYoutubeEntity,
} from '@/shared/lib/catalogEntities';

export function TierTitleCard({
  title,
  pick,
  fromRowId = '',
  fromIndex = null,
  eager = false,
  isDragging = false,
  onPointerDragStart = null,
  onPreviewSong = null,
  onOpenDetail = null,
  onSelect = null,
  isSelected = false,
}) {
  const pointerSessionRef = useRef(null);
  const suppressClickRef = useRef(false);
  const isSong = isThemeSongEntity(title) || isYoutubeEntity(title);
  const isCharacter = isCharacterEntity(title);
  const isText = isTextEntity(title);
  const artworkType = isSong ? 'song' : isCharacter ? 'character' : isText ? 'text' : 'title';
  const canPreviewSong = isSong && title?.video_url && typeof onPreviewSong === 'function';
  const canOpenDetail = typeof onOpenDetail === 'function';
  const titleName = getDisplayName(title);
  const entityChip = isText
    ? pick('ข้อความ', 'Text')
    : isCharacter ? pick('ตัวละคร', 'Character') : pick('เรื่อง', 'Title');
  const cardTitle = canOpenDetail
    ? `${titleName}\n${pick('ดับเบิลคลิกเพื่อดูรายละเอียด', 'Double-click to open details')}`
    : titleName;
  const playbackLabel = pick(`เล่น ${titleName}`, `Play ${titleName}`);

  return (
    <article
      className={`tiermaker-tile${isDragging ? ' is-dragging-origin' : ''}${canOpenDetail ? ' can-open-detail' : ''}${isSelected ? ' is-selected' : ''}`}
      title={cardTitle}
      data-tier-tile="true"
      data-artwork-type={artworkType}
      data-tile-size={title?.textTileSize != null ? String(title.textTileSize) : undefined}
      onPointerDown={(event) => {
        suppressClickRef.current = false;
        if (event.button !== 0 || !onPointerDragStart) {
          return;
        }
        pointerSessionRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          hasStartedDrag: false,
        };
      }}
      onPointerMove={(event) => {
        const session = pointerSessionRef.current;
        if (!session || session.pointerId !== event.pointerId || session.hasStartedDrag) {
          return;
        }

        const deltaX = event.clientX - session.startX;
        const deltaY = event.clientY - session.startY;
        const distance = Math.hypot(deltaX, deltaY);

        if (distance < 6) {
          return;
        }

        session.hasStartedDrag = true;
        suppressClickRef.current = true;
        event.preventDefault();
        onPointerDragStart(event, {
          titleId: Number(title.id),
          fromRowId,
          fromIndex,
        });
      }}
      onPointerUp={(event) => {
        const session = pointerSessionRef.current;
        if (!session || session.pointerId !== event.pointerId) {
          return;
        }
        pointerSessionRef.current = null;
      }}
      onPointerCancel={(event) => {
        const session = pointerSessionRef.current;
        if (!session || session.pointerId !== event.pointerId) {
          return;
        }
        pointerSessionRef.current = null;
      }}
      onClick={(event) => {
        if (event.detail < 2 || !canOpenDetail || suppressClickRef.current) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onOpenDetail(title);
      }}
    >
      <div className={`tierlist-item-thumb${isSong ? ' is-song' : ''}`}>
        <ArtworkImage entity={title} alt={onSelect || isSong ? '' : titleName} loading={eager ? 'eager' : 'lazy'} />
        {onSelect && (
          <button
            type="button"
            className="tiermaker-tile-select"
            aria-label={titleName}
            aria-pressed={isSelected}
            onClick={(event) => {
              if ((event.detail === 0 || !suppressClickRef.current) && event.detail < 2) {
                onSelect(title, event.detail === 0);
              }
            }}
          />
        )}
        {!isSong && <span className="tiermaker-entity-chip">{entityChip}</span>}
        {title?.is_adult ? <span className="tiermaker-age-chip">18+</span> : null}
        {isSong ? (
          <>
            <span className="tier-song-badge">{title.role || title.theme_label}</span>
            {canPreviewSong ? (
              <button
                type="button"
                className="tiermaker-song-play"
                aria-label={playbackLabel}
                title={playbackLabel}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onPreviewSong(title);
                }}
              >
                <Play size={14} />
              </button>
            ) : null}
            <div className="tiermaker-song-meta">
              <strong>{title.song_title || titleName}</strong>
              <span>{title.artist_name || title.sourceTitleName || pick('เพลงประกอบ', 'Theme song')}</span>
            </div>
          </>
        ) : null}
      </div>
    </article>
  );
}
