import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  FileText,
  FolderOpen,
  ImagePlus,
  Loader2,
  Moon,
  Plus,
  RotateCw,
  Save,
  ScanLine,
  Search,
  Send,
  Settings,
  Share2,
  Sparkles,
  Sun,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../shared/authCrypto';
import {
  fetchTelegramStatus,
  isValidTelegramChatId,
  sendTelegramPdfDocument,
  TelegramAlertSettings,
  TelegramServerStatus,
} from '../services/telegramAlerts';
import { buildMultiPagePdf, sanitizePdfFilename } from '../utils/pdfBuilder';
import {
  captureVideoFrame,
  CropInsets,
  dataUrlToBlob,
  DEFAULT_CROP,
  normalizeCapturedSource,
  renderProcessedPage,
  ScanFilter,
} from '../utils/scanImage';
import {
  deleteSavedScan,
  ExtractedDocData,
  formatDefaultScanTitle,
  listSavedScans,
  putSavedScan,
  SavedScanDocument,
  ScannedPageRecord,
} from '../utils/scanStorage';

type ScannerTab = 'camera' | 'pages' | 'saved';

interface MobileScannerAppProps {
  currentUser: AuthUser;
  telegramSettings: TelegramAlertSettings;
  knownTelegramGroups: string[];
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenTelegramSettings: () => void;
  onExitToWorkspace: () => void;
  onNotify: (type: 'success' | 'error' | 'warning' | 'info', title: string, description?: string) => void;
}

const SCANNER_TELEGRAM_CHAT_KEY = 'pos_scanner_telegram_chat_id_v1';

interface TelegramSendTarget {
  title: string;
  pages: ScannedPageRecord[];
  extracted?: ExtractedDocData;
}

function buildDefaultTelegramCaption(target: TelegramSendTarget): string {
  const lines = [
    `📄 ${target.title || 'Scanned Document'} (${target.pages.length} page${target.pages.length === 1 ? '' : 's'})`,
  ];
  const ex = target.extracted;
  if (ex?.documentType) lines.push(`Type: ${ex.documentType}`);
  if (ex?.merchantOutlet) lines.push(`Merchant Outlet: ${ex.merchantOutlet}`);
  if (ex?.mid) lines.push(`MID: ${ex.mid}`);
  if (ex?.tid) lines.push(`TID: ${ex.tid}`);
  if (ex?.serialNumber) lines.push(`S/N: ${ex.serialNumber}`);
  if (ex?.date) lines.push(`Date: ${ex.date}`);
  return lines.join('\n').slice(0, 1024);
}

