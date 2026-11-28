import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Download,
  GripVertical,
  Layers,
  Monitor,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { TierListArtworkImage as ArtworkImage } from '@/features/tierlist/components/TierListArtworkImage';
import { TierTitleCard } from '@/features/tierlist/components/TierTitleCard';
import { TIER_COLORS } from '@/features/tierlist/constants';
import {
  addTierRow,
  findTierList,
  moveTitle,
  moveTierRow,
  removeTierRow,
  saveTierList,
} from '@/features/tierlist/lib/tierlistStore';
import {
  getDisplayName,
  getThemeSongSummary,
} from '@/features/tierlist/lib/tierlistLabels';
import { Button } from '@/shared/components/ui/Button';
import { ThemeSongModal } from '@/shared/components/ui/ThemeSongModal';
import { BRAND_NAME } from '@/shared/config/brand';
import {
  THEME_SONG_ENTITY_TYPE,
  YOUTUBE_ENTITY_TYPE,
  isCharacterEntity,
  isThemeSongEntity,
  normalizeCatalogEntityType,
} from '@/shared/lib/catalogEntities';
import { getTitleArtwork } from '@/shared/lib/titleArtwork';
import { buildTitlePersonRouteId, buildTitleRouteSlug } from '@/features/titles/lib/titlePeople';
import '../styles/TierListEditor.css';

const EXPORT_TILE_W = 90;
const EXPORT_TILE_H = 120;
const EXPORT_LABEL_W = 100;
const EXPORT_HEADER_H = 44;
const EXPORT_GAP = 1;

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
}

function resolveExportImageUrl(src) {
  if (import.meta.env.DEV && src.startsWith('https://s4.anilist.co/')) {
    return src.replace('https://s4.anilist.co/', '/anilist-img/');
  }
  return src;
}

