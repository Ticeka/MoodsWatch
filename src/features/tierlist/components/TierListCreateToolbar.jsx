import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, ArrowDown, CheckCircle, ImagePlus, Loader2, Plus, Search, XCircle } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { CREATE_CATEGORY_OPTIONS } from '@/features/tierlist/constants';
import { TierListCreateCoverEditorPanel } from './TierListCreateCoverEditorPanel';
import { TierListCreateSelectedPoolSummary } from './TierListCreateSelectedPoolSummary';
import {
  getDisplayName,
  getMetaLine,
  getTierCategoryLabel,
} from '@/features/tierlist/lib/tierlistLabels';
import { getTierEntityArtworkSource } from '@/features/tierlist/lib/tierlistPreviewUtils';

export function TierListCreateToolbar({
  category,
  children,
  coverFileInputRef,
  coverImageUrl,
  coverStageRef,
  customItemsCount,
  customVideoDraft,
  customVideoError,
  customVideoPreview,
  draftCoverImageOffsetX,
  draftCoverImageOffsetY,
  draftCoverPreviewStyle,
  draftCoverStageCropRect,
  hasPendingCoverFrameChanges,
  isAudienceSwitching,
  isCharacterMode,
  isCoverEditorOpen,
  isSignedIn,
  isSaving,
  isSongMode,
  isTextMode,
  isYoutubeMode,
  isSubmittingCustomVideo,
  isUploadingCover,
  isUploadingPoolItems,
  minimumRequired,
  onCustomVideoDraftChange,
  onCategoryChange,
  onCloseCoverEditor,
  onCreateCustomVideo,
  onCreate,
  onCoverPreviewPointerDown,
  onCoverPreviewPointerMove,
  onCoverPreviewPointerUp,
  onCoverPreviewResizePointerDown,
  onCoverStageImageLoad,
  onDraftCoverImageOffsetXChange,
  onDraftCoverImageOffsetYChange,
  onImportYoutubePreviewItems,
  onRemoveSelectedPoolItem,
  onResetCoverPreviewFrame,
  onSaveCoverPreviewFrame,
  onSwitchAudienceMode,
  onTemplateDescChange,
  onTemplateNameChange,
  onUploadCover,
  onUploadPoolItems,
  openCoverEditor,
  pick,
  youtubeAvailabilityReasonLabel,
  youtubePlaybackLabel,
  savedCoverPreviewStyle,
  selectedItems,
  showAdult,
  templateDesc,
  templateName,
}) {
  const location = useLocation();
  const remaining = Math.max(0, minimumRequired - selectedItems.length);
  const isBusy = isSaving || isUploadingCover || isUploadingPoolItems || isSubmittingCustomVideo;
  const signInLink = (
    <Link to="/login" state={{ from: location }}>
      {pick('เข้าสู่ระบบเพื่ออัปโหลดรูป', 'Sign in to upload images')}
    </Link>
  );

  const renderYoutubeStatusBadge = (status) => {
    const normalized = ['ready', 'limited', 'blocked'].includes(String(status || '').toLowerCase())
      ? String(status).toLowerCase()
      : 'unknown';
    const Icon = normalized === 'ready' ? CheckCircle : normalized === 'blocked' ? XCircle : AlertTriangle;
    return (
      <span className={`tierlist-youtube-status tierlist-youtube-status-${normalized}`}>
        <Icon size={12} />
        {youtubePlaybackLabel(normalized, pick)}
      </span>
    );
  };

  const renderYoutubePreview = () => {
    if (!customVideoPreview) {
      return null;
    }

    if (customVideoPreview.type === 'video') {
      const video = customVideoPreview.video;
      const status = video?.playback_status || 'unknown';
      const canImportVideo = status === 'ready' || status === 'limited';
      const reason = youtubeAvailabilityReasonLabel(video?.metadata_json?.availabilityReason || status, pick);
      return (
        <div className="tierlist-youtube-preview-card">
          {video?.cover_url ? <img src={video.cover_url} alt="" className="tierlist-youtube-preview-thumb" /> : null}
          <div className="tierlist-youtube-preview-copy">
            <strong>{video?.song_title || pick('ไม่ทราบชื่อ', 'Unknown title')}</strong>
            <span>{video?.artist_name || 'YouTube'}</span>
            <div className="tierlist-youtube-status-row">{renderYoutubeStatusBadge(status)}</div>
            {status !== 'ready' ? <small>{reason}</small> : null}
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onImportYoutubePreviewItems([video])}
            disabled={!canImportVideo}
          >
            <Plus size={14} /> {pick('เพิ่ม', 'Add')}
          </Button>
        </div>
      );
    }

    const playlist = customVideoPreview.playlist || {};
    const items = Array.isArray(customVideoPreview.items) ? customVideoPreview.items : [];
    const ready = items.filter((item) => item.playback_status === 'ready').length;
    const limited = items.filter((item) => item.playback_status === 'limited').length;
    const blocked = items.filter((item) => item.playback_status === 'blocked').length;
    const unknown = items.filter((item) => !['ready', 'limited', 'blocked'].includes(String(item.playback_status || ''))).length;
    const playable = ready + limited;

    return (
      <div className="tierlist-youtube-playlist-preview">
        <div className="tierlist-youtube-playlist-head">
          {playlist.thumbnailUrl ? <img src={playlist.thumbnailUrl} alt="" className="tierlist-youtube-playlist-cover" /> : null}
          <div className="tierlist-youtube-preview-copy">
            <strong>{playlist.title || pick('YouTube Playlist', 'YouTube Playlist')}</strong>
            <span>{playlist.channelTitle || 'YouTube'}</span>
            <div className="tierlist-youtube-status-row">
              <span className="tierlist-youtube-stat is-ready"><CheckCircle size={12} /> Ready {ready}</span>
              {limited > 0 ? <span className="tierlist-youtube-stat is-limited"><AlertTriangle size={12} /> Limited {limited}</span> : null}
              {blocked > 0 ? <span className="tierlist-youtube-stat is-blocked"><XCircle size={12} /> Blocked {blocked}</span> : null}
              {unknown > 0 ? <span className="tierlist-youtube-stat is-blocked"><XCircle size={12} /> Unknown {unknown}</span> : null}
            </div>
          </div>
        </div>

        <div className={`tierlist-youtube-alert${blocked > 0 || unknown > 0 || limited > 0 ? ' is-warning' : ' is-ok'}`}>
          {blocked > 0 || unknown > 0 || limited > 0 ? <AlertTriangle size={15} /> : <CheckCircle size={15} />}
          <span>
            {pick(
              `ตรวจแล้ว ${items.length} วิดีโอ: นำเข้าได้ ${playable}, บล็อก/ไม่ทราบ ${blocked + unknown}`,
              `Checked ${items.length} videos: importable ${playable}, blocked/unknown ${blocked + unknown}`
            )}
          </span>
        </div>

        <div className="tierlist-youtube-playlist-items">
          {items.slice(0, 8).map((item, index) => {
            const status = item.playback_status || 'unknown';
            return (
              <div key={item.provider_media_id || index} className={`tierlist-youtube-playlist-row is-${status}`}>
                {item.cover_url ? <img src={item.cover_url} alt="" /> : null}
                <span>{item.song_title || `YouTube ${index + 1}`}</span>
                {renderYoutubeStatusBadge(status)}
              </div>
            );
          })}
          {items.length > 8 ? (
            <p className="tierlist-youtube-preview-more">+{items.length - 8} {pick('เพิ่มเติม', 'more')}</p>
          ) : null}
        </div>

        <div className="tierlist-youtube-import-actions">
          <Button
            type="button"
            variant="primary"
            onClick={() => onImportYoutubePreviewItems(items)}
            disabled={playable === 0}
          >
            <Plus size={14} />
            {pick(`นำเข้าที่ใช้ได้ ${playable}`, `Import importable ${playable}`)}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <>
      <section className="container tierlist-create-stage" id="tierlist-create-items" aria-labelledby="tierlist-create-items-heading" tabIndex={-1}>
        <div className="tierlist-create-stage-head">
          <h2 id="tierlist-create-items-heading">{pick('เพิ่มรายการ', 'Add items')}</h2>
          <a href="#tierlist-create-details">
            {pick('ดูรายการที่เลือก', 'Review selections')}
            <span className="tierlist-create-review-count">{selectedItems.length}</span>
            <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="tierlist-create-audience-row" role="group" aria-label={pick('โหมดคอนเทนต์', 'Audience mode')}>
          <button
            type="button"
            className={`tierlist-create-audience-pill${!showAdult ? ' is-active' : ''}`}
            onClick={() => onSwitchAudienceMode(false)}
            aria-pressed={!showAdult}
            disabled={isAudienceSwitching || isBusy}
          >
            {pick('ทั่วไป', 'General')}
          </button>
          <button
            type="button"
            className={`tierlist-create-audience-pill${showAdult ? ' is-active' : ''}`}
            onClick={() => onSwitchAudienceMode(true)}
            aria-pressed={showAdult}
            disabled={isAudienceSwitching || isBusy}
          >
            18+
          </button>
          <span className="tierlist-create-audience-note">
            {showAdult
              ? pick('กำลังใช้แคตตาล็อก 18+', '18+ catalog')
              : pick('กำลังใช้แคตตาล็อกทั่วไป', 'General catalog')}
          </span>
        </div>

          {isYoutubeMode ? (
            <div className="tierlist-create-video-link-panel">
              <div className="tierlist-create-external-head">
                <strong>{pick('นำเข้าจาก YouTube', 'Import from YouTube')}</strong>
                <span>{pick('ตรวจวิดีโอหรือเพลย์ลิสต์ก่อนเพิ่มเข้ารายการ', 'Preview a video or playlist before adding it.')}</span>
              </div>
              <div className="tierlist-create-video-link-grid">
                <label className="tierlist-field">
                  <span>{pick('ลิงก์ YouTube', 'YouTube URL')}</span>
                  <input
                    value={customVideoDraft.url}
                    onChange={(event) => onCustomVideoDraftChange('url', event.target.value)}
                    type="url"
                    placeholder="https://youtu.be/…"
                    disabled={isSubmittingCustomVideo || isSaving}
                  />
                  <small>{pick('รองรับวิดีโอ Shorts ไลฟ์ และเพลย์ลิสต์', 'Supports videos, Shorts, live streams, and playlists.')}</small>
                </label>
              </div>
              <div className="tierlist-toolbar-actions">
                <Button
                  variant="secondary"
                  onClick={onCreateCustomVideo}
                  disabled={isSubmittingCustomVideo || isSaving || !String(customVideoDraft.url || '').trim()}
                >
                  {isSubmittingCustomVideo ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> {pick('กำลังตรวจ...', 'Checking...')}
                    </>
                  ) : (
                    <>
                      <Search size={14} /> {pick('ดูตัวอย่าง', 'Preview')}
                    </>
                  )}
                </Button>
              </div>
              {customVideoError ? (
                <div className="tierlist-youtube-alert is-warning" role="alert">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>{customVideoError}</span>
                </div>
              ) : null}
              {renderYoutubePreview()}
            </div>
          ) : null}
          <details className="tierlist-create-item-tools">
            <summary><ImagePlus size={17} aria-hidden="true" /> {pick('เพิ่มรูปจากเครื่อง', 'Add images from your device')}</summary>
            {isSignedIn ? (
              <label className={`tierlist-upload-button${isUploadingPoolItems ? ' is-uploading' : ''}`}>
                <input type="file" accept="image/*" multiple onChange={onUploadPoolItems} disabled={isBusy} />
                <span>{isUploadingPoolItems ? pick('กำลังอัปโหลด...', 'Uploading...') : pick('เลือกรูปได้หลายไฟล์', 'Choose images')}</span>
              </label>
            ) : signInLink}
          </details>
          {children}
        </section>

        <section className="container tierlist-create-stage" id="tierlist-create-details" aria-labelledby="tierlist-create-details-heading" tabIndex={-1}>
          <h2 id="tierlist-create-details-heading">{pick('ตั้งค่าและสร้าง', 'Review and create')}</h2>
          <div className="tierlist-create-review">
            <TierListCreateSelectedPoolSummary
              customItemsCount={customItemsCount}
              getArtworkSource={getTierEntityArtworkSource}
              getDisplayName={getDisplayName}
              getMetaLine={getMetaLine}
              onRemoveSelectedPoolItem={onRemoveSelectedPoolItem}
              pick={pick}
              selectedItems={selectedItems}
            />
            <div className="tierlist-create-details-form">
              <label className="tierlist-field">
                <span>{pick('ชื่อเทมเพลต', 'Template name')}</span>
                <input
                  value={templateName}
                  onChange={(event) => onTemplateNameChange(event.target.value)}
                  placeholder={pick('เช่น อนิเมะที่ชอบ', 'e.g. Anime favorites')}
                  disabled={isSaving}
                />
              </label>
              <label className="tierlist-field">
                <span>{pick('คำอธิบาย (ไม่บังคับ)', 'Description (optional)')}</span>
                <textarea value={templateDesc} onChange={(event) => onTemplateDescChange(event.target.value)} rows={3} disabled={isSaving} />
              </label>
              {!isSongMode && !isTextMode && (
                <label className="tierlist-field">
                  <span>{pick('หมวดหมู่', 'Category')}</span>
                  <select value={category} onChange={(event) => onCategoryChange(event.target.value)} disabled={isSaving}>
                    {CREATE_CATEGORY_OPTIONS
                      .filter((option) => !isCharacterMode || option.value !== 'anime')
                      .map((option) => (
                        <option key={option.value} value={option.value}>{getTierCategoryLabel(option.value, pick)}</option>
                      ))}
                  </select>
                </label>
              )}
              <div className="tierlist-create-cover-field">
                <strong>{pick('รูปหน้าปก (ไม่บังคับ)', 'Cover image (optional)')}</strong>
                {isSignedIn ? (
                  <label className={`tierlist-upload-button${isUploadingCover ? ' is-uploading' : ''}`}>
                    <input ref={coverFileInputRef} type="file" accept="image/*" onChange={onUploadCover} disabled={isBusy} />
                    <span>{isUploadingCover ? pick('กำลังอัปโหลด...', 'Uploading...') : pick('เลือกรูปหน้าปก', 'Choose cover image')}</span>
                  </label>
                ) : signInLink}
              </div>
            </div>
          </div>
          <TierListCreateCoverEditorPanel
            coverFileInputRef={coverFileInputRef}
            coverImageUrl={coverImageUrl}
            savedCoverPreviewStyle={savedCoverPreviewStyle}
            isCoverEditorOpen={isCoverEditorOpen}
            hasPendingCoverFrameChanges={hasPendingCoverFrameChanges}
            isSaving={isSaving}
            isUploadingCover={isUploadingCover}
            openCoverEditor={openCoverEditor}
            draftCoverImageOffsetX={draftCoverImageOffsetX}
            draftCoverImageOffsetY={draftCoverImageOffsetY}
            onDraftCoverImageOffsetXChange={onDraftCoverImageOffsetXChange}
            onDraftCoverImageOffsetYChange={onDraftCoverImageOffsetYChange}
            coverStageRef={coverStageRef}
            draftCoverStageCropRect={draftCoverStageCropRect}
            onCoverPreviewPointerDown={onCoverPreviewPointerDown}
            onCoverPreviewPointerMove={onCoverPreviewPointerMove}
            onCoverPreviewPointerUp={onCoverPreviewPointerUp}
            onCoverPreviewResizePointerDown={onCoverPreviewResizePointerDown}
            onCoverStageImageLoad={onCoverStageImageLoad}
            draftCoverPreviewStyle={draftCoverPreviewStyle}
            onResetCoverPreviewFrame={onResetCoverPreviewFrame}
            onCloseCoverEditor={onCloseCoverEditor}
            onSaveCoverPreviewFrame={onSaveCoverPreviewFrame}
            pick={pick}
          />
          <div className="tierlist-create-submit">
            <p id="tierlist-create-submit-status" role="status">
              {remaining > 0
                ? pick(`เพิ่มอีก ${remaining} รายการเพื่อเริ่มจัดอันดับ`, `Add ${remaining} more to start ranking.`)
                : hasPendingCoverFrameChanges
                  ? pick('บันทึกการครอปหน้าปกก่อนสร้าง', 'Save your cover crop before creating.')
                  : pick('พร้อมสร้างเทมเพลตและเริ่มจัดอันดับ', 'Ready to create the template and start ranking.')}
            </p>
            <Button
              variant="primary"
              onClick={onCreate}
              disabled={isBusy || remaining > 0 || hasPendingCoverFrameChanges}
              aria-describedby="tierlist-create-submit-status"
            >
              {isSaving
                ? pick('กำลังสร้าง...', 'Creating...')
                : pick('สร้างและจัดอันดับ', 'Create and rank')}
            </Button>
          </div>
      </section>
    </>
  );
}