const FILTER_OPTIONS: Array<{ id: ScanFilter; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'auto', label: 'Auto' },
  { id: 'bw', label: 'B&W' },
  { id: 'gray', label: 'Gray' },
];

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function createPageId(): string {
  return `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function MobileScannerApp({
  currentUser,
  telegramSettings,
  knownTelegramGroups,
  isDark,
  onToggleTheme,
  onOpenTelegramSettings,
  onExitToWorkspace,
  onNotify,
}: MobileScannerAppProps) {
  const canSendTelegram = currentUser.role !== 'viewer';
  const [activeTab, setActiveTab] = useState<ScannerTab>('camera');
  const [docId, setDocId] = useState<string>(() => `scan-${Date.now()}`);
  const [docTitle, setDocTitle] = useState<string>(() => formatDefaultScanTitle());
  const [pages, setPages] = useState<ScannedPageRecord[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [extracted, setExtracted] = useState<ExtractedDocData | undefined>(undefined);
  const [savedScans, setSavedScans] = useState<SavedScanDocument[]>([]);
  const [savedQuery, setSavedQuery] = useState('');
  const [confirmDeleteScanId, setConfirmDeleteScanId] = useState<string | null>(null);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraRequested, setCameraRequested] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [shutterFlash, setShutterFlash] = useState(false);

  // Processing & editing states
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [showCropPanel, setShowCropPanel] = useState(false);
  const [cropDraft, setCropDraft] = useState<CropInsets | null>(null);
  const cropDebounceRef = useRef<number | null>(null);
  const transformSeqRef = useRef(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [canNativeSharePdf, setCanNativeSharePdf] = useState(false);
  const [telegramTarget, setTelegramTarget] = useState<TelegramSendTarget | null>(null);
  const [telegramChatId, setTelegramChatId] = useState<string>(() => {
    try {
      const remembered = localStorage.getItem(SCANNER_TELEGRAM_CHAT_KEY)?.trim();
      if (remembered) return remembered;
    } catch {
      // Ignore storage errors
    }
    return telegramSettings.defaultChatId.trim();
  });
  const [telegramCaption, setTelegramCaption] = useState('');
  const [isSendingTelegram, setIsSendingTelegram] = useState(false);
  const [telegramError, setTelegramError] = useState('');
  const [telegramBotStatus, setTelegramBotStatus] = useState<TelegramServerStatus | null>(null);
  const [loadingBotStatus, setLoadingBotStatus] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktopViewport(e.matches);
    setIsDesktopViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activePage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) ?? pages[0] ?? null,
    [pages, selectedPageId]
  );

  const activePageIndex = useMemo(
    () => (activePage ? pages.findIndex((p) => p.id === activePage.id) : -1),
    [pages, activePage]
  );

  // Sync draft crop values whenever switching active page or closing crop panel
  useEffect(() => {
    if (cropDebounceRef.current !== null) {
      window.clearTimeout(cropDebounceRef.current);
      cropDebounceRef.current = null;
    }
    setCropDraft(null);
  }, [activePage?.id]);

  useEffect(() => {
    return () => {
      if (cropDebounceRef.current !== null) {
        window.clearTimeout(cropDebounceRef.current);
      }
    };
  }, []);

  // Check if mobile Web Share supports files
  useEffect(() => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
        const probe = new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' });
        setCanNativeSharePdf(navigator.canShare({ files: [probe] }));
      }
    } catch {
      setCanNativeSharePdf(false);
    }
  }, []);

  // Load saved scans from IndexedDB
  const refreshSavedScans = useCallback(async () => {
    try {
      setIsLoadingLibrary(true);
      const list = await listSavedScans();
      setSavedScans(list);
    } catch {
      onNotify('warning', 'Scan storage unavailable', 'Scans will stay available for this session.');
    } finally {
      setIsLoadingLibrary(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void refreshSavedScans();
  }, [refreshSavedScans]);

  // Camera stream lifecycle
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setCameraError(
          'Live camera preview is unavailable here. Use Take Photo or Upload Photos below.'
        );
        return;
      }
      stopCamera();
      setCameraState('starting');
      setCameraError('');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState('active');
      } catch (err) {
        stopCamera();
        setCameraState('error');
        const msg = err instanceof Error ? err.message : '';
        if (/notallowed|permission|denied/i.test(msg)) {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser, or use Take Photo below.'
          );
        } else {
          setCameraError(
            'No live camera found right now. Use Take Photo or Upload Photos to scan documents.'
          );
        }
      }
    },
    [stopCamera]
  );

  // Manage camera lifecycle: on mobile, wait until the user taps Take Photo, Upload from Gallery,
  // or Use live camera. Desktop studio keeps the live preview ready automatically.
  useEffect(() => {
    const shouldStartLiveCamera = isDesktopViewport || (activeTab === 'camera' && cameraRequested);
    if (shouldStartLiveCamera) {
      void startCamera(facingMode);
    } else {
      stopCamera();
      setCameraState('idle');
      if (cameraRequested && activeTab !== 'camera') {
        setCameraRequested(false);
      }
    }
    return () => {
      stopCamera();
    };
  }, [activeTab, isDesktopViewport, cameraRequested, facingMode, startCamera, stopCamera]);

  // Add raw image(s) into the current scan batch with crisp Auto Color enhancement by default
  const ingestImages = useCallback(
    async (sources: Array<{ dataUrl: string; width: number; height: number }>) => {
      if (sources.length === 0) return;
      setIsProcessing(true);
      try {
        const created: ScannedPageRecord[] = [];
        for (const src of sources) {
          const processed = await renderProcessedPage(src.dataUrl, {
            rotation: 0,
            crop: DEFAULT_CROP,
            filter: 'auto',
          });
          created.push({
            id: createPageId(),
            originalDataUrl: src.dataUrl,
            processedDataUrl: processed.dataUrl,
            width: processed.width,
            height: processed.height,
            rotation: 0,
            crop: { ...DEFAULT_CROP },
            filter: 'auto',
          });
        }
        setPages((prev) => [...prev, ...created]);
        setSelectedPageId(created[created.length - 1].id);
        setExtractError('');
        onNotify(
          'success',
          created.length === 1 ? 'Page captured' : `${created.length} pages added`,
          'Auto document enhancement applied.'
        );
      } catch (err) {
        onNotify(
          'error',
          'Could not add page',
          err instanceof Error ? err.message : 'Try selecting another image.'
        );
      } finally {
        setIsProcessing(false);
      }
    },
    [onNotify]
  );

  const handleShutterCapture = async () => {
    if (!videoRef.current || cameraState !== 'active' || isProcessing) return;
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 180);
    try {
      const frame = await captureVideoFrame(videoRef.current);
      await ingestImages([frame]);
    } catch (err) {
      onNotify(
        'error',
        'Capture failed',
        err instanceof Error ? err.message : 'Please try capturing again.'
      );
    }
  };

  const handleFileInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    if (files.length === 0) return;

    setIsProcessing(true);
    try {
      const normalized = await Promise.all(files.map((file) => normalizeCapturedSource(file)));
      await ingestImages(normalized);
      setActiveTab('pages');
    } catch (err) {
      setIsProcessing(false);
      onNotify(
        'error',
        'Could not load image',
        err instanceof Error ? err.message : 'Choose a valid JPG, PNG, or WebP photo.'
      );
    }
  };

  const updatePageTransform = useCallback(
    async (
      pageId: string,
      patch: { rotation?: number; crop?: CropInsets; filter?: ScanFilter }
    ) => {
      const target = pages.find((p) => p.id === pageId);
      if (!target) return;
      const nextRotation = patch.rotation ?? target.rotation;
      const nextCrop = patch.crop ?? target.crop;
      const nextFilter = patch.filter ?? target.filter;
      const seq = ++transformSeqRef.current;
      setIsProcessing(true);
      try {
        const rendered = await renderProcessedPage(target.originalDataUrl, {
          rotation: nextRotation,
          crop: nextCrop,
          filter: nextFilter,
        });
        if (seq !== transformSeqRef.current) return;
        setPages((prev) =>
          prev.map((p) =>
            p.id === pageId
              ? {
                  ...p,
                  rotation: nextRotation,
                  crop: nextCrop,
                  filter: nextFilter,
                  processedDataUrl: rendered.dataUrl,
                  width: rendered.width,
                  height: rendered.height,
                }
              : p
          )
        );
      } catch {
        if (seq === transformSeqRef.current) {
          onNotify('error', 'Enhancement failed', 'Could not update this page.');
        }
      } finally {
        if (seq === transformSeqRef.current) {
          setIsProcessing(false);
        }
      }
    },
    [pages, onNotify]
  );

  const scheduleCropUpdate = useCallback(
    (pageId: string, nextCrop: CropInsets) => {
      setCropDraft(nextCrop);
      if (cropDebounceRef.current !== null) {
        window.clearTimeout(cropDebounceRef.current);
      }
      cropDebounceRef.current = window.setTimeout(() => {
        cropDebounceRef.current = null;
        void updatePageTransform(pageId, { crop: nextCrop });
      }, 140);
    },
    [updatePageTransform]
  );

  const handleApplyFilterAll = async (filter: ScanFilter) => {
    if (pages.length === 0) return;
    setIsProcessing(true);
    try {
      const updated = await Promise.all(
        pages.map(async (p) => {
          const rendered = await renderProcessedPage(p.originalDataUrl, {
            rotation: p.rotation,
            crop: p.crop,
            filter,
          });
          return {
            ...p,
            filter,
            processedDataUrl: rendered.dataUrl,
            width: rendered.width,
            height: rendered.height,
          };
        })
      );
      setPages(updated);
      onNotify('success', 'Applied to all pages', `Set filter to ${filter.toUpperCase()}.`);
    } catch {
      onNotify('error', 'Update failed', 'Could not apply filter to every page.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleMovePage = (pageId: string, delta: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const nextIdx = idx + delta;
      if (idx === -1 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const remaining = prev.filter((p) => p.id !== pageId);
      if (selectedPageId === pageId) {
        const nextSel = remaining[Math.max(0, idx - 1)]?.id ?? '';
        setSelectedPageId(nextSel);
      }
      return remaining;
    });
    setShowCropPanel(false);
  };

  const handleStartNewBatch = () => {
    setDocId(`scan-${Date.now()}`);
    setDocTitle(formatDefaultScanTitle());
    setPages([]);
    setSelectedPageId('');
    setExtracted(undefined);
    setExtractError('');
    setShowCropPanel(false);
    setActiveTab('camera');
  };

  const handleSaveCurrentBatch = async () => {
    if (pages.length === 0) {
      onNotify('warning', 'No pages yet', 'Capture or upload a page before saving.');
      return;
    }
    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = savedScans.find((s) => s.id === docId);
      const doc: SavedScanDocument = {
        id: docId,
        title: docTitle.trim() || formatDefaultScanTitle(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        pages,
        extracted,
      };
      await putSavedScan(doc);
      await refreshSavedScans();
      onNotify('success', 'Scan saved', `"${doc.title}" (${pages.length} page${pages.length === 1 ? '' : 's'}).`);
    } catch (err) {
      onNotify(
        'error',
        'Could not save scan',
        err instanceof Error ? err.message : 'Device storage may be full.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportPdf = async (targetPages: ScannedPageRecord[] = pages, targetTitle = docTitle) => {
    if (targetPages.length === 0) {
      onNotify('warning', 'No pages to export', 'Scan or add at least one page first.');
      return;
    }
    setIsExportingPdf(true);
    try {
      const pdfBlob = buildMultiPagePdf(
        targetPages.map((p) => ({
          dataUrl: p.processedDataUrl,
          width: p.width,
          height: p.height,
        }))
      );
      const filename = sanitizePdfFilename(targetTitle);
      triggerBlobDownload(pdfBlob, filename);
      onNotify('success', 'PDF downloaded', filename);
    } catch (err) {
      onNotify(
        'error',
        'PDF export failed',
        err instanceof Error ? err.message : 'Unable to build PDF.'
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadJpg = () => {
    if (!activePage) return;
    const blob = dataUrlToBlob(activePage.processedDataUrl);
    const base = sanitizePdfFilename(docTitle).replace(/\.pdf$/i, '');
    const pageNum = Math.max(1, activePageIndex + 1);
    triggerBlobDownload(blob, `${base}_p${pageNum}.jpg`);
    onNotify('success', 'Image downloaded', `${base}_p${pageNum}.jpg`);
  };

  const handleSharePdf = async () => {
    if (pages.length === 0) return;
    try {
      const pdfBlob = buildMultiPagePdf(
        pages.map((p) => ({
          dataUrl: p.processedDataUrl,
          width: p.width,
          height: p.height,
        }))
      );
      const filename = sanitizePdfFilename(docTitle);
      const file = new File([pdfBlob], filename, { type: 'application/pdf' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: docTitle || 'Scanned Document',
          files: [file],
        });
      } else {
        triggerBlobDownload(pdfBlob, filename);
        onNotify('info', 'PDF downloaded', 'Direct sharing is unavailable on this browser.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotify('error', 'Share failed', 'Could not share this PDF.');
    }
  };

  const openTelegramSheet = (target: TelegramSendTarget) => {
    if (!canSendTelegram) {
      onNotify('warning', 'Read-only account', 'Viewer accounts cannot send PDFs to Telegram.');
      return;
    }
    if (target.pages.length === 0) {
      onNotify('warning', 'No pages yet', 'Scan or add at least one page before sending.');
      return;
    }
    setTelegramError('');
    setTelegramCaption(buildDefaultTelegramCaption(target));
    if (!telegramChatId.trim() && telegramSettings.defaultChatId.trim()) {
      setTelegramChatId(telegramSettings.defaultChatId.trim());
    }
    setTelegramTarget(target);
    setLoadingBotStatus(true);
    fetchTelegramStatus()
      .then((status) => setTelegramBotStatus(status))
      .catch(() => setTelegramBotStatus(null))
      .finally(() => setLoadingBotStatus(false));
  };

  const handleConfirmSendTelegram = async () => {
    if (!telegramTarget || isSendingTelegram) return;
    const trimmedChatId = telegramChatId.trim();
    if (trimmedChatId && !isValidTelegramChatId(trimmedChatId)) {
      setTelegramError(
        'Invalid Chat ID format. Use a numeric group ID (e.g. -1001234567890) or @channel.'
      );
      return;
    }

    setIsSendingTelegram(true);
    setTelegramError('');
    try {
      const pdfBlob = buildMultiPagePdf(
        telegramTarget.pages.map((p) => ({
          dataUrl: p.processedDataUrl,
          width: p.width,
          height: p.height,
        }))
      );
      const filename = sanitizePdfFilename(telegramTarget.title);
      const result = await sendTelegramPdfDocument({
        pdfBlob,
        filename,
        chatId: trimmedChatId,
        caption: telegramCaption,
      });
      if (trimmedChatId) {
        try {
          localStorage.setItem(SCANNER_TELEGRAM_CHAT_KEY, trimmedChatId);
        } catch {
          // Ignore storage errors
        }
      }
      setTelegramTarget(null);
      onNotify(
        'success',
        'Sent PDF to Telegram',
        `${result.filename} (${telegramTarget.pages.length} page${telegramTarget.pages.length === 1 ? '' : 's'})`
      );
    } catch (err) {
      setTelegramError(
        err instanceof Error ? err.message : 'Unable to send PDF to Telegram.'
      );
    } finally {
      setIsSendingTelegram(false);
    }
  };

  const configuredTelegramGroups = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ label: string; chatId: string }> = [];
    for (const [label, chatId] of Object.entries(telegramSettings.groupRoutes)) {
      const cleanId = (chatId || '').trim();
      if (!cleanId || !isValidTelegramChatId(cleanId) || seen.has(cleanId)) continue;
      seen.add(cleanId);
      items.push({ label, chatId: cleanId });
    }
    for (const name of knownTelegramGroups) {
      const trimmed = name.trim();
      if (!trimmed || !isValidTelegramChatId(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      items.push({ label: trimmed, chatId: trimmed });
    }
    return items;
  }, [telegramSettings.groupRoutes, knownTelegramGroups]);

  const handleExtractText = async () => {
    if (!activePage || isExtracting) return;
    setIsExtracting(true);
    setExtractError('');
    try {
      const response = await fetch('/api/scan/extract', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          imageDataUrl: activePage.processedDataUrl,
          pageCount: pages.length,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as Partial<ExtractedDocData> & {
        error?: string;
      };
      if (!response.ok) {
        setExtractError(data.error || 'Could not extract text from this page.');
        return;
      }
      setExtracted({
        documentType: data.documentType || 'Document',
        fullText: data.fullText || '',
        summary: data.summary || '',
        merchantOutlet: data.merchantOutlet || '',
        mid: data.mid || '',
        tid: data.tid || '',
        serialNumber: data.serialNumber || '',
        date: data.date || '',
      });
      onNotify('success', 'Text extracted', data.documentType || 'Document scanned successfully.');
    } catch {
      setExtractError('Network error while reading text. Check your connection and try again.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      onNotify('warning', 'Copy blocked', 'Select and copy the text manually.');
    }
  };

  const handleOpenSavedScan = (scan: SavedScanDocument) => {
    setDocId(scan.id);
    setDocTitle(scan.title);
    setPages(scan.pages);
    setSelectedPageId(scan.pages[0]?.id ?? '');
    setExtracted(scan.extracted);
    setExtractError('');
    setShowCropPanel(false);
    setActiveTab('pages');
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await deleteSavedScan(id);
      setConfirmDeleteScanId(null);
      await refreshSavedScans();
      if (docId === id) {
        handleStartNewBatch();
      }
      onNotify('info', 'Scan removed', 'Deleted from saved scans on this device.');
    } catch {
      onNotify('error', 'Delete failed', 'Could not remove this saved scan.');
    }
  };

  const filteredSaved = useMemo(() => {
    const q = savedQuery.trim().toLowerCase();
    if (!q) return savedScans;
    return savedScans.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.extracted?.documentType ?? '').toLowerCase().includes(q) ||
        (s.extracted?.merchantOutlet ?? '').toLowerCase().includes(q) ||
        (s.extracted?.mid ?? '').toLowerCase().includes(q) ||
        (s.extracted?.tid ?? '').toLowerCase().includes(q) ||
        (s.extracted?.fullText ?? '').toLowerCase().includes(q)
    );
  }, [savedScans, savedQuery]);

  const extractedFields = useMemo(() => {
    if (!extracted) return [];
    return [
      { key: 'outlet', label: 'Merchant Outlet', value: extracted.merchantOutlet || '' },
      { key: 'mid', label: 'MID', value: extracted.mid || '' },
      { key: 'tid', label: 'TID', value: extracted.tid || '' },
      { key: 'sn', label: 'Serial Number', value: extracted.serialNumber || '' },
      { key: 'date', label: 'Date', value: extracted.date || '' },
    ].filter((f) => Boolean(f.value.trim()));
  }, [extracted]);

  const hasCropApplied = Boolean(
    activePage &&
      (activePage.crop.top > 0 ||
        activePage.crop.right > 0 ||
        activePage.crop.bottom > 0 ||
        activePage.crop.left > 0)
  );

  return (
    <div className="app-min-h flex flex-col bg-white dark:bg-[#061822] text-[#002430] dark:text-[#e6f4f8]">
      {/* Hidden file inputs */}
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileInput}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileInput}
        className="hidden"
      />

      {/* Compact Mobile Top App Bar (52px) — Dark Blue #005D7B */}
      <header className="sticky top-0 z-30 min-h-[52px] pt-[var(--tg-safe-top)] shrink-0 bg-[#005D7B] dark:bg-[#00445b] text-white px-2.5 sm:px-5 flex items-center justify-between gap-2 border-b border-[#00465e]/40 dark:border-[#68C1D5]/18">
        <button
          type="button"
          onClick={onExitToWorkspace}
          className="min-h-[44px] px-2.5 inline-flex items-center gap-1.5 rounded-xl text-xs font-medium text-white/95 hover:bg-white/12 active:bg-white/20 transition-colors whitespace-nowrap shrink-0"
          aria-label="Open full workspace"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Workspace</span>
        </button>

        <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-white truncate whitespace-nowrap">
          Scan Documents
        </h1>

        <div className="flex items-center gap-0.5 shrink-0">
          {canSendTelegram && (
            <button
              type="button"
              onClick={onOpenTelegramSettings}
              aria-label="Connect Telegram Bot settings"
              title="Connect Telegram Bot"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-white/95 hover:bg-white/12 active:bg-white/20 transition-colors shrink-0"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-white/95 hover:bg-white/12 active:bg-white/20 transition-colors shrink-0"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Content Area — Full thumb-friendly canvas on mobile, balanced 2-column studio on desktop */}
      <main
        className={`flex-1 w-full max-w-6xl mx-auto flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 lg:p-6 ${
          activeTab === 'camera'
            ? 'pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-8'
            : 'pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-8'
        }`}
      >
        {/* Left column on desktop / Active Camera view on mobile */}
        <section
          className={`${
            activeTab === 'camera' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-6 flex-col h-[calc(100dvh-52px-4rem-env(safe-area-inset-bottom,0px))] lg:h-[calc(100dvh-100px)] lg:min-h-[560px] lg:max-h-[780px] lg:sticky lg:top-[76px] min-h-0`}
        >
          <div className="relative flex-1 min-h-0 flex flex-col bg-[#061822] lg:rounded-3xl overflow-hidden lg:border lg:border-[#cde3ea] lg:dark:border-white/[0.1]">
            {/* Viewfinder viewport (strictly constrained so shutter bar is always visible) */}
            <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#061822] flex flex-col">
              {/* Live Video Viewfinder */}
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover ${
                  cameraState === 'active' ? 'block' : 'hidden'
                }`}
              />

              {/* Shutter flash feedback */}
              {shutterFlash && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-white/70 z-20"
                />
              )}

              {/* Document corner alignment guides when live */}
              {cameraState === 'active' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-6 sm:inset-10 z-10"
                >
                  <span className="absolute top-0 left-0 h-8 w-8 border-t-[3px] border-l-[3px] border-[#68C1D5] rounded-tl-xl" />
                  <span className="absolute top-0 right-0 h-8 w-8 border-t-[3px] border-r-[3px] border-[#68C1D5] rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 h-8 w-8 border-b-[3px] border-l-[3px] border-[#68C1D5] rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 h-8 w-8 border-b-[3px] border-r-[3px] border-[#68C1D5] rounded-br-xl" />
                </div>
              )}

              {/* Camera top overlay control (switch camera / close on mobile) */}
              {cameraState === 'active' && (
                <div className="relative z-20 p-3 flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-white bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-lg">
                    Align document inside frame
                  </p>
                  <div className="flex items-center gap-1.5">
                    {!isDesktopViewport && (
                      <button
                        type="button"
                        onClick={() => setCameraRequested(false)}
                        aria-label="Close live camera"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-black/50 backdrop-blur-sm text-white hover:bg-black/70 transition-colors"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                      }
                      aria-label="Switch camera"
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-black/50 backdrop-blur-sm text-white hover:bg-black/70 transition-colors"
                    >
                      <SwitchCamera className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Idle / fallback capture launchpad — waits for user choice on mobile */}
              {cameraState !== 'active' && (
                <div className="relative z-10 flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center px-6 py-6 text-center text-white bg-[linear-gradient(160deg,#062230_0%,#00445b_60%,#002d3d_100%)]">
                  <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-2xl bg-white/10 border border-[#68C1D5]/30 flex items-center justify-center mb-3.5 shrink-0">
                    {isProcessing ? (
                      <Loader2 className="h-7 w-7 sm:h-8 sm:w-8 text-[#68C1D5] animate-spin" />
                    ) : (
                      <ScanLine className="h-7 w-7 sm:h-8 sm:w-8 text-[#68C1D5]" />
                    )}
                  </div>
                  <h2 className="text-lg font-semibold text-white tracking-[-0.01em]">
                    {isProcessing
                      ? 'Processing photo...'
                      : cameraState === 'starting'
                        ? 'Starting camera...'
                        : 'Ready to scan'}
                  </h2>
                  <p className="mt-1.5 text-sm text-[#c7e6f0] max-w-xs leading-relaxed">
                    {cameraState === 'error'
                      ? cameraError
                      : 'Tap Take Photo or Upload from Gallery to start scanning documents.'}
                  </p>

                  <div className="mt-5 w-full max-w-xs flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      disabled={isProcessing}
                      className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#00A3C7] hover:bg-[#008fad] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      <Camera className="h-4 w-4" />
                      Take Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      disabled={isProcessing}
                      className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                    >
                      <ImagePlus className="h-4 w-4" />
                      Upload from Gallery
                    </button>
                    {cameraState === 'idle' && !isDesktopViewport && (
                      <button
                        type="button"
                        onClick={() => setCameraRequested(true)}
                        disabled={isProcessing}
                        className="min-h-[44px] text-xs font-medium text-[#8fd9e8] hover:text-white underline underline-offset-4 disabled:opacity-50"
                      >
                        Use live camera viewfinder
                      </button>
                    )}
                    {cameraState === 'error' && (
                      <button
                        type="button"
                        onClick={() => void startCamera(facingMode)}
                        className="min-h-[44px] text-xs font-medium text-[#8fd9e8] hover:text-white underline underline-offset-4"
                      >
                        Retry live camera
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Bottom Camera Thumb-Zone Controls — ALWAYS visible above bottom nav */}
            <div className="shrink-0 z-20 bg-[#041219] px-5 py-3 flex items-center justify-between gap-4 border-t border-white/15">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                disabled={isProcessing}
                aria-label="Import photos from gallery"
                className="min-h-[48px] min-w-[60px] flex flex-col items-center justify-center gap-1 rounded-xl text-[#d6edf4] hover:bg-white/10 active:bg-white/15 transition-colors disabled:opacity-45"
              >
                <ImagePlus className="h-5 w-5" />
                <span className="text-[11px] font-medium">Gallery</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  cameraState === 'active'
                    ? void handleShutterCapture()
                    : nativeCameraInputRef.current?.click()
                }
                disabled={isProcessing}
                aria-label={cameraState === 'active' ? 'Capture page' : 'Open camera to capture'}
                className="flex flex-col items-center gap-1 active:scale-95 transition-transform disabled:opacity-50"
              >
                <span className="h-[64px] w-[64px] rounded-full border-[4px] border-[#68C1D5] bg-transparent p-1 flex items-center justify-center shadow-[0_0_20px_rgba(0,163,199,0.45)]">
                  <span className="h-full w-full rounded-full bg-white flex items-center justify-center">
                    {isProcessing ? (
                      <Loader2 className="h-6 w-6 text-[#005D7B] animate-spin" />
                    ) : (
                      <Camera className="h-6 w-6 text-[#005D7B]" />
                    )}
                  </span>
                </span>
                <span className="text-[10px] font-semibold tracking-wide text-white">
                  {cameraState === 'active' ? 'Capture' : 'Take Photo'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('pages')}
                aria-label={`Review ${pages.length} scanned pages`}
                className="min-h-[48px] min-w-[60px] flex flex-col items-center justify-center gap-1 rounded-xl text-[#d6edf4] hover:bg-white/10 active:bg-white/15 transition-colors"
              >
                {pages.length > 0 ? (
                  <img
                    src={pages[pages.length - 1].processedDataUrl}
                    alt="Latest scanned page"
                    className="h-7 w-7 rounded object-cover border border-[#68C1D5]"
                  />
                ) : (
                  <FileText className="h-5 w-5" />
                )}
                <span className="text-[11px] font-medium tabular-nums">
                  Pages {pages.length > 0 ? `(${pages.length})` : ''}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Right column on desktop / Pages & Saved views on mobile */}
        <section
          className={`${
            activeTab === 'camera' ? 'hidden lg:flex' : 'flex'
          } lg:col-span-6 flex-col gap-4 px-4 pt-4 lg:p-0`}
        >
          {/* Desktop panel switcher between Pages and Saved */}
          <div className="hidden lg:flex items-center gap-1 p-1 bg-[#eff7fa] dark:bg-white/[0.06] rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('pages')}
              className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab !== 'saved'
                  ? 'bg-white dark:bg-[#005D7B] text-[#005D7B] dark:text-white shadow-sm'
                  : 'text-[#385360] dark:text-[#a2c7dc] hover:text-[#002430] dark:hover:text-white'
              }`}
            >
              Current Scan · {pages.length}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === 'saved'
                  ? 'bg-white dark:bg-[#005D7B] text-[#005D7B] dark:text-white shadow-sm'
                  : 'text-[#385360] dark:text-[#a2c7dc] hover:text-[#002430] dark:hover:text-white'
              }`}
            >
              Saved Library · {savedScans.length}
            </button>
          </div>

          {/* PAGES / ENHANCE / EXPORT */}
          {activeTab !== 'saved' && (
            <div className="flex flex-col gap-4">
              {pages.length === 0 ? (
                <div className="rounded-2xl border border-[#cde3ea] dark:border-white/[0.1] bg-[#f7fbfd] dark:bg-[#0b2735] p-8 text-center">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-[#dff2f7] dark:bg-[#005D7B]/40 text-[#005D7B] dark:text-[#68C1D5] flex items-center justify-center mb-3">
                    <FileText className="h-6 w-6" />
                  </div>
                  <h2 className="text-base font-semibold text-[#002430] dark:text-white">
                    No scanned pages yet
                  </h2>
                  <p className="mt-1 text-sm text-[#385360] dark:text-[#a4cad9]">
                    Capture a document with your camera or upload images to enhance, read text, and export as PDF.
                  </p>
                  <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Camera className="h-4 w-4" />
                      Take Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl border border-[#b8dce6] dark:border-white/15 text-[#005D7B] dark:text-[#68C1D5] text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <ImagePlus className="h-4 w-4" />
                      Upload Photos
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Document Title Row */}
                  <div className="flex items-center gap-2">
                    <label htmlFor="scan-doc-title" className="sr-only">
                      Document title
                    </label>
                    <input
                      id="scan-doc-title"
                      type="text"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Document title"
                      className="flex-1 min-h-[44px] rounded-xl border border-[#cde3ea] dark:border-white/15 bg-white dark:bg-[#0b2735] px-3.5 text-sm font-medium text-[#002430] dark:text-white placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] focus:outline-none focus:ring-2 focus:ring-[#00A3C7]/40"
                    />
                    <button
                      type="button"
                      onClick={handleStartNewBatch}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#cde3ea] dark:border-white/15 text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                    >
                      New Scan
                    </button>
                  </div>

                  {/* Active Page Preview */}
                  {activePage && (
                    <div className="relative rounded-2xl overflow-hidden border border-[#cde3ea] dark:border-white/[0.1] bg-[#f2f7f9] dark:bg-[#04141d]">
                      <div className="aspect-[3/4] max-h-[420px] w-full flex items-center justify-center p-3">
                        <img
                          src={activePage.processedDataUrl}
                          alt={`Scanned page ${activePageIndex + 1} of ${pages.length}`}
                          className="max-h-full max-w-full object-contain rounded-lg shadow-md bg-white"
                        />
                      </div>
                      {isProcessing && (
                        <div className="absolute inset-0 bg-white/60 dark:bg-black/45 backdrop-blur-[1px] flex items-center justify-center">
                          <Loader2 className="h-6 w-6 text-[#005D7B] dark:text-[#68C1D5] animate-spin" />
                        </div>
                      )}
                      <div className="px-3.5 py-2 border-t border-[#d8eaf0] dark:border-white/[0.08] bg-white/90 dark:bg-[#0b2735]/90 flex items-center justify-between gap-2 text-xs text-[#385360] dark:text-[#a4cad9]">
                        <span className="tabular-nums font-medium">
                          Page {activePageIndex + 1} of {pages.length}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {activePage.width} × {activePage.height}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMovePage(activePage.id, -1)}
                            disabled={activePageIndex <= 0}
                            aria-label="Move page earlier"
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#e7f4f8] dark:hover:bg-white/10 disabled:opacity-35"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMovePage(activePage.id, 1)}
                            disabled={activePageIndex >= pages.length - 1}
                            aria-label="Move page later"
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#e7f4f8] dark:hover:bg-white/10 disabled:opacity-35"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Enhancement Filter Strip & Quick Actions */}
                  {activePage && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 p-1 bg-[#eff7fa] dark:bg-white/[0.06] rounded-xl">
                        {FILTER_OPTIONS.map((opt) => {
                          const isSelected = activePage.filter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isProcessing}
                              onClick={() => void updatePageTransform(activePage.id, { filter: opt.id })}
                              className={`flex-1 min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                isSelected
                                  ? 'bg-[#005D7B] text-white shadow-sm'
                                  : 'text-[#385360] dark:text-[#a4cad9] hover:text-[#002430] dark:hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() =>
                            void updatePageTransform(activePage.id, {
                              rotation: (activePage.rotation + 90) % 360,
                            })
                          }
                          className="min-h-[44px] px-2 rounded-xl border border-[#cde3ea] dark:border-white/12 text-xs font-medium text-[#00384b] dark:text-[#d9eef5] hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] inline-flex flex-col sm:flex-row items-center justify-center gap-1 transition-colors"
                        >
                          <RotateCw className="h-4 w-4" />
                          <span>Rotate</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCropPanel((open) => !open)}
                          className={`min-h-[44px] px-2 rounded-xl border text-xs font-medium inline-flex flex-col sm:flex-row items-center justify-center gap-1 transition-colors ${
                            showCropPanel || hasCropApplied
                              ? 'border-[#00A3C7] bg-[#dff2f7] text-[#00384b] dark:bg-[#005D7B]/40 dark:text-[#68C1D5]'
                              : 'border-[#cde3ea] dark:border-white/12 text-[#00384b] dark:text-[#d9eef5] hover:bg-[#eff7fa] dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          <Crop className="h-4 w-4" />
                          <span>Crop</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadJpg}
                          className="min-h-[44px] px-2 rounded-xl border border-[#cde3ea] dark:border-white/12 text-xs font-medium text-[#00384b] dark:text-[#d9eef5] hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] inline-flex flex-col sm:flex-row items-center justify-center gap-1 transition-colors"
                        >
                          <Download className="h-4 w-4" />
                          <span>JPG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePage(activePage.id)}
                          className="min-h-[44px] px-2 rounded-xl border border-red-200 dark:border-red-500/30 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/15 inline-flex flex-col sm:flex-row items-center justify-center gap-1 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                          <span>Delete</span>
                        </button>
                      </div>

                      {pages.length > 1 && (
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => void handleApplyFilterAll(activePage.filter)}
                          className="min-h-[36px] text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:underline"
                        >
                          Apply &ldquo;{activePage.filter.toUpperCase()}&rdquo; filter to all {pages.length} pages
                        </button>
                      )}
                    </div>
                  )}

                  {/* Interactive Edge Crop Controls */}
                  {activePage && showCropPanel && (
                    <div className="rounded-2xl border border-[#cde3ea] dark:border-white/12 bg-[#f7fbfd] dark:bg-[#0b2735] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-[#00384b] dark:text-white">
                          Trim page edges
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            if (cropDebounceRef.current !== null) {
                              window.clearTimeout(cropDebounceRef.current);
                              cropDebounceRef.current = null;
                            }
                            setCropDraft(null);
                            void updatePageTransform(activePage.id, { crop: { ...DEFAULT_CROP } });
                          }}
                          className="text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:underline"
                        >
                          Reset
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        {(['top', 'bottom', 'left', 'right'] as const).map((edge) => {
                          const currentCrop = cropDraft ?? activePage.crop;
                          return (
                            <label key={edge} className="space-y-1">
                              <span className="flex items-center justify-between text-[#385360] dark:text-[#a4cad9] capitalize">
                                <span>{edge}</span>
                                <span className="tabular-nums font-medium">{currentCrop[edge]}%</span>
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={35}
                                step={1}
                                value={currentCrop[edge]}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  scheduleCropUpdate(activePage.id, {
                                    ...currentCrop,
                                    [edge]: val,
                                  });
                                }}
                                className="w-full accent-[#005D7B]"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Horizontal Thumbnail Strip */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {pages.map((p, idx) => {
                      const active = activePage?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSelectedPageId(p.id);
                            setShowCropPanel(false);
                          }}
                          className={`relative shrink-0 h-20 w-16 rounded-xl overflow-hidden border-2 transition-colors ${
                            active
                              ? 'border-[#00A3C7] ring-2 ring-[#00A3C7]/25'
                              : 'border-[#cde3ea] dark:border-white/15 opacity-80 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={p.processedDataUrl}
                            alt={`Thumbnail page ${idx + 1}`}
                            className="h-full w-full object-cover bg-white"
                          />
                          <span className="absolute bottom-1 right-1 px-1.5 rounded bg-black/70 text-[10px] font-semibold text-white tabular-nums">
                            {idx + 1}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="shrink-0 h-20 w-16 rounded-xl border-2 border-dashed border-[#9cc9d6] dark:border-white/20 text-[#005D7B] dark:text-[#68C1D5] flex flex-col items-center justify-center gap-1 hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                      <span className="text-[10px] font-medium">Add</span>
                    </button>
                  </div>

                  {/* Primary Action Row (2x2 thumb-friendly grid) */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isExportingPdf || isProcessing}
                      onClick={() => void handleExportPdf()}
                      className="min-h-[48px] px-3 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                    >
                      {isExportingPdf ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileText className="h-4 w-4" />
                      )}
                      Export PDF
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing || !canSendTelegram}
                      onClick={() =>
                        openTelegramSheet({
                          title: docTitle.trim() || formatDefaultScanTitle(),
                          pages,
                          extracted,
                        })
                      }
                      title={
                        canSendTelegram
                          ? 'Convert all pages to PDF and send to Telegram'
                          : 'View-only account — cannot send to Telegram'
                      }
                      className="min-h-[48px] px-3 rounded-xl bg-[#00A3C7] hover:bg-[#008fad] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 transition-colors"
                    >
                      <Send className="h-4 w-4" />
                      Send to Telegram
                    </button>
                    <button
                      type="button"
                      disabled={isSaving || isProcessing}
                      onClick={() => void handleSaveCurrentBatch()}
                      className="min-h-[48px] px-3 rounded-xl border border-[#005D7B] dark:border-[#68C1D5] text-[#005D7B] dark:text-[#68C1D5] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors"
                    >
                      {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      Save Scan
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void handleSharePdf()}
                      className="min-h-[48px] px-3 rounded-xl border border-[#cde3ea] dark:border-white/15 text-[#00384b] dark:text-[#e6f4f8] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#eff7fa] dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors"
                    >
                      <Share2 className="h-4 w-4" />
                      {canNativeSharePdf ? 'Share PDF' : 'Download PDF'}
                    </button>
                  </div>

                  {/* OCR Text Extraction Card */}
                  <div className="rounded-2xl border border-[#cde3ea] dark:border-white/12 bg-[#f7fbfd] dark:bg-[#0b2735] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#002430] dark:text-white">
                          Read Document Text
                        </h3>
                        <p className="text-xs text-[#385360] dark:text-[#a4cad9]">
                          Extract full text and POS fields from page {Math.max(1, activePageIndex + 1)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isExtracting || isProcessing}
                        onClick={() => void handleExtractText()}
                        className="min-h-[44px] px-4 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        {isExtracting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                        {isExtracting ? 'Reading...' : 'Extract'}
                      </button>
                    </div>

                    {extractError && (
                      <p className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 rounded-xl px-3 py-2">
                        {extractError}
                      </p>
                    )}

                    {extracted && (
                      <div className="space-y-3 pt-1 border-t border-[#d8eaf0] dark:border-white/[0.08]">
                        <div className="text-xs text-[#385360] dark:text-[#a4cad9]">
                          <span className="font-semibold text-[#005D7B] dark:text-[#68C1D5]">
                            {extracted.documentType}
                          </span>
                          {extracted.summary && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span>{extracted.summary}</span>
                            </>
                          )}
                        </div>

                        {extractedFields.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {extractedFields.map((field) => (
                              <div
                                key={field.key}
                                className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#061822] border border-[#d8eaf0] dark:border-white/10 px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-[11px] text-[#385360] dark:text-[#a4cad9]">
                                    {field.label}
                                  </div>
                                  <div className="text-xs font-semibold font-mono text-[#002430] dark:text-white truncate">
                                    {field.value}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(field.key, field.value)}
                                  aria-label={`Copy ${field.label}`}
                                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#005D7B] dark:text-[#68C1D5] hover:bg-[#eff7fa] dark:hover:bg-white/10 shrink-0"
                                >
                                  {copiedKey === field.key ? (
                                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                  ) : (
                                    <Copy className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {extracted.fullText && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-[#385360] dark:text-[#a4cad9]">
                                Full text
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopy('fullText', extracted.fullText)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#005D7B] dark:text-[#68C1D5] hover:underline"
                              >
                                {copiedKey === 'fullText' ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    Copy all
                                  </>
                                )}
                              </button>
                            </div>
                            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-white dark:bg-[#061822] border border-[#d8eaf0] dark:border-white/10 p-3 text-xs leading-relaxed text-[#002430] dark:text-[#e6f4f8] font-mono">
                              {extracted.fullText}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* SAVED SCANS LIBRARY */}
          {activeTab === 'saved' && (
            <div className="flex flex-col gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#385360] dark:text-[#96bdd4]" />
                <input
                  type="search"
                  value={savedQuery}
                  onChange={(e) => setSavedQuery(e.target.value)}
                  placeholder="Search saved scans, outlet, MID..."
                  className="w-full min-h-[44px] rounded-xl border border-[#cde3ea] dark:border-white/15 bg-white dark:bg-[#0b2735] pl-10 pr-3.5 text-sm text-[#002430] dark:text-white placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] focus:outline-none focus:ring-2 focus:ring-[#00A3C7]/40"
                />
              </div>

              {isLoadingLibrary ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#385360] dark:text-[#a4cad9]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading saved scans...
                </div>
              ) : filteredSaved.length === 0 ? (
                <div className="rounded-2xl border border-[#cde3ea] dark:border-white/12 bg-[#f7fbfd] dark:bg-[#0b2735] p-8 text-center">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-[#dff2f7] dark:bg-[#005D7B]/40 text-[#005D7B] dark:text-[#68C1D5] flex items-center justify-center mb-3">
                    <FolderOpen className="h-6 w-6" />
                  </div>
                  <h2 className="text-base font-semibold text-[#002430] dark:text-white">
                    {savedQuery ? 'No matching scans' : 'No saved scans yet'}
                  </h2>
                  <p className="mt-1 text-sm text-[#385360] dark:text-[#a4cad9]">
                    {savedQuery
                      ? 'Try searching a different title or merchant name.'
                      : 'Scans you save stay stored on this device for quick PDF export anytime.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#d8eaf0] dark:divide-white/[0.08] rounded-2xl border border-[#cde3ea] dark:border-white/12 bg-white dark:bg-[#0b2735] overflow-hidden">
                  {filteredSaved.map((scan) => {
                    const thumb = scan.pages[0]?.processedDataUrl;
                    const confirming = confirmDeleteScanId === scan.id;
                    return (
                      <div key={scan.id} className="p-3.5 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleOpenSavedScan(scan)}
                          className="shrink-0 h-16 w-12 rounded-lg overflow-hidden border border-[#cde3ea] dark:border-white/15 bg-[#f2f7f9]"
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={scan.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <FileText className="h-5 w-5 text-[#005D7B] m-auto" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenSavedScan(scan)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="text-sm font-semibold text-[#002430] dark:text-white truncate">
                            {scan.title}
                          </div>
                          <div className="mt-0.5 text-xs text-[#385360] dark:text-[#a4cad9] truncate">
                            <span className="tabular-nums">
                              {scan.pages.length} page{scan.pages.length === 1 ? '' : 's'}
                            </span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{formatShortDate(scan.updatedAt || scan.createdAt)}</span>
                            {scan.extracted?.documentType && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>{scan.extracted.documentType}</span>
                              </>
                            )}
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {confirming ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSaved(scan.id)}
                                className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteScanId(null)}
                                className="min-h-[36px] px-2 rounded-lg text-xs text-[#385360] dark:text-[#a4cad9]"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={!canSendTelegram}
                                onClick={() =>
                                  openTelegramSheet({
                                    title: scan.title,
                                    pages: scan.pages,
                                    extracted: scan.extracted,
                                  })
                                }
                                aria-label={`Send ${scan.title} PDF to Telegram`}
                                title={
                                  canSendTelegram
                                    ? 'Send PDF to Telegram'
                                    : 'View-only account — cannot send to Telegram'
                                }
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#008fad] dark:text-[#68C1D5] hover:bg-[#eff7fa] dark:hover:bg-white/10 disabled:opacity-40"
                              >
                                <Send className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleExportPdf(scan.pages, scan.title)}
                                aria-label={`Download ${scan.title} as PDF`}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#005D7B] dark:text-[#68C1D5] hover:bg-[#eff7fa] dark:hover:bg-white/10"
                              >
                                <Download className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteScanId(scan.id)}
                                aria-label={`Delete ${scan.title}`}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-zinc-600 dark:text-[#9ec3d9] hover:text-red-600 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/15"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] text-center text-[#385360] dark:text-[#8fbccf] pt-1">
                Signed in as {currentUser.name}
                <span className="mx-1.5" aria-hidden="true">·</span>
                Stored locally on this device
              </p>
            </div>
          )}
        </section>
      </main>

      {/* Fixed Mobile Bottom Tab Bar (64px + safe-area inset) */}
      <nav
        aria-label="Scanner navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 pb-[env(safe-area-inset-bottom,0px)] bg-white/[0.97] dark:bg-[#061822]/[0.97] border-t border-[#d8eaf0] dark:border-white/[0.1]"
      >
        <div className="grid grid-cols-3 h-16 max-w-md mx-auto">
          {(
            [
              { id: 'camera', label: 'Camera', icon: Camera },
              {
                id: 'pages',
                label: pages.length > 0 ? `Pages (${pages.length})` : 'Pages',
                icon: FileText,
              },
              {
                id: 'saved',
                label: savedScans.length > 0 ? `Saved (${savedScans.length})` : 'Saved',
                icon: FolderOpen,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  active
                    ? 'text-[#005D7B] dark:text-[#68C1D5] font-semibold'
                    : 'text-[#385360] dark:text-[#8fbccf] font-medium'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[11px] leading-none tabular-nums whitespace-nowrap">
                  {tab.label}
                </span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-6 h-0.5 rounded-b-full bg-[#00A3C7] dark:bg-[#68C1D5]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Send PDF to Telegram Bottom Sheet (mobile) / Modal (desktop) */}
      {telegramTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="telegram-send-pdf-title"
          onClick={() => {
            if (!isSendingTelegram) setTelegramTarget(null);
          }}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#0b2735] border-t sm:border border-[#cde3ea] dark:border-white/15 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-white/25 rounded-full mx-auto mt-2.5" />
            <div className="px-5 py-3.5 border-b border-[#d8eaf0] dark:border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="telegram-send-pdf-title"
                  className="text-base font-semibold text-[#002430] dark:text-white truncate"
                >
                  Send PDF to Telegram
                </h2>
                <p className="text-xs text-[#385360] dark:text-[#a4cad9] truncate">
                  {sanitizePdfFilename(telegramTarget.title)}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {telegramTarget.pages.length} page{telegramTarget.pages.length === 1 ? '' : 's'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={isSendingTelegram}
                onClick={() => setTelegramTarget(null)}
                aria-label="Close"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#385360] dark:text-[#a4cad9] hover:bg-[#eff7fa] dark:hover:bg-white/10 shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Live Telegram Bot Connection Status */}
              <div className="rounded-xl border border-[#d8eaf0] dark:border-white/10 bg-[#f7fbfd] dark:bg-[#061822] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#385360] dark:text-[#a4cad9]">
                    Telegram Bot
                  </div>
                  <div
                    className={`text-xs font-semibold truncate ${
                      loadingBotStatus
                        ? 'text-[#385360] dark:text-[#a4cad9]'
                        : telegramBotStatus?.configured
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {loadingBotStatus
                      ? 'Checking connection...'
                      : telegramBotStatus?.configured
                        ? telegramBotStatus.botUsername
                          ? `Connected (@${telegramBotStatus.botUsername})`
                          : 'Bot connected'
                        : 'Not connected — add TELEGRAM_BOT_TOKEN in Secrets'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTelegramTarget(null);
                    onOpenTelegramSettings();
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-[#cde3ea] dark:border-white/15 text-xs font-semibold text-[#005D7B] dark:text-[#68C1D5] hover:bg-[#eff7fa] dark:hover:bg-white/10 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5" />
                  Configure
                </button>
              </div>

              {configuredTelegramGroups.length > 0 && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="scan-tg-group"
                    className="block text-xs font-semibold text-[#00384b] dark:text-[#d9eef5]"
                  >
                    Saved Telegram Group
                  </label>
                  <select
                    id="scan-tg-group"
                    value={
                      configuredTelegramGroups.some((g) => g.chatId === telegramChatId.trim())
                        ? telegramChatId.trim()
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) {
                        setTelegramChatId(e.target.value);
                        setTelegramError('');
                      }
                    }}
                    className="w-full min-h-[44px] rounded-xl border border-[#cde3ea] dark:border-white/15 bg-white dark:bg-[#061822] px-3 text-sm text-[#002430] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00A3C7]/40"
                  >
                    <option value="">Use default or custom Chat ID</option>
                    {configuredTelegramGroups.map((g) => (
                      <option key={g.chatId} value={g.chatId}>
                        {g.label} ({g.chatId})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="scan-tg-chat-id"
                  className="block text-xs font-semibold text-[#00384b] dark:text-[#d9eef5]"
                >
                  Telegram Chat ID or @channel
                </label>
                <input
                  id="scan-tg-chat-id"
                  type="text"
                  value={telegramChatId}
                  onChange={(e) => {
                    setTelegramChatId(e.target.value);
                    setTelegramError('');
                  }}
                  placeholder="Leave blank to use default group"
                  className="w-full min-h-[44px] rounded-xl border border-[#cde3ea] dark:border-white/15 bg-white dark:bg-[#061822] px-3.5 text-sm font-mono text-[#002430] dark:text-white placeholder:font-sans placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] focus:outline-none focus:ring-2 focus:ring-[#00A3C7]/40"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="scan-tg-caption"
                  className="block text-xs font-semibold text-[#00384b] dark:text-[#d9eef5]"
                >
                  Caption (optional)
                </label>
                <textarea
                  id="scan-tg-caption"
                  rows={3}
                  maxLength={1024}
                  value={telegramCaption}
                  onChange={(e) => setTelegramCaption(e.target.value)}
                  placeholder="Add note, merchant outlet, MID, or TID..."
                  className="w-full rounded-xl border border-[#cde3ea] dark:border-white/15 bg-white dark:bg-[#061822] p-3 text-sm text-[#002430] dark:text-white placeholder:text-zinc-500 dark:placeholder:text-[#89b1c9] focus:outline-none focus:ring-2 focus:ring-[#00A3C7]/40 resize-none"
                />
              </div>

              {telegramError && (
                <p className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 rounded-xl px-3 py-2">
                  {telegramError}
                </p>
              )}

              <button
                type="button"
                disabled={isSendingTelegram}
                onClick={() => void handleConfirmSendTelegram()}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#005D7B] hover:bg-[#004a63] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 transition-colors"
              >
                {isSendingTelegram ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Converting &amp; Sending PDF...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Send All {telegramTarget.pages.length} Page{telegramTarget.pages.length === 1 ? '' : 's'} as PDF
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
