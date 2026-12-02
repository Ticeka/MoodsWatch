import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { useUrlPage } from '@/shared/hooks/useUrlPage';
import toast from 'react-hot-toast';
import { CopyPlus, GitMerge, RefreshCw, ScanSearch, ListCollapse, GitPullRequest } from 'lucide-react';
import { AdminStatePanel } from '@/features/admin/components/AdminStatePanel';
import { EmptyState } from '@/shared/components/ui/EmptyState';
import { ErrorState } from '@/shared/components/ui/ErrorState';
import { SortSelect } from '@/shared/components/ui/SortSelect';
import {
  buildDuplicateCandidates,
  DUPLICATE_CANDIDATE_SELECT,
  DUPLICATE_STATUS_OPTIONS,
  mapDuplicateCandidate,
} from '@/shared/lib/duplicates';
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue';
import { supabase } from '@/shared/lib/supabase';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import '../styles/Admin.css';

const PAGE_SIZE = 40;

const TITLE_SCAN_SELECT = `
  id,
  slug,
  canonical_title,
  type,
  subtype,
  release_year,
  origin_country,
  popularity_score,
  cover_image,
  aliases:aliases_cache,
  source_refs:title_source_refs(provider, external_id)
`;

async function resolveMatchingDuplicateTitleIds(searchTerm) {
  if (!supabase) return [];

  const normalized = searchTerm.trim();
  if (!normalized) return [];

  const wildcard = `%${normalized}%`;
  const [titleRes, aliasRes] = await Promise.all([
    supabase
      .from('canonical_titles')
      .select('id')
      .or(`canonical_title.ilike.${wildcard},slug.ilike.${wildcard}`)
      .limit(150),
    supabase
      .from('title_aliases')
      .select('canonical_title_id')
      .ilike('alias', wildcard)
      .limit(150),
  ]);

  if (titleRes.error) throw titleRes.error;
  if (aliasRes.error) throw aliasRes.error;

  const ids = new Set();
  (titleRes.data || []).forEach((item) => ids.add(item.id));
  (aliasRes.data || []).forEach((item) => ids.add(item.canonical_title_id));
  return [...ids];
}

