import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { useUrlPage } from '@/shared/hooks/useUrlPage';
import toast from 'react-hot-toast';
import { Flag, RefreshCw } from 'lucide-react';
import { AdminStatePanel } from '@/features/admin/components/AdminStatePanel';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { EmptyState } from '@/shared/components/ui/EmptyState';
import { ErrorState } from '@/shared/components/ui/ErrorState';
import { SortSelect } from '@/shared/components/ui/SortSelect';
import {
  CONTENT_REPORT_ISSUE_OPTIONS,
  CONTENT_REPORT_SELECT,
  CONTENT_REPORT_STATUS_OPTIONS,
  mapContentReport,
} from '@/shared/lib/contentReports';
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue';
import { supabase } from '@/shared/lib/supabase';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import '../styles/Admin.css';

const PAGE_SIZE = 40;
const EMPTY_SUMMARY = { total: 0, open: 0, in_review: 0, resolved: 0, dismissed: 0 };

async function resolveMatchingTitleIds(searchTerm) {
  if (!supabase) return [];

  const normalized = searchTerm.trim();
  if (!normalized) return [];

  const wildcard = `%${normalized}%`;
  const [titleRes, aliasRes] = await Promise.all([
    supabase
      .from('canonical_titles')
      .select('id')
      .or(`canonical_title.ilike.${wildcard},slug.ilike.${wildcard}`)
      .limit(100),
    supabase
      .from('title_aliases')
      .select('canonical_title_id')
      .ilike('alias', wildcard)
      .limit(100),
  ]);

  if (titleRes.error) throw titleRes.error;
  if (aliasRes.error) throw aliasRes.error;

  const ids = new Set();
  (titleRes.data || []).forEach((item) => ids.add(item.id));
  (aliasRes.data || []).forEach((item) => ids.add(item.canonical_title_id));
  return [...ids];
}

function applyReportFilters(query, filters, matchingTitleIds = null) {
  let nextQuery = query;

  if (filters.issueType !== 'all') {
    nextQuery = nextQuery.eq('issue_type', filters.issueType);
  }

  if (filters.status !== 'all') {
    nextQuery = nextQuery.eq('status', filters.status);
  }

  if (filters.dateFrom) {
    nextQuery = nextQuery.gte('created_at', `${filters.dateFrom}T00:00:00`);
  }

  if (filters.dateTo) {
    nextQuery = nextQuery.lte('created_at', `${filters.dateTo}T23:59:59`);
  }

  if (Array.isArray(matchingTitleIds)) {
    nextQuery = matchingTitleIds.length > 0
      ? nextQuery.in('title_id', matchingTitleIds)
      : nextQuery.eq('title_id', -1);
  }

  return nextQuery;
}

function toSummaryRpcParams(filters, matchingTitleIds) {
  return {
    p_issue_type: filters.issueType ?? 'all',
    p_status: filters.status ?? 'all',
    p_date_from: filters.dateFrom ? `${filters.dateFrom}T00:00:00` : null,
    p_date_to: filters.dateTo ? `${filters.dateTo}T23:59:59` : null,
    p_title_ids: Array.isArray(matchingTitleIds) ? matchingTitleIds : null,
  };
}

function createUserMap(rows = []) {
  return new Map(rows.map((entry) => [entry.id, entry]));
}

