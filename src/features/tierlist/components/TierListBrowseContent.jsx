import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronLeft, ChevronRight, Compass, Layers, Loader2, Search, X } from 'lucide-react';
import { BROWSE_ENTITY_IDS_PER_TEMPLATE } from '@/features/tierlist/constants';
import { getTemplateExplorerSummary } from '@/features/tierlist/lib/tierlistLabels';
import { getBestEntityMapForIds, getEntityMap } from '@/features/tierlist/lib/tierlistBrowseHelpers';
import {
  getTemplatePreviewArtworkSource,
  getTemplatePreviewMediaStyle,
  normalizeTemplatePreviewFit,
} from '@/features/tierlist/lib/tierlistPreviewUtils';
import { getOwnerDisplayName } from '@/features/tierlist/lib/tierlistLabels';
import { Button } from '@/shared/components/ui/Button';
import { SortSelect } from '@/shared/components/ui/SortSelect';
import { TierListCommunityCard } from './TierListCommunityCard';
import { TierListEmptyPanel } from './TierListPanels';

function buildOwnerProfilePath(ownerUsername) {
  const normalized = String(ownerUsername || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(normalized)) {
    return '';
  }
  return `/u/${normalized}`;
}

export function TierListBrowseContent({
  category,
  categoryOptions,
  entityMaps,
  filteredTemplatesCount,
  hasActiveFilters,
  handlePlayTemplate,
  handleRemixList,
  isCatalogHydrating,
  isLoading,
  onCategoryChange,
  onClearFilters,
  onNextPage,
  onPreviousPage,
  onQueryChange,
  onSortByChange,
  pagedTemplates,
  pick,
  query,
  recentCommunityLists,
  sortBy,
  typeControls,
}) {
  return (
    <div className="tierlist-browse-main">
      <section className="tierlist-browse-content" aria-labelledby="tierlist-template-heading">
        <div className="tierlist-hub-section-head">
          <h2 id="tierlist-template-heading">{pick('สำรวจเทมเพลต', 'Explore templates')}</h2>
          <span role="status" className="tierlist-browse-result-count">
            {!isLoading && pick(`${filteredTemplatesCount} เทมเพลต`, `${filteredTemplatesCount} ${filteredTemplatesCount === 1 ? 'template' : 'templates'}`)}
          </span>
        </div>
        <div className="tierlist-hub-controls" role="group" aria-label={pick('ค้นหาและกรองเทมเพลต', 'Search and filter templates')}>
          {typeControls}
          <div className="tierlist-hub-filter-row">
            <div className="tierlist-hub-search-field">
              <label htmlFor="tierlist-template-query">{pick('ค้นหาเทมเพลต', 'Search templates')}</label>
              <div className="tierlist-hub-search">
                <Search size={17} aria-hidden="true" />
                <input
                  id="tierlist-template-query"
                  type="search"
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                  placeholder={pick('เช่น อนิเมะ', 'e.g. Anime')}
                />
                {query && (
                  <button type="button" aria-label={pick('ล้างคำค้นหา', 'Clear search')} onClick={() => onQueryChange('')}>
                    <X size={17} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {(categoryOptions.length > 1 || category !== 'all') && (
              <label className="tierlist-hub-select">
                <span>{pick('หมวดหมู่', 'Category')}</span>
                <select value={category} onChange={(event) => onCategoryChange(event.target.value)}>
                  {!categoryOptions.some(({ value }) => value === category) && <option value={category}>{category}</option>}
                  {categoryOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            )}
            <SortSelect
              value={sortBy}
              onChange={onSortByChange}
              label={pick('เรียงลำดับ', 'Sort by')}
              className="tierlist-hub-select"
            >
              <option value="popular">{pick('ยอดนิยม', 'Popular')}</option>
              <option value="newest">{pick('ใหม่ล่าสุด', 'Newest')}</option>
              <option value="alphabet">{pick('ก–ฮ', 'A–Z')}</option>
            </SortSelect>
          </div>
          {hasActiveFilters && (
            <button className="tierlist-hub-clear" type="button" onClick={onClearFilters}>
              {pick('ล้างตัวกรอง', 'Reset filters')}
            </button>
          )}
        </div>

        {isLoading ? (
          <TierListEmptyPanel
            icon={<Loader2 size={28} className="animate-spin" />}
            title={pick('กำลังโหลดเทมเพลต', 'Loading templates')}
          />
        ) : pagedTemplates.items.length === 0 ? (
          <TierListEmptyPanel
            icon={<Compass size={28} />}
            title={pick('ยังไม่พบเทมเพลตที่ตรง', 'No matching templates')}
            message={
              hasActiveFilters
                ? pick('ลองใช้คำค้นสั้นลง หรือเลือกประเภทอื่น', 'Try a shorter search or a different type.')
                : pick('ยังไม่มีเทมเพลตสาธารณะในตอนนี้', 'There are no public templates yet.')
            }
            action={!hasActiveFilters && (
              <Link className="tierlist-hub-primary" to="/tierlist/create">{pick('สร้างเทมเพลต', 'Create a template')}</Link>
            )}
          />
        ) : (
          <div className="tierlist-browse-grid">
            {pagedTemplates.items.map((template, index) => {
              const entityById = getBestEntityMapForIds(entityMaps, template.titleIds, template.entityType);
              const templateItemCount = template.titleIds?.length || 0;
              const cover = template.titleIds
                .slice(0, BROWSE_ENTITY_IDS_PER_TEMPLATE)
                .map((id) => entityById.get(Number(id)))
                .filter(Boolean);
              const coverArtwork = getTemplatePreviewArtworkSource(template, cover[0]);
              const explorerSummary = getTemplateExplorerSummary(template, pick);
              const ownerLabel = getOwnerDisplayName(template.ownerName, template.ownerUsername, pick);
              const ownerProfilePath = buildOwnerProfilePath(template.ownerUsername);
              const ownerInitial = String(ownerLabel || '?').trim().charAt(0).toUpperCase() || '?';
              const hasOwnerMeta = Boolean(template.ownerAvatarUrl || template.ownerUsername || template.ownerName);

              return (
                <article key={template.id} className="tierlist-explorer-card">
                  <div
                    className={`tierlist-explorer-card-cover${normalizeTemplatePreviewFit(template.previewArtworkFit) === 'contain' ? ' is-contain' : ''}`}
                    style={getTemplatePreviewMediaStyle(template)}
                  >
                    {coverArtwork ? (
                      <img
                        src={coverArtwork}
                        alt=""
                        draggable={false}
                        loading={index < 2 ? 'eager' : 'lazy'}
                        decoding="async"
                        fetchPriority={index === 0 ? 'high' : 'auto'}
                      />
                    ) : isCatalogHydrating ? (
                      <div className="tierlist-explorer-card-cover-loading" />
                    ) : (
                      <div className="tierlist-explorer-card-cover-empty" aria-hidden="true"><Layers size={32} /></div>
                    )}
                    <div className="tierlist-explorer-card-cover-badges">
                      <span className="tierlist-explorer-card-tag">{explorerSummary.categoryLabel}</span>
                      <span className="tierlist-card-count-badge">{pick(`${templateItemCount} รายการ`, `${templateItemCount} items`)}</span>
                    </div>
                  </div>
                  <div className="tierlist-explorer-card-body">
                    <h3><Link to={`/tierlist/template/${template.id}`}>{template.title}</Link></h3>
                    <span className="tierlist-explorer-card-stat">{explorerSummary.statLine}</span>
                    {template.description && <p className="tierlist-explorer-card-description">{template.description}</p>}
                    {hasOwnerMeta ? (
                      <div className="tierlist-explorer-owner">
                        {ownerProfilePath ? (
                          <Link to={ownerProfilePath} className="tierlist-explorer-owner-link">
                            {template.ownerAvatarUrl ? (
                              <img src={template.ownerAvatarUrl} alt="" className="tierlist-explorer-owner-avatar" loading="lazy" />
                            ) : (
                              <span className="tierlist-explorer-owner-avatar tierlist-explorer-owner-avatar-fallback" aria-hidden="true">
                                {ownerInitial}
                              </span>
                            )}
                            <span className="tierlist-explorer-owner-copy">
                              <strong>{ownerLabel}</strong>
                              <span>@{template.ownerUsername}</span>
                            </span>
                          </Link>
                        ) : (
                          <div className="tierlist-explorer-owner-link is-static">
                            {template.ownerAvatarUrl ? (
                              <img src={template.ownerAvatarUrl} alt="" className="tierlist-explorer-owner-avatar" loading="lazy" />
                            ) : (
                              <span className="tierlist-explorer-owner-avatar tierlist-explorer-owner-avatar-fallback" aria-hidden="true">
                                {ownerInitial}
                              </span>
                            )}
                            <span className="tierlist-explorer-owner-copy">
                              <strong>{ownerLabel}</strong>
                              <span>{pick('เทมเพลตชุมชน', 'Community template')}</span>
                            </span>
                          </div>
                        )}
                      </div>
                    ) : null}
                    <div className="tierlist-explorer-card-actions">
                      <Button size="sm" variant="primary" className="tierlist-hub-primary" onClick={() => handlePlayTemplate(template)}>
                        {pick('จัดอันดับ', 'Rank')}
                      </Button>
                      <Link className="tierlist-hub-text-link" to={`/tierlist/template/${template.id}`} aria-label={pick(`ดูรายละเอียด ${template.title}`, `View ${template.title}`)}>
                        {pick('รายละเอียด', 'Details')} <ArrowUpRight size={15} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {pagedTemplates.totalPages > 1 ? (
          <nav className="tierlist-pagination" aria-label={pick('หน้าเทมเพลต', 'Template pages')}>
            <Button
              size="sm"
              variant="ghost"
              icon={<ChevronLeft size={14} />}
              disabled={pagedTemplates.page <= 1}
              onClick={onPreviousPage}
            >
              {pick('ก่อนหน้า', 'Previous')}
            </Button>
            <span aria-current="page">{pagedTemplates.page} / {pagedTemplates.totalPages}</span>
            <Button
              size="sm"
              variant="ghost"
              iconRight={<ChevronRight size={14} />}
              disabled={pagedTemplates.page >= pagedTemplates.totalPages}
              onClick={onNextPage}
            >
              {pick('ถัดไป', 'Next')}
            </Button>
          </nav>
        ) : null}
      </section>

      {recentCommunityLists.length > 0 ? (
        <section className="tierlist-browse-community-section" aria-labelledby="tierlist-community-heading">
          <div className="tierlist-hub-section-head">
            <h2 id="tierlist-community-heading">{pick('อันดับจากชุมชน', 'Community rankings')}</h2>
          </div>
          <div className="tierlist-browse-grid">
            {recentCommunityLists.map((list) => (
              <TierListCommunityCard
                key={list.id}
                list={list}
                titleById={getEntityMap(entityMaps, list.entityType)}
                pick={pick}
                primaryLabel={pick('เปิดอันดับ', 'Open ranking')}
                primaryTo={`/tierlist/play/${list.id}`}
                secondaryLabel={pick('รีมิกซ์', 'Remix')}
                onSecondaryClick={() => handleRemixList(list)}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