export function AdminDuplicates() {
  const { t, language } = useLanguage();
  const locale = language === 'th' ? 'th-TH' : 'en-US';
  const [candidates, setCandidates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [currentPage, setCurrentPage] = useUrlPage();
  const candidatesRequest = useRef(0);
  const [totalCandidates, setTotalCandidates] = useState(0);
  const [summary, setSummary] = useState({ total: 0, pending: 0, approved: 0, rejected: 0, merged: 0 });
  const [filters, setFilters] = useHistoryEntryState('admin.duplicates.filters', {
    searchTerm: '',
    status: 'pending',
    adultFilter: 'all',
  });
  const debouncedSearchTerm = useDebouncedValue(filters.searchTerm, 300);
  const [editorState, setEditorState] = useState({
    status: 'pending',
    reviewNote: '',
    primaryTitleId: '',
  });
  const totalPages = Math.max(1, Math.ceil(totalCandidates / PAGE_SIZE));

  const selectedCandidate = useMemo(
    () => candidates.find((candidate) => candidate.id === selectedId) || null,
    [candidates, selectedId]
  );

  const syncEditorState = useCallback((candidate) => {
    if (!candidate) {
      setEditorState({ status: 'pending', reviewNote: '', primaryTitleId: '' });
      return;
    }

    setEditorState({
      status: candidate.status,
      reviewNote: candidate.reviewNote || '',
      primaryTitleId: String(candidate.suggestedPrimaryTitleId || candidate.titleAId || ''),
    });
  }, []);

  const fetchCandidates = useCallback(async () => {
    const request = ++candidatesRequest.current;
    if (!supabase) {
      setErrorMessage(t('admin.duplicates.supabaseUnavailable'));
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    try {
      const matchingTitleIds = debouncedSearchTerm.trim()
        ? await resolveMatchingDuplicateTitleIds(debouncedSearchTerm)
        : null;
      if (request !== candidatesRequest.current) return;

      let query = supabase
        .from('duplicate_candidates')
        .select(DUPLICATE_CANDIDATE_SELECT, { count: 'planned' })
        .order('confidence', { ascending: false })
        .order('created_at', { ascending: false });

      if (filters.status !== 'all') {
        query = query.eq('status', filters.status);
      }

      if (matchingTitleIds) {
        if (matchingTitleIds.length === 0) {
          if (currentPage > 1) setCurrentPage(1, { replace: true });
          setCandidates([]);
          setSelectedId(null);
          setSummary({ total: 0, pending: 0, approved: 0, rejected: 0, merged: 0 });
          setTotalCandidates(0);
          syncEditorState(null);
          setIsLoading(false);
          return;
        }
        query = query.or(`title_a_id.in.(${matchingTitleIds.join(',')}),title_b_id.in.(${matchingTitleIds.join(',')})`);
      }

      if (filters.adultFilter === 'all') {
        const from = (currentPage - 1) * PAGE_SIZE;
        const buildStatusCountQuery = (statusValue) => {
          let statusQuery = supabase.from('duplicate_candidates').select('id', { count: 'planned', head: true });
          if (statusValue !== 'all') {
            statusQuery = statusQuery.eq('status', statusValue);
          }
          if (matchingTitleIds) {
            statusQuery = statusQuery.or(`title_a_id.in.(${matchingTitleIds.join(',')}),title_b_id.in.(${matchingTitleIds.join(',')})`);
          }
          return statusQuery;
        };

        const [{ data, count, error }, pendingRes, approvedRes, rejectedRes, mergedRes] = await Promise.all([
          query.range(from, from + PAGE_SIZE - 1),
          buildStatusCountQuery(filters.status === 'all' ? 'pending' : filters.status === 'pending' ? 'pending' : 'none'),
          buildStatusCountQuery(filters.status === 'all' ? 'approved' : filters.status === 'approved' ? 'approved' : 'none'),
          buildStatusCountQuery(filters.status === 'all' ? 'rejected' : filters.status === 'rejected' ? 'rejected' : 'none'),
          buildStatusCountQuery(filters.status === 'all' ? 'merged' : filters.status === 'merged' ? 'merged' : 'none'),
        ]);

        if (request !== candidatesRequest.current) return;
        const lastPage = Math.max(1, Math.ceil(count / PAGE_SIZE));
        if (count != null && currentPage > lastPage) {
          setCurrentPage(lastPage, { replace: true });
          return;
        }
        if (error) throw error;
        [pendingRes, approvedRes, rejectedRes, mergedRes].forEach((result) => {
          if (result.error) throw result.error;
        });

        const mapped = (data || []).map(mapDuplicateCandidate);
        const pendingCount = filters.status === 'all' || filters.status === 'pending' ? Number(pendingRes.count || 0) : 0;
        const approvedCount = filters.status === 'all' || filters.status === 'approved' ? Number(approvedRes.count || 0) : 0;
        const rejectedCount = filters.status === 'all' || filters.status === 'rejected' ? Number(rejectedRes.count || 0) : 0;
        const mergedCount = filters.status === 'all' || filters.status === 'merged' ? Number(mergedRes.count || 0) : 0;
        setCandidates(mapped);
        setTotalCandidates(count || 0);
        setSummary({
          total: filters.status === 'all' ? Number(count || 0) : Number(count || 0),
          pending: pendingCount,
          approved: approvedCount,
          rejected: rejectedCount,
          merged: mergedCount,
        });

        if (mapped.length === 0) {
          setSelectedId(null);
          syncEditorState(null);
          return;
        }

        const nextSelectedId = mapped.some((candidate) => candidate.id === selectedId)
          ? selectedId
          : mapped[0].id;
        setSelectedId(nextSelectedId);
        syncEditorState(mapped.find((candidate) => candidate.id === nextSelectedId));
        return;
      }

      const { data, error } = await query;
      if (request !== candidatesRequest.current) return;
      if (error) throw error;

      let mapped = (data || []).map(mapDuplicateCandidate);
      if (filters.adultFilter === 'adult') {
        mapped = mapped.filter((candidate) => candidate.titleA.isAdult || candidate.titleB.isAdult);
      } else if (filters.adultFilter === 'sfw') {
        mapped = mapped.filter((candidate) => !candidate.titleA.isAdult && !candidate.titleB.isAdult);
      }

      const lastPage = Math.max(1, Math.ceil(mapped.length / PAGE_SIZE));
      if (currentPage > lastPage) {
        setCurrentPage(lastPage, { replace: true });
        return;
      }
      const pagedCandidates = mapped.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
      setCandidates(pagedCandidates);
      setTotalCandidates(mapped.length);
      setSummary(mapped.reduce((acc, candidate) => {
        acc.total += 1;
        acc[candidate.status] += 1;
        return acc;
      }, { total: 0, pending: 0, approved: 0, rejected: 0, merged: 0 }));

      if (pagedCandidates.length === 0) {
        setSelectedId(null);
        syncEditorState(null);
        return;
      }

      const nextSelectedId = pagedCandidates.some((candidate) => candidate.id === selectedId)
        ? selectedId
        : pagedCandidates[0].id;
      setSelectedId(nextSelectedId);
      syncEditorState(pagedCandidates.find((candidate) => candidate.id === nextSelectedId));
    } catch (error) {
      if (request !== candidatesRequest.current) return;
      console.error('Failed to load duplicate candidates:', error);
      setErrorMessage(error.message || t('admin.duplicates.loadFailed'));
      toast.error(t('admin.duplicates.loadFailed'));
    } finally {
      if (request === candidatesRequest.current) setIsLoading(false);
    }
  }, [currentPage, debouncedSearchTerm, filters.adultFilter, filters.status, selectedId, setCurrentPage, syncEditorState, t]);

  useEffect(() => {
    fetchCandidates();
    return () => { candidatesRequest.current += 1; };
  }, [fetchCandidates]);

  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setCurrentPage(1, { replace: true });
  };

  useEffect(() => {
    syncEditorState(selectedCandidate);
  }, [selectedCandidate, syncEditorState]);

  const handleRunScan = async () => {
    if (!supabase) return;

    setIsScanning(true);
    try {
      const [{ data, error }, { data: adultData, error: adultError }] = await Promise.all([
        supabase
          .from('canonical_titles')
          .select(TITLE_SCAN_SELECT)
          .order('popularity_score', { ascending: false, nullsFirst: false })
          .limit(1500),
        supabase
          .from('canonical_titles')
          .select(TITLE_SCAN_SELECT)
          .eq('is_adult', true)
          .order('popularity_score', { ascending: false, nullsFirst: false })
          .limit(500),
      ]);

      if (error) throw error;
      if (adultError) throw adultError;

      const seenIds = new Set();
      const allRecords = [...(data || []), ...(adultData || [])].filter((record) => {
        if (seenIds.has(record.id)) return false;
        seenIds.add(record.id);
        return true;
      });

      const generated = buildDuplicateCandidates(
        allRecords.map((record) => ({
          id: record.id,
          slug: record.slug,
          canonicalTitle: record.canonical_title,
          type: record.subtype === 'manhwa' ? 'manhwa' : record.type,
          subtype: record.subtype,
          year: record.release_year,
          originCountry: record.origin_country || '',
          popularity: record.popularity_score || 0,
          cover: record.cover_image || '',
          aliases: (record.aliases || []).map((alias) => alias.alias).filter(Boolean),
          sourceRefs: (record.source_refs || []).map((ref) => ({
            provider: ref.provider,
            externalId: ref.external_id,
          })),
        }))
      );

      if (generated.length === 0) {
        toast(t('admin.duplicates.noScanCandidates'));
        setIsScanning(false);
        return;
      }

      const { error: upsertError } = await supabase
        .from('duplicate_candidates')
        .upsert(generated, { onConflict: 'title_a_id,title_b_id' });
      if (upsertError) throw upsertError;

      toast.success(t('admin.duplicates.scanUpserted', { count: generated.length }));
      await fetchCandidates();
    } catch (error) {
      console.error('Failed to run duplicate scan:', error);
      toast.error(t('admin.duplicates.scanFailed'));
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveReview = async (event) => {
    event.preventDefault();
    if (!supabase || !selectedCandidate) return;

    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('duplicate_candidates')
        .update({
          status: editorState.status,
          review_note: editorState.reviewNote.trim() || null,
          suggested_primary_title_id: Number(editorState.primaryTitleId) || null,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', selectedCandidate.id);
      if (error) throw error;

      toast.success(t('admin.duplicates.reviewUpdated'));
      await fetchCandidates();
    } catch (error) {
      console.error('Failed to save duplicate review:', error);
      toast.error(t('admin.duplicates.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleMerge = async () => {
    if (!supabase || !selectedCandidate) return;

    const primaryTitleId = Number(editorState.primaryTitleId);
    const duplicateTitleId = primaryTitleId === selectedCandidate.titleAId
      ? selectedCandidate.titleBId
      : selectedCandidate.titleAId;

    if (!primaryTitleId || !duplicateTitleId) {
      toast.error(t('admin.duplicates.selectPrimaryFirst'));
      return;
    }

    if (!window.confirm(t('admin.duplicates.confirmMerge'))) return;

    setIsSaving(true);
    try {
      const { error: approveError } = await supabase
        .from('duplicate_candidates')
        .update({
          status: 'approved',
          review_note: editorState.reviewNote.trim() || null,
          suggested_primary_title_id: primaryTitleId || null,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', selectedCandidate.id);
      if (approveError) throw approveError;

      const { data, error } = await supabase.rpc('admin_merge_duplicate_titles', {
        p_candidate_id: selectedCandidate.id,
        p_primary_title_id: primaryTitleId,
        p_duplicate_title_id: duplicateTitleId,
        p_note: editorState.reviewNote.trim() || null,
      });
      if (error) throw error;
      if (data?.ok !== true) throw new Error(t('admin.duplicates.mergeNotCompleted'));

      toast.success(t('admin.duplicates.mergeSuccess'));
      await fetchCandidates();
    } catch (error) {
      console.error('Failed to merge duplicate titles:', error);
      toast.error(error.message || t('admin.duplicates.mergeFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="admin-page-content animate-fade-in">
      <div className="admin-header">
        <div>
          <h1 style={{ fontSize: '2rem', marginBottom: 'var(--space-2)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <CopyPlus size={30} color="var(--primary-500)" />
            {t('admin.duplicates.pageTitle')}
          </h1>
          <p style={{ color: 'var(--text-secondary)' }}>{t('admin.duplicates.pageSubtitle')}</p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <button className="action-btn" type="button" onClick={fetchCandidates}>
            <RefreshCw size={16} style={{ marginRight: 8 }} />
            {t('admin.common.refresh')}
          </button>
          <button className="primary-btn" type="button" onClick={handleRunScan} disabled={isScanning}>
            <ScanSearch size={18} />
            {isScanning ? t('admin.duplicates.scanning') : t('admin.duplicates.runScan')}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-8)' }}>
        <div className="stat-card"><h3 className="stat-title">{t('admin.duplicates.statFiltered')}</h3><p className="stat-value" style={{ color: 'var(--primary-600)' }}>{summary.total}</p></div>
        <div className="stat-card"><h3 className="stat-title">{t('admin.duplicates.statPending')}</h3><p className="stat-value" style={{ color: '#f59e0b' }}>{summary.pending}</p></div>
        <div className="stat-card"><h3 className="stat-title">{t('admin.duplicates.statApproved')}</h3><p className="stat-value" style={{ color: '#3b82f6' }}>{summary.approved}</p></div>
        <div className="stat-card"><h3 className="stat-title">{t('admin.duplicates.statMerged')}</h3><p className="stat-value" style={{ color: '#10b981' }}>{summary.merged}</p></div>
      </div>

      <section className="glass-panel" style={{ marginBottom: 'var(--space-6)' }}>
        <div className="admin-form-grid" role="toolbar" aria-label={t('admin.duplicates.filtersToolbar')}>
          <label>
            <span className="form-label">{t('admin.duplicates.searchTitles')}</span>
            <input
              className="form-input"
              value={filters.searchTerm}
              onChange={(event) => changeFilter('searchTerm', event.target.value)}
              placeholder={t('admin.duplicates.searchPlaceholder')}
            />
          </label>
          <SortSelect
            value={filters.status}
            onChange={(value) => changeFilter('status', value)}
            label={t('admin.duplicates.filterStatus')}
            className="results-sorter"
          >
              <option value="all">{t('admin.duplicates.allStatuses')}</option>
              {DUPLICATE_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
          </SortSelect>
          <SortSelect
            value={filters.adultFilter}
            onChange={(value) => changeFilter('adultFilter', value)}
            label={t('admin.duplicates.filterAdult')}
            className="results-sorter"
          >
            <option value="all">{t('admin.duplicates.adultAll')}</option>
            <option value="adult">{t('admin.duplicates.adultOnly')}</option>
            <option value="sfw">{t('admin.duplicates.adultSfw')}</option>
          </SortSelect>
        </div>
      </section>

      <div className="admin-split-layout">
        <section className="admin-form-container">
          <div className="admin-panel-heading">
            <div>
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <ListCollapse size={20} color="var(--primary-500)" />
                {t('admin.duplicates.queueTitle')}
              </h2>
              <p>{t('admin.duplicates.queueHint')} {totalCandidates ? `(${totalCandidates.toLocaleString(locale)})` : ''}</p>
            </div>
          </div>

          {isLoading ? (
            <AdminStatePanel title={t('admin.duplicates.loadingTitle')} description={t('admin.duplicates.loadingHint')} />
          ) : errorMessage ? (
            <ErrorState message={errorMessage} onRetry={fetchCandidates} />
          ) : candidates.length === 0 ? (
            <EmptyState title={t('admin.duplicates.noResults')} message={t('admin.duplicates.noFilterResults')} />
          ) : (
            <>
              <div className="admin-list-stack">
                {candidates.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`admin-record-card ${selectedId === candidate.id ? 'active' : ''}`}
                    onClick={() => setSelectedId(candidate.id)}
                  >
                    <div className="admin-record-main">
                      <strong className="admin-queue-card-title">{candidate.titleA.name}</strong>
                      <span className="admin-queue-card-subtitle">{candidate.titleB.name}</span>
                      <div className="admin-chip-grid" style={{ gap: '0.5rem', marginTop: '0.35rem' }}>
                        <span className={`admin-queue-pill status-${candidate.status}`}>{candidate.statusLabel}</span>
                        <span className="admin-queue-pill">{candidate.confidence.toFixed(0)} {t('admin.duplicates.confidenceSuffix')}</span>
                        {candidate.heuristicFlags.slice(0, 2).map((flag) => (
                          <span key={flag} className="admin-queue-pill subtle">{flag}</span>
                        ))}
                      </div>
                      <span className="admin-clamp-2">{candidate.reason || t('admin.duplicates.noHeuristicDetail')}</span>
                    </div>
                    <div className="admin-record-meta">
                      <span>#{candidate.id}</span>
                      <span>{new Date(candidate.createdAt).toLocaleDateString(locale)}</span>
                    </div>
                  </button>
                ))}
              </div>

              {totalPages > 1 ? (
                <div className="admin-pagination">
                  <button className="action-btn" disabled={currentPage <= 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                    {t('common.previous')}
                  </button>
                  <span className="admin-list-summary">{t('common.page')} {currentPage} / {totalPages}</span>
                  <button className="action-btn" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
                    {t('common.next')}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>

        <section className="admin-form-container">
          <div className="admin-panel-heading">
            <div>
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <GitPullRequest size={20} color="var(--primary-500)" />
                {t('admin.duplicates.reviewTitle')}
              </h2>
              <p>{t('admin.duplicates.reviewHint')}</p>
            </div>
          </div>

          {!selectedCandidate ? (
            <AdminStatePanel title={t('admin.duplicates.noSelection')} description={t('admin.duplicates.noSelectionHint')} />
          ) : (
            <form className="glass-panel" onSubmit={handleSaveReview}>
              <div className="admin-debug-grid" style={{ marginTop: 0, marginBottom: 'var(--space-5)' }}>
                <div><span>{t('admin.duplicates.confidence')}</span><strong>{selectedCandidate.confidence.toFixed(0)}</strong></div>
                <div><span>{t('admin.duplicates.metaStatus')}</span><strong>{selectedCandidate.statusLabel}</strong></div>
                <div><span>{t('admin.duplicates.primarySuggestion')}</span><strong>#{selectedCandidate.suggestedPrimaryTitleId || '-'}</strong></div>
                <div><span>{t('admin.duplicates.flags')}</span><strong>{selectedCandidate.heuristicFlags.join(', ') || '-'}</strong></div>
              </div>

              <div className="admin-two-up" style={{ marginBottom: 'var(--space-5)' }}>
                <article className="admin-compare-card">
                  <div className="admin-compare-head">
                    <span className="admin-section-label">{t('admin.duplicates.optionA')}</span>
                    <span className={`admin-queue-pill ${Number(editorState.primaryTitleId) === selectedCandidate.titleAId ? 'status-approved' : 'subtle'}`}>
                      {Number(editorState.primaryTitleId) === selectedCandidate.titleAId ? t('admin.duplicates.labelPrimary') : t('admin.duplicates.labelCandidate')}
                    </span>
                  </div>
                  <div className="admin-preview-result-top admin-preview-result-top-compact">
                    <img src={selectedCandidate.titleA.cover} alt="" className="admin-preview-cover" />
                    <div className="admin-preview-copy">
                      <h3>{selectedCandidate.titleA.name}</h3>
                      <p>{selectedCandidate.titleA.canonicalTitle}</p>
                    </div>
                  </div>
                  <div className="admin-inline-kv-grid">
                    <div><span>{t('admin.duplicates.metaId')}</span><strong>#{selectedCandidate.titleA.id}</strong></div>
                    <div><span>{t('admin.duplicates.metaSlug')}</span><strong>{selectedCandidate.titleA.slug || '-'}</strong></div>
                    <div><span>{t('admin.duplicates.metaYear')}</span><strong>{selectedCandidate.titleA.year || '-'}</strong></div>
                    <div><span>{t('admin.duplicates.metaType')}</span><strong>{selectedCandidate.titleA.type || '-'}</strong></div>
                  </div>
                </article>

                <article className="admin-compare-card">
                  <div className="admin-compare-head">
                    <span className="admin-section-label">{t('admin.duplicates.optionB')}</span>
                    <span className={`admin-queue-pill ${Number(editorState.primaryTitleId) === selectedCandidate.titleBId ? 'status-approved' : 'subtle'}`}>
                      {Number(editorState.primaryTitleId) === selectedCandidate.titleBId ? t('admin.duplicates.labelPrimary') : t('admin.duplicates.labelCandidate')}
                    </span>
                  </div>
                  <div className="admin-preview-result-top admin-preview-result-top-compact">
                    <img src={selectedCandidate.titleB.cover} alt="" className="admin-preview-cover" />
                    <div className="admin-preview-copy">
                      <h3>{selectedCandidate.titleB.name}</h3>
                      <p>{selectedCandidate.titleB.canonicalTitle}</p>
                    </div>
                  </div>
                  <div className="admin-inline-kv-grid">
                    <div><span>{t('admin.duplicates.metaId')}</span><strong>#{selectedCandidate.titleB.id}</strong></div>
                    <div><span>{t('admin.duplicates.metaSlug')}</span><strong>{selectedCandidate.titleB.slug || '-'}</strong></div>
                    <div><span>{t('admin.duplicates.metaYear')}</span><strong>{selectedCandidate.titleB.year || '-'}</strong></div>
                    <div><span>{t('admin.duplicates.metaType')}</span><strong>{selectedCandidate.titleB.type || '-'}</strong></div>
                  </div>
                </article>
              </div>

              <div className="admin-preview-card admin-note-box" style={{ marginBottom: 'var(--space-5)' }}>
                <h3>{t('admin.duplicates.whyFlagged')}</h3>
                <p>{selectedCandidate.reason || t('admin.duplicates.noHeuristicDetail')}</p>
              </div>

              <div className="admin-form-grid">
                <label>
                  <span className="form-label">{t('admin.duplicates.reviewStatus')}</span>
                  <select
                    className="form-select"
                    value={editorState.status}
                    onChange={(event) => setEditorState((current) => ({ ...current, status: event.target.value }))}
                  >
                    {DUPLICATE_STATUS_OPTIONS.filter((option) => option.value !== 'merged').map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="form-label">{t('admin.duplicates.primaryToKeep')}</span>
                  <select
                    className="form-select"
                    value={editorState.primaryTitleId}
                    onChange={(event) => setEditorState((current) => ({ ...current, primaryTitleId: event.target.value }))}
                  >
                    <option value={selectedCandidate.titleAId}>{selectedCandidate.titleA.name} (#{selectedCandidate.titleAId})</option>
                    <option value={selectedCandidate.titleBId}>{selectedCandidate.titleB.name} (#{selectedCandidate.titleBId})</option>
                  </select>
                </label>
                <label className="admin-form-grid-wide">
                  <span className="form-label">{t('admin.duplicates.reviewNote')}</span>
                  <textarea
                    className="form-input"
                    rows={5}
                    value={editorState.reviewNote}
                    onChange={(event) => setEditorState((current) => ({ ...current, reviewNote: event.target.value }))}
                    placeholder={t('admin.duplicates.reviewNotePlaceholder')}
                  />
                </label>
              </div>

              <div className="admin-action-bar">
                <button className="action-btn" type="submit" disabled={isSaving}>
                  {isSaving ? t('admin.common.saving') : t('admin.duplicates.saveReview')}
                </button>
                <button
                  className="primary-btn"
                  type="button"
                  disabled={isSaving || editorState.status !== 'approved'}
                  onClick={handleMerge}
                >
                  <GitMerge size={18} />
                  {t('admin.duplicates.mergeApproved')}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

export default AdminDuplicates;