export function AdminContentReports() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const locale = language === 'th' ? 'th-TH' : 'en-US';
  const [reports, setReports] = useState([]);
  const [staffOptions, setStaffOptions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [currentPage, setCurrentPage] = useUrlPage();
  const reportsRequest = useRef(0);
  const [totalReports, setTotalReports] = useState(0);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [filters, setFilters] = useHistoryEntryState('admin.reports.filters', {
    searchTerm: '',
    issueType: 'all',
    status: 'all',
    dateFrom: '',
    dateTo: '',
  });
  const debouncedSearchTerm = useDebouncedValue(filters.searchTerm, 300);
  const [editorState, setEditorState] = useState({
    status: 'open',
    assignedTo: '',
    internalNote: '',
  });
  const totalPages = Math.max(1, Math.ceil(totalReports / PAGE_SIZE));

  const selectedReport = useMemo(
    () => reports.find((report) => report.id === selectedId) || null,
    [reports, selectedId]
  );
  const staffUserMap = useMemo(() => createUserMap(staffOptions), [staffOptions]);

  const syncEditorState = useCallback((report) => {
    if (!report) {
      setEditorState({ status: 'open', assignedTo: '', internalNote: '' });
      return;
    }

    setEditorState({
      status: report.status,
      assignedTo: report.assignedTo || '',
      internalNote: report.internalNote || '',
    });
  }, []);

  const fetchStaffOptions = useCallback(async () => {
    if (!supabase) return;

    const { data, error } = await supabase
      .from('user_profiles')
      .select('id, name, role')
      .in('role', ['admin', 'editor'])
      .order('role', { ascending: true })
      .order('name', { ascending: true });

    if (error) throw error;
    setStaffOptions(data || []);
  }, []);

  const fetchReports = useCallback(async () => {
    const request = ++reportsRequest.current;
    if (!supabase) {
      setErrorMessage(t('admin.reports.supabaseUnavailable'));
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    try {
      const appliedFilters = {
        searchTerm: debouncedSearchTerm,
        issueType: filters.issueType,
        status: filters.status,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      };
      const matchingTitleIds = debouncedSearchTerm.trim()
        ? await resolveMatchingTitleIds(debouncedSearchTerm)
        : null;

      const from = (currentPage - 1) * PAGE_SIZE;
      const baseQueueQuery = applyReportFilters(
        supabase
          .from('content_reports')
          .select(CONTENT_REPORT_SELECT, { count: 'planned' })
          .order('created_at', { ascending: false }),
        appliedFilters,
        matchingTitleIds,
      ).range(from, from + PAGE_SIZE - 1);

      const [{ data: reportRows, count, error: reportError }, summaryRes] = await Promise.all([
        baseQueueQuery,
        supabase.rpc('admin_get_content_report_summary', toSummaryRpcParams(
          { ...appliedFilters, status: 'all' },
          matchingTitleIds,
        )),
      ]);

      if (request !== reportsRequest.current) return;
      const lastPage = Math.max(1, Math.ceil(count / PAGE_SIZE));
      if (count != null && currentPage > lastPage) {
        setCurrentPage(lastPage, { replace: true });
        return;
      }
      if (reportError) throw reportError;
      if (summaryRes.error) throw summaryRes.error;

      const relatedUserIds = new Set();
      (reportRows || []).forEach((row) => {
        if (row.reported_by) relatedUserIds.add(row.reported_by);
        if (row.assigned_to) relatedUserIds.add(row.assigned_to);
        if (row.resolved_by) relatedUserIds.add(row.resolved_by);
      });
      const userMap = new Map(staffUserMap);
      const missingUserIds = [...relatedUserIds].filter((id) => !userMap.has(id));
      if (missingUserIds.length > 0) {
        const { data: profileRows, error: profileError } = await supabase
          .from('user_profiles')
          .select('id, name, role')
          .in('id', missingUserIds);
        if (request !== reportsRequest.current) return;
        if (profileError) throw profileError;
        (profileRows || []).forEach((entry) => userMap.set(entry.id, entry));
      }

      const mappedReports = (reportRows || []).map((row) => mapContentReport(row, userMap));
      setReports(mappedReports);
      setTotalReports(count || 0);
      const summaryRow = Array.isArray(summaryRes.data) ? summaryRes.data[0] : summaryRes.data;
      setSummary({
        total: Number(summaryRow?.total || 0),
        open: Number(summaryRow?.open || 0),
        in_review: Number(summaryRow?.in_review || 0),
        resolved: Number(summaryRow?.resolved || 0),
        dismissed: Number(summaryRow?.dismissed || 0),
      });

      if (mappedReports.length === 0) {
        setSelectedId(null);
        syncEditorState(null);
        return;
      }

      const nextSelectedId = mappedReports.some((report) => report.id === selectedId)
        ? selectedId
        : mappedReports[0].id;
      setSelectedId(nextSelectedId);
      syncEditorState(mappedReports.find((report) => report.id === nextSelectedId));
    } catch (error) {
      if (request !== reportsRequest.current) return;
      console.error('Failed to load content reports:', error);
      setErrorMessage(error.message || t('admin.reports.loadFailed'));
      toast.error(t('admin.reports.loadFailed'));
    } finally {
      if (request === reportsRequest.current) setIsLoading(false);
    }
  }, [currentPage, debouncedSearchTerm, filters.dateFrom, filters.dateTo, filters.issueType, filters.status, selectedId, setCurrentPage, staffUserMap, syncEditorState, t]);

  useEffect(() => {
    fetchStaffOptions().catch((error) => {
      console.error('Failed to load staff options:', error);
      toast.error(t('admin.reports.loadFailed'));
    });
  }, [fetchStaffOptions, t]);

  useEffect(() => {
    fetchReports();
    return () => { reportsRequest.current += 1; };
  }, [fetchReports]);

  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setCurrentPage(1, { replace: true });
  };

  useEffect(() => {
    syncEditorState(selectedReport);
  }, [selectedReport, syncEditorState]);

  const handleSave = async (event) => {
    event.preventDefault();
    if (!supabase || !selectedReport) return;

    setIsSaving(true);
    try {
      const isClosed = editorState.status === 'resolved' || editorState.status === 'dismissed';
      const payload = {
        status: editorState.status,
        assigned_to: editorState.assignedTo || null,
        internal_note: editorState.internalNote.trim() || null,
        resolved_at: isClosed ? new Date().toISOString() : null,
        resolved_by: isClosed ? user?.id || null : null,
      };

      const { error } = await supabase
        .from('content_reports')
        .update(payload)
        .eq('id', selectedReport.id);

      if (error) throw error;

      toast.success(t('admin.reports.reportUpdated'));
      await fetchReports();
    } catch (error) {
      console.error('Failed to update report:', error);
      toast.error(t('admin.reports.updateFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="admin-page-content animate-fade-in">
      <div className="admin-header">
        <div>
          <h1 style={{ fontSize: '2rem', marginBottom: 'var(--space-2)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <Flag size={30} color="var(--primary-500)" />
            {t('admin.reports.pageTitle')}
          </h1>
          <p style={{ color: 'var(--text-secondary)' }}>{t('admin.reports.pageSubtitle')}</p>
        </div>
        <button className="action-btn" type="button" onClick={fetchReports}>
          <RefreshCw size={16} style={{ marginRight: 8 }} />
          {t('admin.common.refresh')}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-8)' }}>
        <div className="stat-card"><h3 className="stat-title">{t('admin.reports.statFiltered')}</h3><p className="stat-value" style={{ color: 'var(--primary-600)' }}>{summary.total}</p></div>
        <div className="stat-card"><h3 className="stat-title">{t('admin.reports.statOpen')}</h3><p className="stat-value" style={{ color: '#f59e0b' }}>{summary.open}</p></div>
        <div className="stat-card"><h3 className="stat-title">{t('admin.reports.statInReview')}</h3><p className="stat-value" style={{ color: '#3b82f6' }}>{summary.in_review}</p></div>
        <div className="stat-card"><h3 className="stat-title">{t('admin.reports.statResolved')}</h3><p className="stat-value" style={{ color: '#10b981' }}>{summary.resolved}</p></div>
      </div>

      <section className="glass-panel" style={{ marginBottom: 'var(--space-6)' }}>
        <div className="admin-form-grid" role="toolbar" aria-label={t('admin.reports.filtersToolbar')}>
          <label>
            <span className="form-label">{t('admin.reports.filterTitleSearch')}</span>
            <input
              className="form-input"
              value={filters.searchTerm}
              onChange={(event) => changeFilter('searchTerm', event.target.value)}
              placeholder={t('admin.reports.searchPlaceholder')}
            />
          </label>
          <SortSelect
            value={filters.issueType}
            onChange={(value) => changeFilter('issueType', value)}
            label={t('admin.reports.filterIssueType')}
            className="results-sorter"
          >
              <option value="all">{t('admin.reports.allIssueTypes')}</option>
              {CONTENT_REPORT_ISSUE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
          </SortSelect>
          <SortSelect
            value={filters.status}
            onChange={(value) => changeFilter('status', value)}
            label={t('admin.reports.filterStatus')}
            className="results-sorter"
          >
              <option value="all">{t('admin.reports.allStatuses')}</option>
              {CONTENT_REPORT_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
          </SortSelect>
          <label>
            <span className="form-label">{t('admin.reports.filterDateFrom')}</span>
            <input
              className="form-input"
              type="date"
              value={filters.dateFrom}
              onChange={(event) => changeFilter('dateFrom', event.target.value)}
            />
          </label>
          <label>
            <span className="form-label">{t('admin.reports.filterDateTo')}</span>
            <input
              className="form-input"
              type="date"
              value={filters.dateTo}
              onChange={(event) => changeFilter('dateTo', event.target.value)}
            />
          </label>
        </div>
      </section>

      <div className="admin-split-layout">
        <section className="admin-form-container">
          <div className="admin-panel-heading">
            <div>
              <h2>{t('admin.reports.queueTitle')}</h2>
              <p>{t('admin.reports.queueHint', { count: totalReports })}</p>
            </div>
          </div>

          {isLoading ? (
            <AdminStatePanel title={t('admin.reports.loadingTitle')} description={t('admin.reports.loadingHint')} />
          ) : errorMessage ? (
            <ErrorState message={errorMessage} onRetry={fetchReports} />
          ) : reports.length === 0 ? (
            <EmptyState title={t('admin.reports.noResultsTitle')} message={t('admin.reports.noResults')} />
          ) : (
            <>
              <div className="admin-list-stack">
                {reports.map((report) => (
                  <button
                    key={report.id}
                    type="button"
                    className={`admin-record-card ${selectedId === report.id ? 'active' : ''}`}
                    onClick={() => setSelectedId(report.id)}
                  >
                    <div className="admin-record-main">
                      <strong className="admin-queue-card-title">{report.title.name}</strong>
                      <span className="admin-queue-card-subtitle">{report.title.slug || report.title.canonicalTitle}</span>
                      <div className="admin-chip-grid" style={{ gap: '0.5rem', marginTop: '0.35rem' }}>
                        <span className={`admin-queue-pill status-${report.status}`}>{report.statusLabel}</span>
                        <span className="admin-queue-pill">{report.issueLabel}</span>
                        {report.assigneeName && <span className="admin-queue-pill subtle">{t('admin.reports.assignedLabel')}: {report.assigneeName}</span>}
                      </div>
                      <span className="admin-clamp-2">{report.description || t('admin.reports.noReporterNote')}</span>
                    </div>
                    <div className="admin-record-meta">
                      <span>#{report.id}</span>
                      <span>{new Date(report.createdAt).toLocaleDateString(locale)}</span>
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
              <h2>{t('admin.reports.detailTitle')}</h2>
              <p>{t('admin.reports.detailHint')}</p>
            </div>
          </div>

          {!selectedReport ? (
            <AdminStatePanel title={t('admin.reports.noSelection')} description={t('admin.reports.noSelectionHint')} />
          ) : (
            <form className="glass-panel" onSubmit={handleSave}>
              <div className="admin-preview-result admin-note-box" style={{ marginBottom: 'var(--space-5)' }}>
                <div className="admin-preview-result-top">
                  <div className="admin-preview-rank">#{selectedReport.id}</div>
                  <img src={selectedReport.title.cover} alt="" className="admin-preview-cover" />
                  <div className="admin-preview-copy">
                    <h3>{selectedReport.title.name}</h3>
                    <p className="admin-clamp-3">{selectedReport.description || t('admin.reports.noReporterNote')}</p>
                  </div>
                </div>
                <div className="admin-inline-kv-grid">
                  <div><span>{t('admin.reports.metaIssue')}</span><strong>{selectedReport.issueLabel}</strong></div>
                  <div><span>{t('admin.reports.metaSource')}</span><strong>{selectedReport.sourceContext}</strong></div>
                  <div><span>{t('admin.reports.metaReporter')}</span><strong>{selectedReport.reporterName}</strong></div>
                  <div><span>{t('admin.reports.metaAssignee')}</span><strong>{selectedReport.assigneeName || '-'}</strong></div>
                </div>
              </div>

                <div className="admin-inline-kv-grid admin-inline-kv-grid-wide" style={{ marginBottom: 'var(--space-5)' }}>
                  <div><span>{t('admin.reports.metaCanonicalTitle')}</span><strong>{selectedReport.title.canonicalTitle || '-'}</strong></div>
                  <div><span>{t('admin.reports.metaSlug')}</span><strong>{selectedReport.title.slug || '-'}</strong></div>
                  <div><span>{t('admin.reports.metaCreated')}</span><strong>{new Date(selectedReport.createdAt).toLocaleString(locale)}</strong></div>
                  <div><span>{t('admin.reports.metaResolved')}</span><strong>{selectedReport.resolvedAt ? new Date(selectedReport.resolvedAt).toLocaleString(locale) : '-'}</strong></div>
                </div>

              <div className="admin-form-grid">
                <label>
                  <span className="form-label">{t('admin.reports.filterStatus')}</span>
                  <select
                    className="form-select"
                    value={editorState.status}
                    onChange={(event) => setEditorState((current) => ({ ...current, status: event.target.value }))}
                  >
                    {CONTENT_REPORT_STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="form-label">{t('admin.reports.assignToStaff')}</span>
                  <select
                    className="form-select"
                    value={editorState.assignedTo}
                    onChange={(event) => setEditorState((current) => ({ ...current, assignedTo: event.target.value }))}
                  >
                    <option value="">{t('admin.reports.unassigned')}</option>
                    {staffOptions.map((option) => (
                      <option key={option.id} value={option.id}>{option.name || option.id}</option>
                    ))}
                  </select>
                </label>
                <label className="admin-form-grid-wide">
                  <span className="form-label">{t('admin.reports.internalNote')}</span>
                  <textarea
                    className="form-input"
                    value={editorState.internalNote}
                    onChange={(event) => setEditorState((current) => ({ ...current, internalNote: event.target.value }))}
                    placeholder={t('admin.reports.noteHint')}
                    rows={6}
                  />
                </label>
              </div>

              <div className="admin-action-bar">
                <button className="primary-btn" type="submit" disabled={isSaving}>
                  {isSaving ? t('admin.common.saving') : t('admin.reports.saveUpdate')}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

export default AdminContentReports;