function loadImageForCanvas(src) {
  const url = resolveExportImageUrl(src);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawCoverImage(ctx, img, x, y, w, h) {
  if (!img?.naturalWidth || !img?.naturalHeight) return;
  const imgAspect = img.naturalWidth / img.naturalHeight;
  const boxAspect = w / h;
  let sx, sy, sw, sh;
  if (imgAspect > boxAspect) {
    sh = img.naturalHeight;
    sw = sh * boxAspect;
    sx = (img.naturalWidth - sw) / 2;
    sy = 0;
  } else {
    sw = img.naturalWidth;
    sh = sw / boxAspect;
    sx = 0;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, Math.round(sx), Math.round(sy), Math.round(sw), Math.round(sh), x, y, w, h);
}

export function TierListEditor({ tierList, setTierList, titleById, query, setQuery, pick, readOnly = false, savingBlocked = false, onSavingChange }) {
  const { user } = useAuth();
  const [saveState, setSaveState] = useState('idle');
  const [saveMessage, setSaveMessage] = useState('');
  const [isSavingRanking, setIsSavingRanking] = useState(false);
  const isSaving = isSavingRanking || savingBlocked;
  const [highlightPool, setHighlightPool] = useState(false);
  const [isPoolPinned, setIsPoolPinned] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isPresentationMode, setIsPresentationMode] = useState(false);
  const [selectedTitleId, setSelectedTitleId] = useState(null);
  const [moveDestination, setMoveDestination] = useState('');
  const [moveAnnouncement, setMoveAnnouncement] = useState('');
  const [dragState, setDragState] = useState(null);
  const [dragTarget, setDragTarget] = useState(null);
  const [rowDragState, setRowDragState] = useState(null);
  const [rowDragTarget, setRowDragTarget] = useState(null);
  const [activeSong, setActiveSong] = useState(null);
  const [isSongModalOpen, setIsSongModalOpen] = useState(false);
  const boardRef = useRef(null);
  const destinationRef = useRef(null);
  const presentationExitRef = useRef(null);
  const presentationTriggerRef = useRef(null);
  const dragStateRef = useRef(null);
  const rowDragStateRef = useRef(null);
  const sampleEntity = titleById.values().next().value;
  const normalizedEntityType = normalizeCatalogEntityType(tierList?.entityType);
  const isSongTierList = normalizedEntityType === THEME_SONG_ENTITY_TYPE
    || normalizedEntityType === YOUTUBE_ENTITY_TYPE
    || isThemeSongEntity(sampleEntity);
  const normalizedPoolQuery = useMemo(() => String(query || '').trim().toLowerCase(), [query]);
  const rankedCount = tierList.rows.reduce((count, row) => count + row.titleIds.length, 0);
  const totalCount = rankedCount + tierList.poolTitleIds.length;
  const selectedEntity = !readOnly && titleById.get(selectedTitleId);
  const selectedRow = selectedEntity ? tierList.rows.find((row) => row.titleIds.includes(selectedTitleId)) : null;
  const selectedInPool = selectedEntity && tierList.poolTitleIds.includes(selectedTitleId);
  const activeSelection = selectedRow || selectedInPool ? selectedEntity : null;
  const poolLabel = isSongTierList ? pick('เพลงที่ยังไม่จัดอันดับ', 'Unranked songs') : pick('รายการที่ยังไม่จัดอันดับ', 'Unranked items');

  useEffect(() => {
    if (!isPresentationMode) return undefined;
    const trigger = presentationTriggerRef.current;
    presentationExitRef.current?.focus();
    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsPresentationMode(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleEscape);
      trigger?.focus();
    };
  }, [isPresentationMode]);

  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  useEffect(() => {
    rowDragStateRef.current = rowDragState;
  }, [rowDragState]);

  useEffect(() => {
    if (!isSongTierList) {
      setActiveSong(null);
      setIsSongModalOpen(false);
      return;
    }

    const activeSongId = Number(activeSong?.id);
    if (activeSongId && titleById.has(activeSongId)) {
      return;
    }

    const firstSongId = [...tierList.rows.flatMap((row) => row.titleIds), ...tierList.poolTitleIds]
      .map(Number)
      .find((id) => titleById.has(id));

    setActiveSong(firstSongId ? titleById.get(firstSongId) : null);
  }, [activeSong?.id, isSongTierList, tierList.poolTitleIds, tierList.rows, titleById]);

  const beginPointerDrag = (event, payload) => {
    if (readOnly || isSaving) {
      return;
    }
    const tile = event.currentTarget;
    const rect = tile.getBoundingClientRect();

    event.preventDefault();

    setSelectedTitleId(null);
    setDragState({
      ...payload,
      x: event.clientX,
      y: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    });
    setDragTarget(null);
    setHighlightPool(false);
  };

  const beginRowPointerDrag = (event, payload) => {
    if (readOnly || isSaving) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    setRowDragState({
      ...payload,
      y: event.clientY,
    });
    setRowDragTarget(payload.index);
  };

  const autoScrollDuringDrag = useEffectEvent((clientY, eventTarget = null) => {
    const viewportEdge = 88;
    const poolRail = eventTarget instanceof HTMLElement ? eventTarget.closest('.tiermaker-pool-rail') : null;

    if (poolRail instanceof HTMLElement) {
      const railRect = poolRail.getBoundingClientRect();
      if (clientY < railRect.top + 56) {
        poolRail.scrollTop -= 18;
      } else if (clientY > railRect.bottom - 56) {
        poolRail.scrollTop += 18;
      }
      return;
    }

    if (clientY < viewportEdge) {
      window.scrollBy({ top: -18, behavior: 'instant' });
    } else if (clientY > window.innerHeight - viewportEdge) {
      window.scrollBy({ top: 18, behavior: 'instant' });
    }
  });

  const resolveInsertIndex = (dropzone, clientX, clientY) => {
    const tiles = Array.from(dropzone.querySelectorAll('.tiermaker-tile[data-tier-tile="true"]'))
      .map((tile, index) => ({ index, rect: tile.getBoundingClientRect() }));

    if (tiles.length === 0) {
      return 0;
    }

    const VISUAL_ROW_TOLERANCE = 10;
    const visualRows = [];

    tiles.forEach((tile) => {
      const existingRow = visualRows.find((row) => Math.abs(row.top - tile.rect.top) <= VISUAL_ROW_TOLERANCE);
      if (existingRow) {
        existingRow.tiles.push(tile);
        existingRow.top = Math.min(existingRow.top, tile.rect.top);
        existingRow.bottom = Math.max(existingRow.bottom, tile.rect.bottom);
      } else {
        visualRows.push({
          top: tile.rect.top,
          bottom: tile.rect.bottom,
          tiles: [tile],
        });
      }
    });

    visualRows.sort((left, right) => left.top - right.top);
    visualRows.forEach((row) => {
      row.tiles.sort((left, right) => left.rect.left - right.rect.left);
    });

    const dropzoneRect = dropzone.getBoundingClientRect();
    const normalizedY = Number.isFinite(clientY) ? clientY : dropzoneRect.top;
    const clampedY = Math.max(dropzoneRect.top, Math.min(dropzoneRect.bottom, normalizedY));

    let targetVisualRow = visualRows[visualRows.length - 1];
    for (const row of visualRows) {
      if (clampedY <= row.bottom) {
        targetVisualRow = row;
        break;
      }
    }

    for (const tile of targetVisualRow.tiles) {
      if (clientX < tile.rect.left + tile.rect.width / 2) {
        return tile.index;
      }
    }

    const lastTileInRow = targetVisualRow.tiles[targetVisualRow.tiles.length - 1];
    if (targetVisualRow === visualRows[visualRows.length - 1]) {
      return tiles.length;
    }

    return lastTileInRow.index + 1;
  };

  const resolveDragTarget = useEffectEvent((clientX, clientY) => {
    const board = boardRef.current;
    if (board instanceof HTMLElement) {
      const rows = Array.from(board.querySelectorAll('.tiermaker-row[data-row-id]'));
      for (const row of rows) {
        if (!(row instanceof HTMLElement)) {
          continue;
        }

        const rect = row.getBoundingClientRect();
        if (clientY < rect.top || clientY > rect.bottom) {
          continue;
        }

        const rowId = row.dataset.rowId || '';
        const dropzone = row.querySelector('.tiermaker-dropzone');
        return {
          type: 'row',
          rowId,
          insertIndex: dropzone instanceof HTMLElement ? resolveInsertIndex(dropzone, clientX, clientY) : null,
        };
      }
    }

    const pool = document.querySelector('.tiermaker-pool[data-drop-pool="true"], .tiermaker-pool-rail');
    if (pool instanceof HTMLElement) {
      const poolRect = pool.getBoundingClientRect();
      if (
        clientX >= poolRect.left
        && clientX <= poolRect.right
        && clientY >= poolRect.top
        && clientY <= poolRect.bottom
      ) {
        return { type: 'pool' };
      }
    }

    const hovered = document.elementFromPoint(clientX, clientY);
    if (hovered instanceof HTMLElement) {
      const fallbackPool = hovered.closest('.tiermaker-pool[data-drop-pool="true"], .tiermaker-pool-rail');
      if (fallbackPool instanceof HTMLElement) {
        return { type: 'pool' };
      }
    }

    if (
      board instanceof HTMLElement
      && clientX >= board.getBoundingClientRect().left
      && clientX <= board.getBoundingClientRect().right
    ) {
      const rows = Array.from(board.querySelectorAll('.tiermaker-row[data-row-id]'));
      if (rows.length > 0) {
        const lastRow = rows[rows.length - 1];
        if (lastRow instanceof HTMLElement) {
          const lastRect = lastRow.getBoundingClientRect();
          if (clientY > lastRect.bottom) {
            const rowId = lastRow.dataset.rowId || '';
            const dropzone = lastRow.querySelector('.tiermaker-dropzone');
            return {
              type: 'row',
              rowId,
              insertIndex: dropzone instanceof HTMLElement ? resolveInsertIndex(dropzone, clientX, clientY) : null,
            };
          }
        }
      }
    }

    return null;
  });

  const resolveRowDragTarget = useEffectEvent((clientY) => {
    const board = boardRef.current;
    if (!(board instanceof HTMLElement)) {
      return null;
    }

    const rows = Array.from(board.querySelectorAll('.tiermaker-row[data-row-id]'));
    if (rows.length === 0) {
      return null;
    }

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (!(row instanceof HTMLElement)) {
        continue;
      }
      const rect = row.getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      if (clientY < midpoint) {
        return index;
      }
    }

    return rows.length;
  });

  useEffect(() => {
    if (!dragState) {
      return undefined;
    }

    const handlePointerMove = (event) => {
      event.preventDefault();
      autoScrollDuringDrag(event.clientY, event.target);
      setDragState((current) => (
        current
          ? {
            ...current,
            x: event.clientX,
            y: event.clientY,
          }
          : current
      ));
      setDragTarget(resolveDragTarget(event.clientX, event.clientY));
    };

    const finishDrag = (event) => {
      const current = dragStateRef.current;
      const target = resolveDragTarget(event.clientX, event.clientY);

      if (current && !readOnly && target?.type === 'row' && target.rowId) {
        setTierList((existing) => moveTitle(
          existing,
          current.titleId,
          current.fromRowId,
          target.rowId,
          target.insertIndex
        ));
        setSaveState('idle');
        setSaveMessage('');
      } else if (current && !readOnly && target?.type === 'pool') {
        setTierList((existing) => moveTitle(existing, current.titleId, current.fromRowId, ''));
        setSaveState('idle');
        setSaveMessage('');
        setHighlightPool(true);
      }

      setDragState(null);
      setDragTarget(null);
    };

    const cancelDrag = () => {
      setDragState(null);
      setDragTarget(null);
    };

    document.body.style.cursor = 'grabbing';
    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', cancelDrag);

    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', cancelDrag);
    };
  }, [dragState, readOnly, setTierList]);

  useEffect(() => {
    if (!rowDragState) {
      return undefined;
    }

    const handlePointerMove = (event) => {
      event.preventDefault();
      autoScrollDuringDrag(event.clientY, event.target);
      setRowDragState((current) => (
        current
          ? {
            ...current,
            y: event.clientY,
          }
          : current
      ));
      setRowDragTarget(resolveRowDragTarget(event.clientY));
    };

    const finishRowDrag = (event) => {
      const current = rowDragStateRef.current;
      const targetIndex = resolveRowDragTarget(event.clientY);

      if (current && !readOnly && targetIndex != null) {
        setTierList((existing) => moveTierRow(existing, current.rowId, targetIndex));
        setSaveState('idle');
        setSaveMessage('');
      }

      setRowDragState(null);
      setRowDragTarget(null);
    };

    const cancelRowDrag = () => {
      setRowDragState(null);
      setRowDragTarget(null);
    };

    document.body.style.cursor = 'grabbing';
    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', finishRowDrag);
    window.addEventListener('pointercancel', cancelRowDrag);

    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishRowDrag);
      window.removeEventListener('pointercancel', cancelRowDrag);
    };
  }, [readOnly, rowDragState, setTierList]);

  const filteredPoolIds = useMemo(() => {
    if (!normalizedPoolQuery) return tierList.poolTitleIds;

    return tierList.poolTitleIds.filter((titleId) => {
      const title = titleById.get(Number(titleId));
      if (!title) return false;
      const haystack = [getDisplayName(title), title.title_th, title.title_en, title.title_native, title.sourceTitleName, title.artist_name, title.slug]
        .map((entry) => String(entry || '').toLowerCase())
        .join(' ');
      return haystack.includes(normalizedPoolQuery);
    });
  }, [normalizedPoolQuery, tierList.poolTitleIds, titleById]);

  const visiblePoolEntities = useMemo(
    () => filteredPoolIds
      .map((id) => titleById.get(Number(id)))
      .filter(Boolean),
    [filteredPoolIds, titleById]
  );

  const persist = async (nextTierList) => {
    if (isSaving) return;
    onSavingChange?.(true);
    setIsSavingRanking(true);
    setSaveState('idle');
    setSaveMessage('');

    try {
      const savedLibrary = await saveTierList(nextTierList, null, { userId: user?.id || null });
      const savedList = findTierList(nextTierList.id, savedLibrary) || savedLibrary.lists[0] || nextTierList;
      setTierList(savedList);
      setSaveState('success');
      setSaveMessage(pick('บันทึกล่าสุดเรียบร้อยแล้ว', 'Latest changes are saved'));
      toast.success(pick('บันทึกแล้ว', 'Saved'));
    } catch (error) {
      setSaveState('error');
      setSaveMessage(error?.message || pick('บันทึกไม่สำเร็จ', 'Save failed'));
      toast.error(error?.message || pick('บันทึกไม่สำเร็จ', 'Save failed'));
    } finally {
      setIsSavingRanking(false);
      onSavingChange?.(false);
    }
  };

  useEffect(() => {
    if (!highlightPool) {
      return undefined;
    }

    const timeout = window.setTimeout(() => {
      setHighlightPool(false);
    }, 550);

    return () => window.clearTimeout(timeout);
  }, [highlightPool]);

  const resetRows = () => {
    if (readOnly) return;
    setTierList((current) => {
      const movedBack = current.rows.flatMap((row) => row.titleIds);
      const poolSet = new Set([...current.poolTitleIds, ...movedBack]);
      return {
        ...current,
        rows: current.rows.map((row) => ({ ...row, titleIds: [] })),
        poolTitleIds: Array.from(poolSet),
      };
    });
    setSaveState('idle');
    setSaveMessage('');
  };

  const resetRow = (rowId) => {
    if (readOnly) return;
    setTierList((current) => {
      const target = current.rows.find((row) => row.id === rowId);
      if (!target || target.titleIds.length === 0) return current;

      const poolSet = new Set([...current.poolTitleIds, ...target.titleIds]);
      return {
        ...current,
        rows: current.rows.map((row) => (row.id === rowId ? { ...row, titleIds: [] } : row)),
        poolTitleIds: Array.from(poolSet),
      };
    });
    setSaveState('idle');
    setSaveMessage('');
  };

  const handleDownload = async () => {
    setIsExporting(true);
    try {
      const rows = tierList.rows;
      const maxItems = Math.max(...rows.map((r) => r.titleIds.length), 0);

      const canvasW = EXPORT_LABEL_W + maxItems * EXPORT_TILE_W + (maxItems + 1) * EXPORT_GAP;
      const canvasH = EXPORT_HEADER_H + rows.length * (EXPORT_TILE_H + EXPORT_GAP) + EXPORT_GAP;

      const scale = Math.min(2, window.devicePixelRatio || 1);
      const canvas = document.createElement('canvas');
      canvas.width = canvasW * scale;
      canvas.height = canvasH * scale;
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);

      // Background
      ctx.fillStyle = '#111111';
      ctx.fillRect(0, 0, canvasW, canvasH);

      // Header
      ctx.fillStyle = '#35212a';
      ctx.fillRect(0, 0, canvasW, EXPORT_HEADER_H);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px "Noto Sans Thai", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(tierList.title || 'Tier List', 12, EXPORT_HEADER_H / 2, canvasW - 94);
      ctx.fillStyle = '#f3dce5';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(BRAND_NAME, canvasW - 12, EXPORT_HEADER_H / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // Pre-load all images in parallel
      const allIds = [...new Set(rows.flatMap((r) => r.titleIds).map(Number).filter(Boolean))];
      const imageCache = new Map();
      await Promise.allSettled(allIds.map(async (id) => {
        const entity = titleById.get(id);
        if (!entity) return;
        const src = getTitleArtwork(entity);
        if (!src || imageCache.has(src)) return;
        const img = await loadImageForCanvas(src);
        if (img) imageCache.set(src, img);
      }));

      // Draw rows
      rows.forEach((row, rowIndex) => {
        const rowY = EXPORT_HEADER_H + rowIndex * (EXPORT_TILE_H + EXPORT_GAP) + EXPORT_GAP;

        // Label cell
        ctx.fillStyle = row.color || TIER_COLORS[rowIndex % TIER_COLORS.length];
        ctx.fillRect(0, rowY, EXPORT_LABEL_W, EXPORT_TILE_H);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, rowY, EXPORT_LABEL_W, EXPORT_TILE_H);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 14px "Noto Sans Thai", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = row.label || '';
        ctx.fillText(label, EXPORT_LABEL_W / 2, rowY + EXPORT_TILE_H / 2, EXPORT_LABEL_W - 12);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        // Image tiles
        row.titleIds.forEach((id, imgIndex) => {
          const tileX = EXPORT_LABEL_W + imgIndex * EXPORT_TILE_W + (imgIndex + 1) * EXPORT_GAP;
          ctx.fillStyle = '#f8eee9';
          ctx.fillRect(tileX, rowY, EXPORT_TILE_W, EXPORT_TILE_H);
          const entity = titleById.get(Number(id));
          if (entity) {
            const src = getTitleArtwork(entity);
            const img = imageCache.get(src);
            if (img) {
              drawCoverImage(ctx, img, tileX, rowY, EXPORT_TILE_W, EXPORT_TILE_H);
            } else {
              ctx.fillStyle = '#35212a';
              ctx.font = '600 12px "Noto Sans Thai", system-ui, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(getDisplayName(entity), tileX + EXPORT_TILE_W / 2, rowY + EXPORT_TILE_H / 2, EXPORT_TILE_W - 10);
              ctx.textAlign = 'left';
            }
          }
        });
      });

      const blob = await canvasToBlob(canvas);
      if (!blob) {
        toast.error(pick('ส่งออกไม่สำเร็จ', 'Export failed'));
        return;
      }

      const link = document.createElement('a');
      const objectUrl = URL.createObjectURL(blob);
      link.href = objectUrl;
      link.download = `${(tierList.title || 'tier-list').replace(/\s+/g, '-').toLowerCase()}.png`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      toast.success(pick('ดาวน์โหลดรูปภาพแล้ว', 'Image downloaded'));
    } catch {
      toast.error(pick('ส่งออกไม่สำเร็จ', 'Export failed'));
    } finally {
      setIsExporting(false);
    }
  };

  const cycleRowColor = (rowId, currentColor, fallbackIndex) => {
    if (readOnly) return;
    const baseColor = currentColor || TIER_COLORS[fallbackIndex % TIER_COLORS.length];
    const colorIndex = TIER_COLORS.indexOf(baseColor);
    const nextColor = TIER_COLORS[(colorIndex + 1) % TIER_COLORS.length];

    setTierList((current) => ({
      ...current,
      rows: current.rows.map((row) => (
        row.id === rowId ? { ...row, color: nextColor } : row
      )),
    }));
    setSaveState('idle');
    setSaveMessage('');
  };

  const handleAddRow = () => {
    if (readOnly) return;
    setTierList((current) => addTierRow(current));
    setSaveState('idle');
    setSaveMessage('');
  };

  const handleSave = () => {
    if (readOnly) return;
    persist(tierList);
  };
  const handleTogglePin = () => setIsPoolPinned((current) => !current);
  const handleTogglePresentation = () => setIsPresentationMode((current) => !current);
  const handlePreviewSong = (song) => {
    setActiveSong(song);

    if (!song?.video_url) {
      toast.error(pick('เพลงนี้ยังไม่มีตัวอย่างให้เปิด', 'This song does not have a playable preview yet'));
      return;
    }

    setIsSongModalOpen(true);
  };

  const resolveWebDetailPath = (entity) => {
    if (!entity || entity?.isCustomTierItem) {
      return '';
    }

    const sourceSlug = buildTitleRouteSlug(entity?.sourceTitleSlug, entity?.sourceTitleId);
    if (isCharacterEntity(entity) && sourceSlug) {
      return `/title/${sourceSlug}/character/${buildTitlePersonRouteId(entity)}`;
    }

    if (sourceSlug) {
      return `/title/${sourceSlug}`;
    }

    const ownSlug = buildTitleRouteSlug(entity?.slug, entity?.id);
    return ownSlug ? `/title/${ownSlug}` : '';
  };

  const handleOpenPoolDetail = (entity) => {
    const detailPath = resolveWebDetailPath(entity);
    if (!detailPath) {
      return;
    }

    window.open(detailPath, '_blank', 'noopener,noreferrer');
  };

  const selectItem = (entity, fromKeyboard) => {
    const id = Number(entity.id);
    const nextId = selectedTitleId === id ? null : id;
    setSelectedTitleId(nextId);
    setMoveDestination('');
    if (isSongTierList && nextId !== null) setActiveSong(entity);
    if (fromKeyboard && nextId !== null) {
      window.requestAnimationFrame(() => destinationRef.current?.focus());
    }
  };

  const moveSelectedItem = (event) => {
    event.preventDefault();
    if (!activeSelection || !moveDestination || isSaving) return;
    const movingWithinRow = moveDestination === 'start' || moveDestination === 'end';
    const targetRow = movingWithinRow ? selectedRow : tierList.rows.find((row) => row.id === moveDestination);
    if (!targetRow && moveDestination !== 'pool') return;
    const fromRowId = selectedRow?.id || '';
    const position = moveDestination === 'start' ? 0 : null;
    setTierList((current) => moveTitle(current, selectedTitleId, fromRowId, targetRow?.id || '', position));
    setMoveDestination('');
    setSaveState('idle');
    setSaveMessage('');
    setMoveAnnouncement(pick(
      `ย้าย ${getDisplayName(activeSelection)} ไปยัง ${targetRow?.label || poolLabel}`,
      `Moved ${getDisplayName(activeSelection)} to ${targetRow?.label || poolLabel}`,
    ));
    destinationRef.current?.focus();
  };

  const reorderRow = (rowId, targetIndex) => {
    setTierList((current) => moveTierRow(current, rowId, targetIndex));
    setSaveState('idle');
    setSaveMessage('');
  };

  const statusClass = saveState === 'success' ? 'is-success' : saveState === 'error' ? 'is-error' : '';
  const dragOverRowId = dragTarget?.type === 'row' ? dragTarget.rowId : null;
  const isDragOverPool = dragTarget?.type === 'pool';
  const dragPreviewTitle = dragState ? titleById.get(Number(dragState.titleId)) : null;
  const rowDragInsertIndex = rowDragState ? rowDragTarget : null;
  const activeSongSummary = getThemeSongSummary(activeSong);

  return (
    <section className={`container tiermaker-editor ${isPresentationMode ? 'is-presentation' : ''} ${dragState ? 'is-pointer-dragging' : ''} ${readOnly ? 'is-readonly' : ''}`}>

      <header className="tiermaker-toolbar">
        <div className="tiermaker-heading">
          <h1>{tierList.title || pick('เทียร์ลิสต์ของฉัน', 'My tier list')}</h1>
          <p>
            {pick(`จัดอันดับแล้ว ${rankedCount} จาก ${totalCount} รายการ`, `${rankedCount} of ${totalCount} items ranked`)}
            <span className="tiermaker-visibility">{tierList.isPublic ? pick('สาธารณะ', 'Public') : pick('ส่วนตัว', 'Private')}</span>
          </p>
        </div>
        <div className="tiermaker-toolbar-actions">
          {!readOnly && (
            <Button variant="outline" size="sm" icon={<Plus size={16} />} onClick={handleAddRow} disabled={isSaving}>
              {pick('เพิ่มระดับ', 'Add tier')}
            </Button>
          )}
          <details className="tiermaker-tools">
            <summary>{pick('เครื่องมือ', 'Tools')} <ChevronDown size={15} aria-hidden="true" /></summary>
            <div className="tiermaker-tool-menu">
              {!readOnly && (
                <label className="tiermaker-toolbar-title">
                  <span>{pick('ชื่อเทียร์ลิสต์', 'Tier list name')}</span>
                  <input
                    type="text"
                    value={tierList.title}
                    placeholder={pick('ชื่อเทียร์ลิสต์', 'Tier list name')}
                    disabled={isSaving}
                    onChange={(event) => {
                      setTierList((current) => ({ ...current, title: event.target.value }));
                      setSaveState('idle');
                      setSaveMessage('');
                    }}
                  />
                </label>
              )}
              <Button ref={presentationTriggerRef} variant="ghost" size="sm" icon={<Monitor size={16} />} onClick={handleTogglePresentation}>
                {pick('นำเสนอ', 'Present')}
              </Button>
              <Button variant="ghost" size="sm" icon={<Download size={16} />} onClick={handleDownload} disabled={isExporting}>
                {isExporting ? pick('กำลังส่งออก…', 'Exporting…') : pick('ดาวน์โหลดรูป', 'Download image')}
              </Button>
              <Button variant="ghost" size="sm" icon={<Layers size={16} />} onClick={handleTogglePin} aria-pressed={isPoolPinned}>
                {isPoolPinned ? pick('เลิกปักหมุดคลัง', 'Unpin items') : pick('ปักหมุดคลัง', 'Pin items')}
              </Button>
              {!readOnly && (
                <Button variant="ghost" size="sm" icon={<RotateCcw size={16} />} onClick={resetRows} disabled={isSaving || !rankedCount}>
                  {pick('ย้ายทั้งหมดกลับคลัง', 'Return all to unranked')}
                </Button>
              )}
            </div>
          </details>
        </div>
      </header>

      {isPresentationMode && (
        <div className="tiermaker-presentation-controls">
          <Button ref={presentationExitRef} variant="outline" size="sm" icon={<X size={16} />} onClick={handleTogglePresentation}>
            {pick('ออกจากโหมดนำเสนอ', 'Exit presentation')}
          </Button>
        </div>
      )}

      <p className="visually-hidden" role="status">{moveAnnouncement}</p>
      {activeSelection && !isPresentationMode && (
        <form className="tiermaker-move" onSubmit={moveSelectedItem}>
          <strong>{getDisplayName(activeSelection)}</strong>
          <select
            ref={destinationRef}
            aria-label={pick('ย้ายไประดับ', 'Move to tier')}
            value={moveDestination}
            onChange={(event) => setMoveDestination(event.target.value)}
          >
            <option value="" disabled>{pick('เลือกระดับ', 'Choose tier')}</option>
            {selectedRow && <option value="pool">{poolLabel}</option>}
            {selectedRow?.titleIds.length > 1 && (
              <optgroup label={pick('จัดลำดับในระดับเดิม', 'Reorder within this tier')}>
                <option value="start">{pick('ย้ายไปหน้าสุด', 'Move to start')}</option>
                <option value="end">{pick('ย้ายไปท้ายสุด', 'Move to end')}</option>
              </optgroup>
            )}
            {tierList.rows.filter((row) => row.id !== selectedRow?.id).map((row) => (
              <option key={row.id} value={row.id}>{row.label || pick('ไม่มีชื่อ', 'Untitled tier')}</option>
            ))}
          </select>
          <Button type="submit" size="sm" disabled={!moveDestination || isSaving}>{pick('ย้าย', 'Move')}</Button>
          <Button type="button" size="sm" variant="ghost" icon={<X size={16} />} onClick={() => setSelectedTitleId(null)} aria-label={pick('ยกเลิกการเลือก', 'Clear selection')} />
        </form>
      )}

      {/* Board */}
      {isSongTierList ? (
        <section className="tiermaker-song-preview glass-heavy" aria-label={pick('ตัวอย่างเพลงที่เลือก', 'Selected song preview')}>
          <div className="tiermaker-song-preview-copy">
            <strong>{activeSong?.song_title || activeSong?.title_en || pick('เลือกเพลงจากการ์ดด้านล่าง', 'Pick a song tile to preview')}</strong>
            <p>
              {activeSong
                ? activeSongSummary.join(' • ')
                : pick('กดปุ่มเล่นบนการ์ดเพลงเพื่อฟังระหว่างจัด tier ได้ทันที', 'Use the play button on any song card to listen while ranking.')}
            </p>
          </div>
          <div className="tiermaker-song-preview-actions">
            <Button
              size="sm"
              variant="primary"
              icon={<Play size={14} />}
              onClick={() => {
                if (!activeSong?.video_url) {
                  toast.error(pick('เพลงนี้ยังไม่มีตัวอย่างให้เปิด', 'This song does not have a playable preview yet'));
                  return;
                }
                setIsSongModalOpen(true);
              }}
              disabled={!activeSong?.video_url}
            >
              {pick('เปิดเพลง', 'Play song')}
            </Button>
          </div>
        </section>
      ) : null}
      <div className="tiermaker-workspace">
        {/* Image pool */}
        <aside
          data-drop-pool="true"
          className={[
            'tiermaker-pool',
            isPoolPinned ? 'is-pinned' : '',
            highlightPool ? 'is-highlighted' : '',
            isDragOverPool ? 'is-drag-over' : '',
          ].filter(Boolean).join(' ')}
        >
          <div className="tiermaker-pool-head">
            <h2>{poolLabel}</h2>
            <span role="status">{visiblePoolEntities.length}</span>
          </div>
          {tierList.poolTitleIds.length > 0 && (
            <div className="tiermaker-pool-controls">
              <div className="tiermaker-toolbar-search">
                <input
                  type="search"
                  aria-label={pick('ค้นหารายการที่ยังไม่จัดอันดับ', 'Search unranked items')}
                  placeholder={pick('ค้นหารายการ', 'Find an item')}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                  <Button type="button" size="sm" variant="ghost" icon={<X size={15} />} aria-label={pick('ล้างคำค้น', 'Clear search')} onClick={() => setQuery('')} />
                )}
              </div>
              {!readOnly && <p>{pick('แตะรายการเพื่อเลือกระดับ หรือลากไปวางบนกระดาน', 'Select an item and choose a tier, or drag it onto the board.')}</p>}
            </div>
          )}
          <div className="tiermaker-pool-rail">
            {filteredPoolIds.length === 0 ? (
              <p className="tierlist-pool-state">
                {normalizedPoolQuery
                  ? (isSongTierList ? pick('ไม่พบเพลงที่ตรงกับคำค้น', 'No songs match this search') : pick('ไม่พบรูปที่ตรงกับคำค้น', 'No images match this search'))
                  : (totalCount ? pick('จัดอันดับครบทุกรายการแล้ว', 'All items are ranked') : pick('ยังไม่มีรายการในคลัง', 'No items in this list'))}
              </p>
            ) : visiblePoolEntities.length === 0 ? (
              <p className="tierlist-pool-state">
                {isSongTierList
                  ? pick('ยังโหลดข้อมูลเพลงไม่ครบ ลองรีเฟรชอีกครั้ง', 'Song data is not ready yet. Try refreshing.')
                  : pick('ยังโหลดข้อมูลรูปไม่ครบ ลองรีเฟรชอีกครั้ง', 'Image data is not ready yet. Try refreshing.')}
              </p>
            ) : (
              visiblePoolEntities.map((title, index) => (
                <TierTitleCard
                  key={title.id}
                  title={title}
                  pick={pick}
                  fromIndex={index}
                  isDragging={dragState?.titleId === Number(title.id) && dragState?.fromRowId === '' && dragState?.fromIndex === index}
                  onPointerDragStart={readOnly ? null : beginPointerDrag}
                  onPreviewSong={isSongTierList ? handlePreviewSong : null}
                  onOpenDetail={handleOpenPoolDetail}
                  onSelect={readOnly || isSaving ? null : selectItem}
                  isSelected={activeSelection?.id === title.id}
                />
              ))
            )}
          </div>
        </aside>

        <div className="tiermaker-export-board">
          <div className="tiermaker-export-head">
            <h2>{pick('กระดานจัดอันดับ', 'Ranking board')}</h2>
            <span>{pick(`${tierList.rows.length} ระดับ`, `${tierList.rows.length} tiers`)}</span>
          </div>
          <div className="tiermaker-board" ref={boardRef}>
            {tierList.rows.map((row, index) => (
              <article
                key={row.id}
                data-row-id={row.id}
                className={[
                  'tiermaker-row',
                  row.titleIds.length === 0 ? 'is-empty' : 'has-items',
                  dragOverRowId === row.id ? 'is-drag-over' : '',
                  rowDragState?.rowId === row.id ? 'is-row-dragging' : '',
                  rowDragInsertIndex === index ? 'is-row-insert-before' : '',
                  rowDragInsertIndex === index + 1 ? 'is-row-insert-after' : '',
                ].filter(Boolean).join(' ')}
              >
                {/* Colored label */}
                <div
                  className="tiermaker-label"
                  style={{ '--tier-row-color': row.color || TIER_COLORS[index % TIER_COLORS.length] }}
                >
                  {!readOnly ? (
                    <button
                      type="button"
                      className="tiermaker-row-handle"
                      onPointerDown={(event) => beginRowPointerDrag(event, { rowId: row.id, index })}
                      tabIndex={-1}
                      disabled={isSaving}
                      aria-label={pick('ลากเพื่อจัดลำดับแถว Tier', 'Drag to reorder tier row')}
                      title={pick('ลากเพื่อจัดลำดับแถว Tier', 'Drag to reorder tier row')}
                    >
                      <GripVertical size={14} />
                    </button>
                  ) : null}
                  <input
                    type="text"
                    aria-label={pick(`ชื่อระดับ ${index + 1}`, `Tier ${index + 1} name`)}
                    value={row.label}
                  readOnly={readOnly || isPresentationMode}
                  tabIndex={readOnly || isPresentationMode ? -1 : undefined}
                    disabled={isSaving}
                    onChange={(event) => {
                      if (readOnly) return;
                      const nextLabel = event.target.value;
                      setTierList((current) => ({
                        ...current,
                        rows: current.rows.map((entry) => (
                          entry.id === row.id ? { ...entry, label: nextLabel } : entry
                        )),
                      }));
                      setSaveState('idle');
                      setSaveMessage('');
                    }}
                  />
                  {!readOnly && (
                    <details className="tiermaker-row-tools">
                      <summary aria-label={pick(`ตัวเลือกระดับ ${row.label}`, `Options for tier ${row.label}`)}>
                        <Settings2 size={15} aria-hidden="true" />
                      </summary>
                      <div className="tiermaker-tool-menu">
                        <Button variant="ghost" size="sm" icon={<ArrowUp size={14} />} disabled={!index || isSaving} onClick={() => reorderRow(row.id, index - 1)}>
                          {pick('เลื่อนขึ้น', 'Move up')}
                        </Button>
                        <Button variant="ghost" size="sm" icon={<ArrowDown size={14} />} disabled={index === tierList.rows.length - 1 || isSaving} onClick={() => reorderRow(row.id, index + 2)}>
                          {pick('เลื่อนลง', 'Move down')}
                        </Button>
                        <Button variant="ghost" size="sm" icon={<Palette size={14} />} onClick={() => cycleRowColor(row.id, row.color, index)} disabled={isSaving}>
                          {pick('เปลี่ยนสี', 'Change color')}
                        </Button>
                        <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={() => resetRow(row.id)} disabled={isSaving || !row.titleIds.length}>
                          {pick('ย้ายรายการกลับคลัง', 'Return items to unranked')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Trash2 size={14} />}
                          onClick={() => {
                            setTierList((current) => removeTierRow(current, row.id));
                            setSaveState('idle');
                            setSaveMessage('');
                          }}
                          disabled={isSaving || tierList.rows.length <= 1}
                        >
                          {pick('ลบระดับ', 'Remove tier')}
                        </Button>
                      </div>
                    </details>
                  )}
                </div>

                {/* Drop zone */}
                <div className={`tiermaker-dropzone ${row.titleIds.length === 0 ? 'is-empty' : ''}`}>
                  {row.titleIds.length === 0
                    ? <span className="tierlist-empty-row">{readOnly ? pick('ยังไม่มีรายการ', 'No items') : pick('วางรายการที่นี่', 'Drop items here')}</span>
                    : row.titleIds
                      .map((id) => titleById.get(Number(id)))
                      .filter(Boolean)
                      .flatMap((title, titleIndex, arr) => {
                        const nodes = [
                          <span
                            key={`slot-${row.id}-${title.id}-${titleIndex}`}
                            className={`tiermaker-insert-slot${dragTarget?.type === 'row' && dragTarget.rowId === row.id && dragTarget.insertIndex === titleIndex ? ' is-active' : ''}`}
                            data-row-id={row.id}
                            data-insert-index={titleIndex}
                            aria-hidden="true"
                          />,
                          <TierTitleCard
                            key={title.id}
                            title={title}
                            pick={pick}
                            fromRowId={row.id}
                            fromIndex={titleIndex}
                            eager
                            isDragging={dragState?.titleId === Number(title.id) && dragState?.fromRowId === row.id && dragState?.fromIndex === titleIndex}
                          onPointerDragStart={readOnly || isPresentationMode ? null : beginPointerDrag}
                            onPreviewSong={isSongTierList ? handlePreviewSong : null}
                            onSelect={readOnly || isSaving || isPresentationMode ? null : selectItem}
                            isSelected={activeSelection?.id === title.id}
                          />,
                        ];
                        if (titleIndex === arr.length - 1) {
                          nodes.push(
                            <span
                              key={`slot-end-${row.id}`}
                              className={`tiermaker-insert-slot${dragTarget?.type === 'row' && dragTarget.rowId === row.id && dragTarget.insertIndex === arr.length ? ' is-active' : ''}`}
                              data-row-id={row.id}
                              data-insert-index={arr.length}
                              aria-hidden="true"
                            />
                          );
                        }
                        return nodes;
                      })}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>

      {!readOnly && !isPresentationMode && (
        <div className="tiermaker-savebar">
          <span className={`tiermaker-toolbar-status ${statusClass}`} role="status">
            {saveMessage || pick('กดบันทึกเพื่อเก็บการเปลี่ยนแปลง', 'Save to keep your changes')}
          </span>
          <Button variant="primary" size="sm" icon={<Save size={16} />} onClick={handleSave} disabled={isSaving}>
            {isSaving ? pick('กำลังบันทึก…', 'Saving…') : pick('บันทึกอันดับ', 'Save ranking')}
          </Button>
        </div>
      )}

      {dragState && dragPreviewTitle && (
        <div
          className="tiermaker-drag-preview"
          aria-hidden="true"
          style={{
            width: `${dragState.width}px`,
            height: `${dragState.height}px`,
            transform: `translate(${dragState.x - dragState.offsetX}px, ${dragState.y - dragState.offsetY}px) rotate(-2deg)`,
          }}
        >
          <div className="tierlist-item-thumb">
            <ArtworkImage entity={dragPreviewTitle} alt="" />
          </div>
        </div>
      )}
      {isSongTierList && isSongModalOpen && activeSong ? (
        <ThemeSongModal
          song={activeSong}
          onClose={() => setIsSongModalOpen(false)}
        />
      ) : null}
    </section>
  );
}
