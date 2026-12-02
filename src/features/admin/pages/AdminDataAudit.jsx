import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHistoryEntryState } from '@/shared/hooks/useHistoryEntryState';
import { useUrlPage } from '@/shared/hooks/useUrlPage';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  ImageOff,
  Loader2,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Search,
  Square,
  WandSparkles,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/contexts/AuthContext';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/components/ui/Button';
import { AdminStatePanel } from '../components/AdminStatePanel';
import {
  AUDIT_FIELD_DEFS,
  AUDIT_FIELD_MAP,
  autoFixAdminTitleMissingData,
  fetchAdminDataAuditSnapshot,
  findReplacementCoverForTitle,
  quickAddAdminTitleReview,
  quickUpdateAdminTitleMissingFields,
  scanBrokenCoverImages,
} from '../api/adminDataAuditApi';
import '../styles/Admin.css';

const PAGE_SIZE = 20;

export function AdminDataAudit() {
  const { user } = useAuth();
  const { pick } = useLanguage();
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    incomplete: 0,
    complete: 0,
    averageCompleteness: 100,
    missingFieldCounts: {},
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const [typeFilter, setTypeFilter] = useHistoryEntryState('admin.audit.type', 'all');
  const [adultFilter, setAdultFilter] = useHistoryEntryState('admin.audit.adult', 'all');
  const [fieldFilter, setFieldFilter] = useHistoryEntryState('admin.audit.field', 'incomplete');
  const [searchQuery, setSearchQuery] = useHistoryEntryState('admin.audit.search', '');
  const [maxTitles, setMaxTitles] = useHistoryEntryState('admin.audit.limit', 200);
  const [page, setPage] = useUrlPage();

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [fixingIds, setFixingIds] = useState(() => new Set());
  const [brokenCoverIds, setBrokenCoverIds] = useState(() => new Set());
  const [hasScannedCovers, setHasScannedCovers] = useState(false);
  const [imageScanState, setImageScanState] = useState({ running: false, checked: 0, total: 0, brokenCount: 0 });
  const imageScanAbortRef = useRef(null);
  const [batchState, setBatchState] = useState({
    running: false,
    done: 0,
    total: 0,
    updated: 0,
    skipped: 0,
    errors: 0,
    currentTitle: '',
  });
  const batchAbortRef = useRef(null);

  // Quick-edit / Quick-review modal state
  const [modalItem, setModalItem] = useState(null);
  const [modalTab, setModalTab] = useState('fields');
  const [editForm, setEditForm] = useState({ cover_image: '', banner_image: '', trailer_url: '', synopsis: '' });
  const [coverPreviewState, setCoverPreviewState] = useState('idle'); // 'idle' | 'ok' | 'error'
  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [reviewForm, setReviewForm] = useState({ body: '', spoiler: false });
  const [isSavingModal, setIsSavingModal] = useState(false);

  const loadSnapshot = useCallback(async ({ silent = false, preserveBrokenCovers = false } = {}) => {
    if (!silent) setIsLoading(true);
    setErrorMessage('');
    try {
      const snapshot = await fetchAdminDataAuditSnapshot({ type: typeFilter, adultFilter, maxTitles });
      setItems(snapshot.items);
      setSummary(snapshot.summary);
      setSelectedIds(new Set());
      if (!preserveBrokenCovers) {
        setBrokenCoverIds(new Set());
        setHasScannedCovers(false);
      }
    } catch (error) {
      setErrorMessage(error?.message || pick('ไม่สามารถโหลดข้อมูลตรวจสอบได้', 'Failed to load audit snapshot'));
    } finally {
      setIsLoading(false);
    }
  }, [adultFilter, maxTitles, pick, typeFilter]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const changeFilter = (setter, value) => {
    setter(value);
    setPage(1, { replace: true });
  };

  const markBrokenCover = useCallback((id) => {
    setBrokenCoverIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const enrichedItems = useMemo(() => (
    items.map((item) => {
      if (!brokenCoverIds.has(item.id) || item.missingFields.includes('brokenCover') || item.missingFields.includes('cover')) {
        return item;
      }
      const nextMissing = ['brokenCover', ...item.missingFields];
      return {
        ...item,
        missingFields: nextMissing,
        canAutoFetch: true,
      };
    })
  ), [brokenCoverIds, items]);

  const effectiveSummary = useMemo(() => {
    const missingFieldCounts = { ...(summary.missingFieldCounts || {}), brokenCover: brokenCoverIds.size };
    let incomplete = 0;
    for (const item of enrichedItems) {
      if (item.missingFields.length > 0) incomplete += 1;
    }
    return {
      ...summary,
      incomplete,
      complete: enrichedItems.length - incomplete,
      missingFieldCounts,
    };
  }, [brokenCoverIds.size, enrichedItems, summary]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter((item) => {
      if (fieldFilter === 'incomplete' && item.missingFields.length === 0) return false;
      if (fieldFilter === 'complete' && item.missingFields.length > 0) return false;
      if (fieldFilter !== 'all' && fieldFilter !== 'incomplete' && fieldFilter !== 'complete') {
        if (!item.missingFields.includes(fieldFilter)) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.slug} ${item.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedItems, fieldFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(
    () => filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredItems, safePage],
  );

  const autoFixableOnPage = useMemo(
    () => pageItems.filter((item) => item.canAutoFetch),
    [pageItems],
  );

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    const pageAutoIds = autoFixableOnPage.map((item) => item.id);
    const allSelected = pageAutoIds.length > 0 && pageAutoIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        pageAutoIds.forEach((id) => next.delete(id));
      } else {
        pageAutoIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const getFieldLabel = useCallback((key) => {
    const def = AUDIT_FIELD_MAP[key];
    return def ? pick(def.labelTh, def.labelEn) : key;
  }, [pick]);

  const handleAutoFixSingle = async (item) => {
    if (!item?.canAutoFetch || fixingIds.has(item.id)) return;
    setFixingIds((prev) => new Set(prev).add(item.id));
    try {
      const result = await autoFixAdminTitleMissingData(item);
      if (result.updatedFields.length > 0) {
        const labels = result.updatedFields.map(getFieldLabel).join(', ');
        if (result.updatedFields.includes('brokenCover') || result.updatedFields.includes('cover')) {
          setBrokenCoverIds((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            return next;
          });
        }
        toast.success(pick(`อัปเดต "${item.title}" แล้ว: ${labels}`, `Updated "${item.title}": ${labels}`));
        await loadSnapshot({ silent: true, preserveBrokenCovers: true });
      } else if (result.errors.length > 0) {
        toast.error(result.errors[0]);
      } else {
        toast(pick(`ไม่พบข้อมูลเพิ่มเติมจากแหล่งภายนอกสำหรับ "${item.title}"`, `No new external data found for "${item.title}"`));
      }
    } catch (error) {
      toast.error(error?.message || pick('ดึงข้อมูลไม่สำเร็จ', 'Auto-fix failed'));
    } finally {
      setFixingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleScanBrokenCovers = async ({ keepFilter = false } = {}) => {
    if (imageScanState.running) return;
    const controller = new AbortController();
    imageScanAbortRef.current = controller;
    const withCoverCount = items.filter((item) => item.coverImage).length;
    setImageScanState({ running: true, checked: 0, total: withCoverCount, brokenCount: 0 });

    try {
      const broken = await scanBrokenCoverImages(items, {
        concurrency: 10,
        timeoutMs: 7000,
        signal: controller.signal,
        onProgress: ({ checked, total, brokenCount }) => {
          setImageScanState({ running: true, checked, total, brokenCount });
        },
      });
      if (!controller.signal.aborted) {
        setHasScannedCovers(true);
      }
      setBrokenCoverIds(broken);
      if (broken.size > 0) {
        if (!keepFilter) setFieldFilter('brokenCover');
        toast(pick(`ตรวจพบหน้าปกโหลดไม่ได้ ${broken.size} เรื่อง`, `Found ${broken.size} broken cover images`));
      } else if (!controller.signal.aborted) {
        toast.success(pick('ไม่พบหน้าปกที่โหลดไม่ได้ในชุดนี้', 'All scanned cover images loaded OK'));
      }
    } finally {
      imageScanAbortRef.current = null;
      setImageScanState((prev) => ({ ...prev, running: false }));
    }
  };

  const stopScanBrokenCovers = () => {
    imageScanAbortRef.current?.abort();
  };

  const handleBatchAutoFix = async () => {
    const targets = enrichedItems.filter((item) => selectedIds.has(item.id) && item.canAutoFetch);
    if (targets.length === 0) {
      toast.error(pick('กรุณาเลือกเรื่องที่รองรับการดึงอัตโนมัติอย่างน้อย 1 เรื่อง', 'Select at least 1 auto-fixable title'));
      return;
    }

    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBatchState({
      running: true,
      done: 0,
      total: targets.length,
      updated: 0,
      skipped: 0,
      errors: 0,
      currentTitle: targets[0]?.title || '',
    });

    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;

    for (let i = 0; i < targets.length; i += 1) {
      if (controller.signal.aborted) break;
      const item = targets[i];
      setBatchState((prev) => ({ ...prev, currentTitle: item.title }));
      setFixingIds((prev) => new Set(prev).add(item.id));
      try {
        const result = await autoFixAdminTitleMissingData(item, { signal: controller.signal });
        if (result.updatedFields.length > 0) {
          updatedCount += 1;
          if (result.updatedFields.includes('brokenCover') || result.updatedFields.includes('cover')) {
            setBrokenCoverIds((prev) => {
              const next = new Set(prev);
              next.delete(item.id);
              return next;
            });
          }
        } else if (result.errors.length > 0) {
          errorCount += 1;
        } else {
          skippedCount += 1;
        }
      } catch {
        if (controller.signal.aborted) break;
        errorCount += 1;
      } finally {
        setFixingIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
      setBatchState({
        running: true,
        done: i + 1,
        total: targets.length,
        updated: updatedCount,
        skipped: skippedCount,
        errors: errorCount,
        currentTitle: item.title,
      });
      if (i < targets.length - 1 && !controller.signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
    }

    const wasAborted = controller.signal.aborted;
    batchAbortRef.current = null;
    setBatchState((prev) => ({ ...prev, running: false }));
    toast.success(
      wasAborted
        ? pick(`หยุดการอัปเดตแล้ว (อัปเดตสำเร็จ ${updatedCount} เรื่อง)`, `Stopped (updated ${updatedCount} titles)`)
        : pick(`อัปเดตเสร็จสิ้น: สำเร็จ ${updatedCount} จาก ${targets.length} เรื่อง`, `Done: updated ${updatedCount}/${targets.length} titles`),
    );
    await loadSnapshot({ silent: true, preserveBrokenCovers: true });
  };

  const stopBatchAutoFix = () => {
    batchAbortRef.current?.abort();
  };

  const handleFindReplacementCoverInModal = async () => {
    if (!modalItem || isSearchingCover) return;
    setIsSearchingCover(true);
    try {
      const found = await findReplacementCoverForTitle({
        ...modalItem,
        coverImage: editForm.cover_image || modalItem.coverImage,
      });
      if (found?.coverUrl) {
        setCoverPreviewState('idle');
        setEditForm((prev) => ({
          ...prev,
          cover_image: found.coverUrl,
          banner_image: prev.banner_image || found.bannerUrl || '',
          synopsis: prev.synopsis || found.description || '',
        }));
        toast.success(
          pick(
            `พบรูปปกที่ใช้งานได้จาก ${found.source} แล้ว กดบันทึกเพื่ออัปเดต`,
            `Found working cover from ${found.source}`,
          ),
        );
      } else {
        toast.error(
          pick(
            'ไม่พบรูปปกสำรองที่ตรงชื่อเรื่องจากแหล่งภายนอก กรุณาวางลิงก์รูปใหม่ด้วยตนเอง',
            'No matching replacement cover found automatically',
          ),
        );
      }
    } catch (error) {
      toast.error(error?.message || pick('ค้นหารูปปกสำรองไม่สำเร็จ', 'Failed to search replacement cover'));
    } finally {
      setIsSearchingCover(false);
    }
  };

  const openQuickModal = (item, initialTab = 'fields') => {
    setModalItem(item);
    setModalTab(initialTab);
    setEditForm({
      cover_image: item.coverImage || '',
      banner_image: item.bannerImage || '',
      trailer_url: item.trailerUrl || '',
      synopsis: item.synopsis || '',
    });
    setCoverPreviewState(item.coverImage ? 'idle' : 'idle');
    setReviewForm({ body: '', spoiler: false });
  };

  const closeQuickModal = () => {
    if (isSavingModal) return;
    setModalItem(null);
  };

  const handleSaveQuickFields = async (event) => {
    event.preventDefault();
    if (!modalItem) return;
    setIsSavingModal(true);
    try {
      await quickUpdateAdminTitleMissingFields(modalItem.id, editForm);
      if (editForm.cover_image.trim() && coverPreviewState !== 'error') {
        setBrokenCoverIds((prev) => {
          const next = new Set(prev);
          next.delete(modalItem.id);
          return next;
        });
      }
      toast.success(pick('บันทึกข้อมูลเรื่องเรียบร้อยแล้ว', 'Title fields updated'));
      setModalItem(null);
      await loadSnapshot({ silent: true, preserveBrokenCovers: true });
    } catch (error) {
      toast.error(error?.message || pick('บันทึกข้อมูลไม่สำเร็จ', 'Failed to update title'));
    } finally {
      setIsSavingModal(false);
    }
  };

  const handleSaveQuickReview = async (event) => {
    event.preventDefault();
    if (!modalItem || !user?.id) return;
    if (!reviewForm.body.trim()) {
      toast.error(pick('กรุณาพิมพ์ข้อความรีวิว', 'Please write a review'));
      return;
    }
    setIsSavingModal(true);
    try {
      await quickAddAdminTitleReview({
        titleId: modalItem.id,
        userId: user.id,
        body: reviewForm.body,
        spoiler: reviewForm.spoiler,
      });
      toast.success(pick('เพิ่มรีวิวเรียบร้อยแล้ว', 'Review added'));
      setModalItem(null);
      await loadSnapshot({ silent: true });
    } catch (error) {
      toast.error(error?.message || pick('เพิ่มรีวิวไม่สำเร็จ', 'Failed to add review'));
    } finally {
      setIsSavingModal(false);
    }
  };

  const allOnPageSelected = autoFixableOnPage.length > 0
    && autoFixableOnPage.every((item) => selectedIds.has(item.id));

  return (
    <div className="admin-page-content audit-page">
      <div className="admin-header audit-header">
        <div>
          <h1 className="audit-title">
            <ClipboardCheck size={24} aria-hidden="true" />
            {pick('ตรวจสอบข้อมูลที่ขาด', 'Catalog Data Audit')}
          </h1>
          <p className="admin-subtitle">
            {pick(
              'ตรวจเช็กว่าแต่ละเรื่องขาดหน้าปก ตัวละคร รูปตัวละคร รีวิว เรื่องย่อ หรือตัวอย่าง พร้อมดึงอัปเดตและแก้ไขได้ทันที',
              'Inspect missing covers, characters, reviews, synopses, and trailers per title, then auto-fetch or quick-fix them.',
            )}
          </p>
        </div>
        <div className="audit-header-actions">
          <select
            className="audit-select"
            value={maxTitles}
            onChange={(event) => changeFilter(setMaxTitles, Number(event.target.value))}
            aria-label={pick('จำนวนเรื่องที่สแกน', 'Scan limit')}
          >
            <option value={200}>{pick('สแกน 200 เรื่องยอดนิยม', 'Scan top 200')}</option>
            <option value={500}>{pick('สแกน 500 เรื่องยอดนิยม', 'Scan top 500')}</option>
            <option value={1000}>{pick('สแกน 1,000 เรื่องยอดนิยม', 'Scan top 1,000')}</option>
            <option value={5000}>{pick('สแกนทั้งหมด (สูงสุด 5,000)', 'Scan all (up to 5,000)')}</option>
          </select>
          {imageScanState.running ? (
            <Button variant="secondary" size="sm" onClick={stopScanBrokenCovers} icon={<Square size={14} />}>
              {pick(`หยุดตรวจรูป (${imageScanState.checked}/${imageScanState.total})`, `Stop (${imageScanState.checked}/${imageScanState.total})`)}
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleScanBrokenCovers()}
              disabled={isLoading || batchState.running || items.length === 0}
              icon={<ImageOff size={15} />}
            >
              {pick('ตรวจรูปโหลดไม่ได้', 'Scan broken covers')}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => loadSnapshot()}
            disabled={isLoading || batchState.running || imageScanState.running}
            icon={<RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />}
          >
            {pick('สแกนใหม่', 'Rescan')}
          </Button>
        </div>
      </div>

      {/* Summary KPI Grid */}
      <div className="audit-kpi-grid">
        <div className="audit-kpi-card">
          <span className="audit-kpi-label">{pick('เรื่องที่ตรวจสอบ', 'Audited Titles')}</span>
          <strong className="audit-kpi-value">{effectiveSummary.total.toLocaleString()}</strong>
        </div>
        <div className="audit-kpi-card audit-kpi-card--warn">
          <span className="audit-kpi-label">{pick('ข้อมูลยังไม่ครบ', 'Incomplete')}</span>
          <strong className="audit-kpi-value">{effectiveSummary.incomplete.toLocaleString()}</strong>
        </div>
        <div className="audit-kpi-card audit-kpi-card--ok">
          <span className="audit-kpi-label">{pick('ข้อมูลครบถ้วน', 'Complete')}</span>
          <strong className="audit-kpi-value">{effectiveSummary.complete.toLocaleString()}</strong>
        </div>
        <div className="audit-kpi-card">
          <span className="audit-kpi-label">{pick('ความสมบูรณ์เฉลี่ย', 'Avg Completeness')}</span>
          <strong className="audit-kpi-value">{effectiveSummary.averageCompleteness}%</strong>
        </div>
      </div>

      {/* Missing-Field Filter Chips */}
      <div className="audit-chip-bar" role="group" aria-label={pick('กรองตามข้อมูลที่ขาด', 'Filter by missing field')}>
        <button
          type="button"
          className={`audit-chip ${fieldFilter === 'incomplete' ? 'is-active' : ''}`}
          onClick={() => changeFilter(setFieldFilter, 'incomplete')}
        >
          {pick('ทั้งหมดที่ขาด', 'All Incomplete')}
          <span className="audit-chip-count">{effectiveSummary.incomplete}</span>
        </button>
        {AUDIT_FIELD_DEFS.map((field) => {
          const count = effectiveSummary.missingFieldCounts?.[field.key] || 0;
          return (
            <button
              key={field.key}
              type="button"
              className={`audit-chip ${fieldFilter === field.key ? 'is-active' : ''}`}
              onClick={() => {
                changeFilter(setFieldFilter, field.key);
                if (
                  field.key === 'brokenCover'
                  && !hasScannedCovers
                  && !imageScanState.running
                  && !isLoading
                  && items.length > 0
                ) {
                  handleScanBrokenCovers({ keepFilter: true });
                }
              }}
            >
              {field.key === 'brokenCover'
                ? pick(field.labelTh, field.labelEn)
                : pick(`ขาด${field.labelTh}`, `No ${field.labelEn}`)}
              <span className="audit-chip-count">{count}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`audit-chip ${fieldFilter === 'complete' ? 'is-active' : ''}`}
          onClick={() => changeFilter(setFieldFilter, 'complete')}
        >
          {pick('ครบถ้วนแล้ว', 'Complete')}
          <span className="audit-chip-count">{effectiveSummary.complete}</span>
        </button>
      </div>

      {/* Search + Type + Batch Controls */}
      <div className="audit-toolbar">
        <div className="audit-search-wrap">
          <Search size={16} className="audit-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="audit-search-input"
            value={searchQuery}
            onChange={(event) => changeFilter(setSearchQuery, event.target.value)}
            placeholder={pick('ค้นหาชื่อเรื่อง หรือ slug...', 'Search title or slug...')}
          />
        </div>

        <select
          className="audit-select"
          value={adultFilter}
          onChange={(event) => changeFilter(setAdultFilter, event.target.value)}
          aria-label={pick('ระดับเนื้อหา', 'Content rating')}
        >
          <option value="all">{pick('ทั้งหมด (ทั่วไป + 18+)', 'All (SFW + 18+)')}</option>
          <option value="sfw">{pick('เฉพาะทั่วไป (SFW)', 'SFW only')}</option>
          <option value="adult">{pick('เฉพาะฝั่ง 18+', '18+ only')}</option>
        </select>

        <select
          className="audit-select"
          value={typeFilter}
          onChange={(event) => changeFilter(setTypeFilter, event.target.value)}
          aria-label={pick('ประเภทสื่อ', 'Media type')}
        >
          <option value="all">{pick('ทุกประเภท', 'All types')}</option>
          <option value="anime">{pick('อนิเมะ', 'Anime')}</option>
          <option value="manga">{pick('มังงะ', 'Manga')}</option>
          <option value="manhwa">{pick('มันฮวา', 'Manhwa')}</option>
        </select>

        <div className="audit-batch-actions">
          <label className="audit-select-all">
            <input
              type="checkbox"
              checked={allOnPageSelected}
              onChange={toggleSelectAllOnPage}
              disabled={batchState.running || autoFixableOnPage.length === 0}
            />
            <span>{pick('เลือกหน้านี้', 'Select page')}</span>
          </label>

          {batchState.running ? (
            <Button variant="secondary" size="sm" onClick={stopBatchAutoFix} icon={<Square size={14} />}>
              {pick(`หยุด (${batchState.done}/${batchState.total})`, `Stop (${batchState.done}/${batchState.total})`)}
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              onClick={handleBatchAutoFix}
              disabled={selectedIds.size === 0}
              icon={<WandSparkles size={15} />}
            >
              {pick(`ดึงอัปเดตที่เลือก (${selectedIds.size})`, `Auto-fix selected (${selectedIds.size})`)}
            </Button>
          )}
        </div>
      </div>

      {imageScanState.running && (
        <div className="audit-batch-progress" role="status">
          <div className="audit-batch-progress-head">
            <span>{pick(`กำลังทดสอบโหลดรูปหน้าปก ${imageScanState.checked} / ${imageScanState.total} เรื่อง...`, `Checking cover images ${imageScanState.checked} / ${imageScanState.total}...`)}</span>
            <span>{pick(`พบรูปเสียแล้ว ${imageScanState.brokenCount} เรื่อง`, `Broken found: ${imageScanState.brokenCount}`)}</span>
          </div>
          <div className="audit-progress-track">
            <div
              className="audit-progress-fill"
              style={{ width: `${imageScanState.total ? Math.round((imageScanState.checked / imageScanState.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {batchState.running && (
        <div className="audit-batch-progress" role="status">
          <div className="audit-batch-progress-head">
            <span>
              {pick(
                `กำลังดึงและอัปเดตข้อมูล ${batchState.done} / ${batchState.total} เรื่อง${batchState.currentTitle ? ` (${batchState.currentTitle})` : ''}...`,
                `Updating ${batchState.done} / ${batchState.total}${batchState.currentTitle ? ` (${batchState.currentTitle})` : ''}...`,
              )}
            </span>
            <span>
              {pick(
                `สำเร็จ ${batchState.updated} • ไม่พบจากต้นทาง ${batchState.skipped} • ผิดพลาด ${batchState.errors}`,
                `Updated ${batchState.updated} • Not found ${batchState.skipped} • Errors ${batchState.errors}`,
              )}
            </span>
          </div>
          <div className="audit-progress-track">
            <div
              className="audit-progress-fill"
              style={{ width: `${batchState.total ? Math.round((batchState.done / batchState.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Results List */}
      {isLoading ? (
        <AdminStatePanel
          title={pick('กำลังตรวจสอบข้อมูลทุกเรื่อง...', 'Auditing catalog titles...')}
          description={pick('กำลังตรวจหน้าปก ตัวละคร รีวิว เรื่องย่อ และข้อมูลอื่น ๆ', 'Checking covers, characters, reviews, synopses, and more')}
        />
      ) : errorMessage ? (
        <AdminStatePanel
          tone="error"
          title={pick('โหลดข้อมูลไม่สำเร็จ', 'Audit failed')}
          description={errorMessage}
          actionLabel={pick('ลองใหม่', 'Retry')}
          onAction={() => loadSnapshot()}
        />
      ) : pageItems.length === 0 ? (
        <AdminStatePanel
          title={pick('ไม่พบรายการตามตัวกรองนี้', 'No titles match this filter')}
          description={pick('ลองเปลี่ยนตัวกรองหรือคำค้นหาเพื่อดูรายการอื่น', 'Try another filter or search query')}
        />
      ) : (
        <>
          <div className="audit-list">
            {pageItems.map((item) => {
              const isFixing = fixingIds.has(item.id);
              const isSelected = selectedIds.has(item.id);
              const isComplete = item.missingFields.length === 0;
              return (
                <article key={item.id} className={`audit-row ${isComplete ? 'is-complete' : ''}`}>
                  <div className="audit-row-check">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={!item.canAutoFetch || batchState.running}
                      onChange={() => toggleSelect(item.id)}
                      aria-label={pick(`เลือก ${item.title}`, `Select ${item.title}`)}
                    />
                  </div>

                  <div className="audit-row-thumb">
                    {item.coverImage && !brokenCoverIds.has(item.id) ? (
                      <img
                        src={item.coverImage}
                        alt={item.title}
                        loading="lazy"
                        onError={() => markBrokenCover(item.id)}
                      />
                    ) : (
                      <span
                        className="audit-thumb-missing"
                        title={brokenCoverIds.has(item.id) ? pick('รูปหน้าปกโหลดไม่ได้', 'Broken cover image') : pick('ไม่มีหน้าปก', 'Missing cover')}
                      >
                        <ImageOff size={18} aria-hidden="true" />
                      </span>
                    )}
                  </div>

                  <div className="audit-row-body">
                    <div className="audit-row-head">
                      <Link to={`/title/${item.slug}`} className="audit-row-title" target="_blank" rel="noreferrer">
                        {item.title}
                      </Link>
                      <span className="audit-type-pill">{item.subtype || item.type}</span>
                      {item.isAdult && <span className="audit-adult-pill">18+</span>}
                      {item.providers.length > 0 ? (
                        item.providers.map((provider) => (
                          <span key={provider} className="audit-provider-pill">{provider}</span>
                        ))
                      ) : (
                        <span className="audit-provider-pill is-manual">manual</span>
                      )}
                    </div>

                    <div className="audit-row-meter">
                      <div className="audit-meter-track">
                        <div
                          className={`audit-meter-fill ${item.completenessPct >= 90 ? 'is-high' : item.completenessPct >= 60 ? 'is-mid' : 'is-low'}`}
                          style={{ width: `${item.completenessPct}%` }}
                        />
                      </div>
                      <span className="audit-meter-label">{item.completenessPct}%</span>
                      <span className="audit-meta-counts">
                        {pick(
                          `ตัวละคร ${item.counts.characters} • รีวิว ${item.counts.reviews} • มู้ด ${item.counts.moods}`,
                          `Chars ${item.counts.characters} • Reviews ${item.counts.reviews} • Moods ${item.counts.moods}`,
                        )}
                      </span>
                    </div>

                    <div className="audit-missing-badges">
                      {isComplete ? (
                        <span className="audit-badge-ok">
                          <CheckCircle2 size={13} aria-hidden="true" />
                          {pick('ข้อมูลครบถ้วน', 'Complete')}
                        </span>
                      ) : (
                        item.missingFields.map((fieldKey) => (
                          <span
                            key={fieldKey}
                            className={`audit-missing-badge ${fieldKey === 'cover' || fieldKey === 'brokenCover' || fieldKey === 'characters' ? 'is-critical' : ''}`}
                          >
                            <AlertCircle size={12} aria-hidden="true" />
                            {fieldKey === 'brokenCover'
                              ? pick(AUDIT_FIELD_MAP[fieldKey]?.labelTh, AUDIT_FIELD_MAP[fieldKey]?.labelEn)
                              : pick(`ขาด${AUDIT_FIELD_MAP[fieldKey]?.labelTh || fieldKey}`, `Missing ${AUDIT_FIELD_MAP[fieldKey]?.labelEn || fieldKey}`)}
                            {fieldKey === 'characterImages' && ` (${item.counts.charactersMissingImage})`}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="audit-row-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!item.canAutoFetch || isFixing || batchState.running}
                      onClick={() => handleAutoFixSingle(item)}
                      title={item.canAutoFetch
                        ? pick('ดึงข้อมูลที่ขาดจากแหล่งภายนอกอัตโนมัติ', 'Auto-fetch missing fields')
                        : pick('ไม่มีแหล่งข้อมูลอัตโนมัติ (แก้ไขด้วยมือหรือเพิ่มรีวิวแทน)', 'No auto-fetch source available')}
                      icon={isFixing ? <Loader2 size={14} className="animate-spin" /> : <WandSparkles size={14} />}
                    >
                      {pick('ดึงอัปเดต', 'Auto-fix')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openQuickModal(item, item.missingFields.length === 1 && item.missingFields[0] === 'reviews' ? 'review' : 'fields')}
                      icon={item.missingFields.includes('reviews') && item.missingFields.length === 1 ? <MessageSquarePlus size={14} /> : <Pencil size={14} />}
                    >
                      {pick('แก้ด่วน', 'Quick fix')}
                    </Button>
                    <Link
                      to={`/admin/titles/${item.id}`}
                      state={{ fromAdminCatalog: true }}
                      className="btn btn-ghost btn-sm audit-full-edit-link"
                      title={pick('เปิดหน้าแก้ไขเต็ม', 'Open full editor')}
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="audit-pagination">
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage(Math.max(1, safePage - 1))}
              >
                {pick('ก่อนหน้า', 'Previous')}
              </Button>
              <span className="audit-page-info">
                {pick(`หน้า ${safePage} / ${totalPages} (${filteredItems.length} เรื่อง)`, `Page ${safePage} / ${totalPages} (${filteredItems.length} titles)`)}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage(Math.min(totalPages, safePage + 1))}
              >
                {pick('ถัดไป', 'Next')}
              </Button>
            </div>
          )}
        </>
      )}

      {/* Quick-Edit / Quick-Review Modal */}
      {modalItem && (
        <div className="audit-modal-backdrop" onClick={closeQuickModal} role="presentation">
          <div
            className="audit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-quick-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="audit-modal-head">
              <div>
                <h2 id="audit-quick-modal-title">{modalItem.title}</h2>
                <p className="audit-modal-sub">
                  {pick('แก้ไขข้อมูลที่ขาดหรือเพิ่มรีวิวได้ทันที', 'Quickly fill missing fields or add a review')}
                </p>
              </div>
              <button type="button" className="audit-modal-close" onClick={closeQuickModal} aria-label={pick('ปิด', 'Close')}>
                <X size={18} />
              </button>
            </div>

            <div className="audit-modal-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={modalTab === 'fields'}
                className={`audit-modal-tab ${modalTab === 'fields' ? 'is-active' : ''}`}
                onClick={() => setModalTab('fields')}
              >
                <Pencil size={14} aria-hidden="true" />
                {pick('แก้ไขข้อมูลเรื่อง', 'Edit fields')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modalTab === 'review'}
                className={`audit-modal-tab ${modalTab === 'review' ? 'is-active' : ''}`}
                onClick={() => setModalTab('review')}
              >
                <MessageSquarePlus size={14} aria-hidden="true" />
                {pick(`เพิ่มรีวิว (${modalItem.counts.reviews})`, `Add review (${modalItem.counts.reviews})`)}
              </button>
            </div>

            {modalTab === 'fields' ? (
              <form className="audit-modal-form" onSubmit={handleSaveQuickFields}>
                <div className="audit-field">
                  <div className="audit-field-head">
                    <label htmlFor="audit-cover-url-input">{pick('ลิงก์รูปหน้าปก (Cover URL)', 'Cover Image URL')}</label>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isSearchingCover || isSavingModal}
                      onClick={handleFindReplacementCoverInModal}
                      icon={isSearchingCover ? <Loader2 size={13} className="animate-spin" /> : <WandSparkles size={13} />}
                    >
                      {pick('ค้นหารูปปกสำรอง', 'Find working cover')}
                    </Button>
                  </div>
                  <input
                    id="audit-cover-url-input"
                    type="url"
                    value={editForm.cover_image}
                    onChange={(e) => {
                      setCoverPreviewState('idle');
                      setEditForm((prev) => ({ ...prev, cover_image: e.target.value }));
                    }}
                    placeholder="https://..."
                  />
                </div>
                {editForm.cover_image.trim() && (
                  <div className="audit-cover-preview">
                    {coverPreviewState !== 'error' ? (
                      <img
                        src={editForm.cover_image.trim()}
                        alt=""
                        className="audit-cover-preview-img"
                        onLoad={() => setCoverPreviewState('ok')}
                        onError={() => setCoverPreviewState('error')}
                      />
                    ) : (
                      <span className="audit-thumb-missing audit-cover-preview-img">
                        <ImageOff size={18} aria-hidden="true" />
                      </span>
                    )}
                    <span className={`audit-cover-preview-status is-${coverPreviewState}`}>
                      {coverPreviewState === 'ok'
                        ? pick('โหลดรูปได้ปกติ', 'Image loaded OK')
                        : coverPreviewState === 'error'
                          ? pick('โหลดรูปนี้ไม่ได้ (ลิงก์เสียหรือถูกบล็อก)', 'Image failed to load')
                          : pick('กำลังทดสอบโหลดรูป...', 'Checking image...')}
                    </span>
                  </div>
                )}
                <label className="audit-field">
                  <span>{pick('ลิงก์รูปแบนเนอร์ (Banner URL)', 'Banner Image URL')}</span>
                  <input
                    type="url"
                    value={editForm.banner_image}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, banner_image: e.target.value }))}
                    placeholder="https://..."
                  />
                </label>
                {modalItem.type === 'anime' && (
                  <label className="audit-field">
                    <span>{pick('ลิงก์ตัวอย่าง (Trailer URL)', 'Trailer URL')}</span>
                    <input
                      type="url"
                      value={editForm.trailer_url}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, trailer_url: e.target.value }))}
                      placeholder="https://www.youtube.com/watch?v=..."
                    />
                  </label>
                )}
                <label className="audit-field">
                  <span>{pick('เรื่องย่อ (Synopsis)', 'Synopsis')}</span>
                  <textarea
                    rows={4}
                    value={editForm.synopsis}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, synopsis: e.target.value }))}
                    placeholder={pick('ใส่เรื่องย่อของเรื่องนี้...', 'Enter title synopsis...')}
                  />
                </label>
                <div className="audit-modal-footer">
                  <Button type="button" variant="ghost" size="sm" onClick={closeQuickModal}>
                    {pick('ยกเลิก', 'Cancel')}
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={isSavingModal}>
                    {isSavingModal ? pick('กำลังบันทึก...', 'Saving...') : pick('บันทึกการแก้ไข', 'Save changes')}
                  </Button>
                </div>
              </form>
            ) : (
              <form className="audit-modal-form" onSubmit={handleSaveQuickReview}>
                <label className="audit-field">
                  <span>{pick('เขียนรีวิวสำหรับเรื่องนี้', 'Write a review for this title')}</span>
                  <textarea
                    rows={5}
                    value={reviewForm.body}
                    onChange={(e) => setReviewForm((prev) => ({ ...prev, body: e.target.value }))}
                    placeholder={pick('เล่าความประทับใจ จุดเด่น หรือแนวเรื่องให้คนอ่านตัดสินใจได้ง่ายขึ้น...', 'Share highlights and thoughts...')}
                    required
                  />
                </label>
                <label className="audit-checkbox-row">
                  <input
                    type="checkbox"
                    checked={reviewForm.spoiler}
                    onChange={(e) => setReviewForm((prev) => ({ ...prev, spoiler: e.target.checked }))}
                  />
                  <span>{pick('มีสปอยล์เนื้อหา', 'Contains spoilers')}</span>
                </label>
                <div className="audit-modal-footer">
                  <Button type="button" variant="ghost" size="sm" onClick={closeQuickModal}>
                    {pick('ยกเลิก', 'Cancel')}
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={isSavingModal}>
                    {isSavingModal ? pick('กำลังบันทึก...', 'Saving...') : pick('โพสต์รีวิว', 'Post review')}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
