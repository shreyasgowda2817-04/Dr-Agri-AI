import { useTranslation } from 'react-i18next';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UploadCloud,
  Loader2,
  Camera,
  Image as ImageIcon,
  RefreshCw,
  X,
  MapPin,
  AlertTriangle,
  CloudOff,
  Share2,
  ShieldCheck,
  Plus,
  History,
  Crown,
  Scan as ScanIcon,
  FileText,
  Info,
  Sprout,
  HeartPulse,
  FlaskConical,
  ShoppingBag,
  TrendingUp,
  UserCheck,
  CheckCircle2,
  Mic,
  MicOff,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import PageTabBar from '../components/ui/PageTabBar';
import ScanHistory from './ScanHistory';
import api from '../services/api';
import jsPDF from 'jspdf';
import { toast } from 'react-toastify';
import { defaultUIStrings, getUIStrings } from '../utils/uiStrings';
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import { speakText, stopSpeaking, normalizeLangCode } from '../utils/languageUtils';
import { compressCropImage, analyzeClientImageQuality, formatBytes } from '../utils/imageUtils';
import {
  enqueueOfflineScan,
  getQueuedScans,
  removeQueuedScan,
  dataUrlToFile,
} from '../utils/offlineScanQueue';

import AnalysisCard from '../components/scan/AnalysisCard';
import DiseaseOverview from '../components/scan/DiseaseOverview';
import AIInsights from '../components/scan/AIInsights';
import TreatmentTable from '../components/scan/TreatmentTable';
import RecoveryPlan from '../components/scan/RecoveryPlan';
import RecoveryTracker from '../components/scan/RecoveryTracker';
import PreventionAndSafety from '../components/scan/PreventionAndSafety';
import RecommendedProducts from '../components/scan/RecommendedProducts';
import ActionPanel from '../components/scan/ActionPanel';
import HistorySidebar from '../components/scan/HistorySidebar';
import ScanPhotoGuide from '../components/scan/ScanPhotoGuide';

const MAX_SCAN_IMAGES = 3;

const CROP_OPTIONS = [
  'Tomato', 'Rice / Paddy', 'Maize', 'Potato', 'Chili', 'Cotton',
  'Onion', 'Wheat', 'Sugarcane', 'Banana', 'Mango', 'Soybean',
  'Coriander', 'Groundnut', 'Brinjal', 'Okra', 'Grapes', 'Citrus', 'Other',
];

const isPlaceholder = (val) => {
  const low = String(val || '').trim().toLowerCase();
  return !low || [
    'unknown', 'none', 'null', 'n/a', 'unconfirmed',
    'unconfirmed crop', 'unverified image', 'unclear leaf',
    'potential foliar stress (unconfirmed)',
  ].includes(low);
};

const REPORT_TABS = [
  { id: 'overview', labelKey: 'tab_overview', label: 'Overview', icon: Info },
  { id: 'symptoms', labelKey: 'tab_symptoms', label: 'Symptoms & Causes', icon: Sprout },
  { id: 'treatment', labelKey: 'tab_treatment', label: 'Treatment', icon: FlaskConical },
  { id: 'prevention', labelKey: 'tab_prevention', label: 'Prevention', icon: ShieldCheck },
  { id: 'products', labelKey: 'tab_products', label: 'Recommended Products', icon: ShoppingBag },
  { id: 'recovery', labelKey: 'tab_recovery', label: 'Recovery Tracking', icon: TrendingUp },
];

const Scan = () => {
  const { t, i18n } = useTranslation();
  const { user } = useSelector((state) => state.auth);
  const [searchParams, setSearchParams] = useSearchParams();
  const validScanTabs = ['new', 'history', 'reports'];
  const requestedTab = searchParams.get('tab');
  const activeTab = validScanTabs.includes(requestedTab) ? requestedTab : 'new';

  const handleSelectTab = (tabId) => {
    const next = validScanTabs.includes(tabId) ? tabId : 'new';
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'new') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setSearchParams(nextParams);
  };

  // Multi-image upload state
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [analysisStage, setAnalysisStage] = useState('idle'); // idle | checking | uploading | finalizing
  const [analysisError, setAnalysisError] = useState(null); // honest API error state
  const [result, setResult] = useState(null);
  const [reportTab, setReportTab] = useState('overview');
  const [previousReport, setPreviousReport] = useState(null);
  const [uiStrings, setUiStrings] = useState(defaultUIStrings);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Recent scans + AI service availability
  const [recentScans, setRecentScans] = useState([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);

  // Optional context form fields
  const [farms, setFarms] = useState([]);
  const [selectedPlotId, setSelectedPlotId] = useState('');
  const [cropHint, setCropHint] = useState('');
  const [symptomsNote, setSymptomsNote] = useState('');
  const [parentReportId, setParentReportId] = useState(null);

  // Quota & offline queue
  const [quota, setQuota] = useState(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [queuedScans, setQueuedScans] = useState([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Modals
  const [showOfflineConsentModal, setShowOfflineConsentModal] = useState(false);
  const [pendingOfflineCoords, setPendingOfflineCoords] = useState(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareIncludeLocation, setShareIncludeLocation] = useState(false);
  const [shareSubmitting, setShareSubmitting] = useState(false);

  // Camera
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraLoading, setCameraLoading] = useState(false);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const nativeCameraInputRef = useRef(null);
  const abortRef = useRef(null);
  const inFlightRef = useRef(false);
  const scanIdempotencyKeyRef = useRef('');

  const primaryFile = images[0]?.file || null;
  const primaryPreview = images[0]?.preview || null;
  const activeVoiceLang = i18n?.language || user?.preferred_language || 'en';

  const {
    isListening: isListeningSymptoms,
    transcript: symptomTranscript,
    interimTranscript: symptomInterim,
    resetTranscript: resetSymptomTranscript,
    toggleListening: toggleSymptomVoice,
    stopListening: stopSymptomVoice,
    error: symptomVoiceError,
    hasSupport: hasVoiceSupport,
  } = useSpeechRecognition(activeVoiceLang, { continuous: false });

  const symptomBaseRef = useRef('');
  useEffect(() => {
    if (symptomTranscript) {
      const combined = [symptomBaseRef.current, symptomTranscript].filter(Boolean).join(' ').trim();
      setSymptomsNote(combined);
    }
  }, [symptomTranscript]);

  useEffect(() => {
    if (symptomVoiceError) {
      toast.error(symptomVoiceError);
    }
  }, [symptomVoiceError]);

  useEffect(() => () => stopSpeaking(), []);

  useEffect(() => {
    const activeLang = i18n?.language || user?.preferred_language || 'en';
    setUiStrings(getUIStrings(activeLang));
  }, [i18n?.language, user?.preferred_language]);

  const refreshMeta = useCallback(async () => {
    setLoadingRecent(true);
    try {
      const [farmsRes, quotaRes, histRes, statusRes] = await Promise.all([
        api.get('/farms').catch(() => ({ data: [] })),
        api.get('/ml/quota').catch(() => ({ data: null })),
        api.get('/reports/history', { params: { limit: 4 } }).catch(() => ({ data: [] })),
        api.get('/ml/status').catch(() => ({ data: null })),
      ]);
      if (Array.isArray(farmsRes?.data)) setFarms(farmsRes.data);
      if (quotaRes?.data && typeof quotaRes.data.scans_used === 'number') setQuota(quotaRes.data);
      const histItems = Array.isArray(histRes?.data) ? histRes.data : (histRes?.data?.items || []);
      setRecentScans(histItems);
      if (statusRes?.data?.status) setAiStatus(statusRes.data.status);
    } finally {
      setLoadingRecent(false);
    }
  }, []);

  const refreshOfflineQueue = useCallback(async () => {
    const rows = await getQueuedScans(user?.id);
    setQueuedScans(rows || []);
  }, [user?.id]);

  useEffect(() => {
    refreshMeta();
    refreshOfflineQueue();

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      abortRef.current?.abort();
    };
  }, [refreshMeta, refreshOfflineQueue]);

  // Fetch linked previous scan ONLY when result changes
  useEffect(() => {
    const reportId = result?.id || result?._id;
    if (!reportId) {
      setPreviousReport(null);
      return;
    }
    api.get(`/reports/${reportId}/previous`)
      .then((res) => setPreviousReport(res?.data || null))
      .catch(() => setPreviousReport(null));
  }, [result?.id, result?._id]);

  const resetForNewScan = useCallback(() => {
    abortRef.current?.abort();
    inFlightRef.current = false;
    setLoading(false);
    setAnalysisStage('idle');
    setAnalysisError(null);
    setResult(null);
    setPreviousReport(null);
    setImages([]);
    setReportTab('overview');
    setParentReportId(null);
    scanIdempotencyKeyRef.current = '';
  }, []);

  const startFollowUpScan = (report) => {
    if (!report) return;
    resetForNewScan();
    setParentReportId(report.id || report._id || null);
    if (report.farm_plot_id) setSelectedPlotId(report.farm_plot_id);
    if (report.crop_name && !isPlaceholder(report.crop_name)) setCropHint(report.crop_name);
    handleSelectTab('new');
    toast.info('Linked as a follow-up check for recovery tracking.');
  };

  const processIncomingFiles = async (rawFiles) => {
    const valid = Array.from(rawFiles || []).filter((f) => f && f.type?.startsWith('image/'));
    if (!valid.length) {
      toast.error('Please select valid image files (JPG, PNG, WebP).');
      return;
    }

    const availableSlots = Math.max(0, MAX_SCAN_IMAGES - images.length);
    const toProcess = valid.slice(0, availableSlots > 0 ? availableSlots : MAX_SCAN_IMAGES);
    if (toProcess.length < valid.length) {
      toast.info(`You can upload up to ${MAX_SCAN_IMAGES} photos per scan.`);
    }

    const processed = await Promise.all(
      toProcess.map(async (f) => {
        const compressed = await compressCropImage(f);
        const quality = await analyzeClientImageQuality(compressed.file);
        const previewUrl = URL.createObjectURL ? URL.createObjectURL(compressed.file) : '';
        return {
          file: compressed.file,
          preview: previewUrl,
          originalBytes: compressed.originalBytes,
          compressedBytes: compressed.compressedBytes,
          wasCompressed: compressed.wasCompressed,
          qualityWarning: quality.warning,
        };
      })
    );

    setImages((prev) => {
      const merged = availableSlots > 0 ? [...prev, ...processed] : processed;
      return merged.slice(0, MAX_SCAN_IMAGES);
    });
    scanIdempotencyKeyRef.current = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `scan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    setResult(null);
    setAnalysisError(null);
    stopCamera();
  };

  const handleFileChange = (e) => {
    if (e.target.files?.length) {
      processIncomingFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleRemoveImage = (idx) => {
    scanIdempotencyKeyRef.current = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleRetakeSingle = (idx) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
    fileInputRef.current?.click();
  };

  const startCamera = async (mode = facingMode) => {
    try {
      setCameraLoading(true);
      stopCamera();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        nativeCameraInputRef.current?.click();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      setIsCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      if (nativeCameraInputRef.current) {
        nativeCameraInputRef.current.click();
      } else {
        toast.error('Camera access denied or unavailable.');
      }
    } finally {
      setCameraLoading(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsCameraActive(false);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current || document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      async (blob) => {
        if (blob) {
          const capturedFile = new File([blob], `crop-scan-${Date.now()}.jpg`, { type: 'image/jpeg' });
          await processIncomingFiles([capturedFile]);
          toast.success('Photo captured!');
        }
      },
      'image/jpeg',
      0.92
    );
  };

  useEffect(() => () => stopCamera(), []);

  const handleConfirmOfflineSave = async () => {
    try {
      await enqueueOfflineScan({
        owner: user?.id,
        files: images.map((img) => img.file),
        cropHint: cropHint || (selectedPlotId ? 'Linked Farm Plot' : 'Crop Leaf'),
        plotId: selectedPlotId,
        location: pendingOfflineCoords,
        consentGranted: true,
      });
      setShowOfflineConsentModal(false);
      await refreshOfflineQueue();
      toast.success('Saved scan safely to offline queue.');
    } catch (err) {
      toast.error(err.message || 'Could not queue offline scan.');
    }
  };

  const handleSyncOfflineScans = async () => {
    if (!navigator.onLine) {
      toast.info('Connect to internet before uploading queued scans.');
      return;
    }
    setSyncingQueue(true);
    let uploaded = 0;
    let lastUploadedResult = null;
    try {
      for (const entry of queuedScans) {
        if (!user?.id || entry.owner !== user.id || !entry.files?.length) continue;
        const formData = new FormData();
        const restored = entry.files.map((f) => dataUrlToFile(f.dataUrl, f.name, f.type));
        formData.append('idempotency_key', entry.id);
        formData.append('file', restored[0]);
        for (const extra of restored.slice(1)) formData.append('files', extra);
        if (entry.plotId) formData.append('plot_id', entry.plotId);
        if (entry.cropHint && entry.cropHint !== 'Crop Leaf') formData.append('crop_name', entry.cropHint);
        if (entry.location?.latitude) formData.append('latitude', String(entry.location.latitude));
        if (entry.location?.longitude) formData.append('longitude', String(entry.location.longitude));
        formData.append('language', i18n?.language || user?.preferred_language || 'en');

        const res = await api.post('/ml/predict', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        lastUploadedResult = res.data;
        await removeQueuedScan(entry.id, user.id);
        uploaded++;
      }
      if (uploaded > 0) {
        if (lastUploadedResult) {
          setResult(lastUploadedResult);
          setReportTab('overview');
        }
        toast.success(`Uploaded ${uploaded} queued scan${uploaded > 1 ? 's' : ''}!`);
        await refreshOfflineQueue();
        await refreshMeta();
      }
    } catch (err) {
      toast.error(
        err.response?.data?.detail?.message ||
        'Analysis is temporarily unavailable. Please try again.'
      );
    } finally {
      await refreshOfflineQueue();
      setSyncingQueue(false);
    }
  };

  const handleCancelAnalysis = () => {
    abortRef.current?.abort();
    inFlightRef.current = false;
    setLoading(false);
    setAnalysisStage('idle');
    toast.info('Analysis cancelled.');
  };

  const handleScan = async () => {
    if (!images.length || inFlightRef.current) return;
    if (isListeningSymptoms) stopSymptomVoice();
    stopSpeaking();

    const getCoords = () =>
      new Promise((resolve) => {
        if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
            () => resolve(null),
            { timeout: 3000 }
          );
        } else resolve(null);
      });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const coords = await getCoords();
      setPendingOfflineCoords(coords);
      setShowOfflineConsentModal(true);
      return;
    }

    inFlightRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setAnalysisError(null);
    setResult(null);
    setAnalysisStage('checking');

    try {
      const coords = await getCoords();
      if (controller.signal.aborted) return;

      const formData = new FormData();
      formData.append('file', images[0].file);
      for (const extra of images.slice(1)) formData.append('files', extra.file);
      if (selectedPlotId) formData.append('plot_id', selectedPlotId);
      if (cropHint.trim()) formData.append('crop_name', cropHint.trim());
      if (symptomsNote.trim()) formData.append('symptoms', symptomsNote.trim());
      if (parentReportId) formData.append('parent_report_id', parentReportId);
      if (coords?.latitude) formData.append('latitude', String(coords.latitude));
      if (coords?.longitude) formData.append('longitude', String(coords.longitude));
      formData.append('language', i18n?.language || user?.preferred_language || 'en');
      if (!scanIdempotencyKeyRef.current) {
        scanIdempotencyKeyRef.current = typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `scan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      }
      formData.append('idempotency_key', scanIdempotencyKeyRef.current);

      setAnalysisStage('uploading');
      const res = await api.post('/ml/predict', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: controller.signal,
      });

      setAnalysisStage('finalizing');
      setResult(res.data);
      setReportTab('overview');
      setParentReportId(null);
      refreshMeta();

      if (res.data?.is_uncertain) {
        toast.info('Photo could not be confirmed. Try a clearer photo or ask an expert.');
      } else {
        toast.success('Your crop report is ready!');
      }
    } catch (err) {
      if (err.code === 'ERR_CANCELED' || err.name === 'CanceledError' || err.name === 'AbortError') {
        return;
      }
      const detail = err.response?.data?.detail;
      const status = err.response?.status;
      if (status === 402 || detail?.code === 'SCAN_LIMIT_REACHED') {
        const msg = detail?.message || 'Free plan scan limit reached. Upgrade to continue.';
        setAnalysisError({ type: 'quota', message: msg });
        toast.error(msg);
      } else if (!err.response && (err.message === 'Network Error' || err.code === 'ERR_NETWORK')) {
        setAnalysisError({
          type: 'network',
          message: 'Analysis is temporarily unavailable. Please check your internet connection and try again.',
        });
      } else if (status === 400) {
        const msg = typeof detail === 'string' ? detail : detail?.message || 'Please upload a valid clear leaf photo.';
        setAnalysisError({ type: 'invalid', message: msg });
        toast.error(msg);
      } else {
        setAnalysisError({
          type: 'unavailable',
          message: 'Analysis is temporarily unavailable. Please try again.',
        });
        toast.error('Analysis is temporarily unavailable. Please try again.');
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      setAnalysisStage('idle');
    }
  };

  const handleDownloadPDF = () => {
    if (!result) return;
    const doc = new jsPDF();
    const wrap = (text, x, y, maxW, lh) => {
      const lines = doc.splitTextToSize(String(text || ''), maxW);
      doc.text(lines, x, y);
      return y + lines.length * lh;
    };

    doc.setFillColor(4, 120, 87);
    doc.rect(0, 0, 210, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('Dr Agri AI — Crop Health Report', 15, 16);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date: ${new Date(result.created_at || Date.now()).toLocaleString()}`, 15, 23);

    let y = 40;
    const cropTxt = isPlaceholder(result.crop_name) ? 'Crop not clearly identified' : result.crop_name;
    const diseaseTxt = isPlaceholder(result.disease_name)
      ? 'Problem not confirmed'
      : String(result.disease_name).replace(/___/g, ' ');

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    y = wrap(`${cropTxt} — ${diseaseTxt}`, 15, y, 180, 7);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    const sevTxt = result.is_validated_severity && result.severity ? result.severity : 'Not assessed';
    const areaTxt = !result.is_uncertain && result.affected_area_percentage != null ? `${result.affected_area_percentage}%` : 'Not measured';
    y = wrap(`Severity: ${sevTxt} | Leaf Affected: ${areaTxt} | Status: ${result.diagnostic_status || 'preliminary'}`, 15, y + 2, 180, 5);

    if (result.is_uncertain) {
      y += 4;
      doc.setTextColor(146, 64, 14);
      y = wrap(result.uncertainty_warning || 'We could not confidently identify the problem. Try another photo or consult an expert.', 15, y, 180, 5);
    } else if (!isUncertainResult && result.disease_overview?.description) {
      y += 4;
      doc.setTextColor(51, 65, 85);
      y = wrap(result.disease_overview.description, 15, y, 180, 5);
    }

    if (!result.is_uncertain && result.recommended_treatment?.organic_remedies?.length > 0) {
      y += 6;
      doc.setTextColor(4, 120, 87);
      doc.setFont('helvetica', 'bold');
      doc.text('Natural / Organic Care:', 15, y);
      y += 5;
      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'normal');
      result.recommended_treatment.organic_remedies.forEach((r) => {
        const label = typeof r === 'object' ? (r.name || r.purpose) : r;
        y = wrap(`- ${label}`, 18, y, 175, 5);
      });
    }

    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    wrap('Always confirm serious crop problems with a qualified agronomist and follow product label directions.', 15, Math.max(y + 10, 265), 180, 4);
    doc.save(`DrAgri_Report_${result.scan_id || result.id || 'scan'}.pdf`);
    toast.success('PDF report downloaded!');
  };

  const handleOpenShareModal = () => {
    if (!result?.id && !result?._id) {
      toast.error('Run or open a saved scan first before sharing.');
      return;
    }
    setShowShareModal(true);
  };

  const handleConfirmShare = async (makePublic) => {
    const reportId = result?.id || result?._id;
    if (!reportId) return;
    setShareSubmitting(true);
    try {
      const res = await api.post(`/reports/${reportId}/share`, {
        is_public: makePublic,
        include_location: makePublic ? shareIncludeLocation : false,
      });
      setResult((prev) => ({
        ...prev,
        is_public: makePublic,
        share_consent: makePublic,
        share_token: res.data?.share_token || prev?.share_token,
      }));
      setShowShareModal(false);

      if (!makePublic) {
        toast.info('Report switched back to private.');
        return;
      }

      const tokenSuffix = res.data?.share_token ? `?token=${res.data.share_token}` : '';
      const publicUrl = `${window.location.origin}/report/${reportId}${tokenSuffix}`;
      await navigator.clipboard?.writeText(publicUrl);
      toast.success('Share link enabled & copied!');
    } catch {
      toast.error('Could not update sharing settings.');
    } finally {
      setShareSubmitting(false);
    }
  };

  const handleListen = (onEnd) => {
    if (!result) {
      onEnd?.();
      return;
    }

    const activeLang = normalizeLangCode(i18n?.language || user?.preferred_language || 'en');
    const cropTxt = isPlaceholder(result.crop_name)
      ? t('crop_unclear_msg', 'We could not clearly identify your crop.')
      : result.crop_name;
    const diseaseTxt = isPlaceholder(result.disease_name)
      ? (result.uncertainty_warning || t('problem_uncertain_msg', 'Problem could not be confirmed.'))
      : String(result.disease_name).replace(/___/g, ' ');

    const caution = {
      kn: 'ರೋಗ ಖಚಿತವಾಗಿಲ್ಲ. ಸ್ಪಷ್ಟವಾದ ಫೋಟೋ ಮತ್ತೆ ತೆಗೆಯಿರಿ ಅಥವಾ ತಜ್ಞರನ್ನು ಕೇಳಿ.',
      hi: 'रोग की पुष्टि नहीं हुई। साफ फोटो फिर लें या विशेषज्ञ से पूछें।',
    }[activeLang] || 'The problem is unconfirmed. Take a clearer photo or ask an expert.';
    const speechParts = isUncertainResult ? [caution] : [cropTxt, diseaseTxt];

    if (
      !isUncertainResult &&
      result.is_validated_severity !== false &&
      result.severity &&
      !isPlaceholder(result.severity)
    ) {
      speechParts.push(`${t('severity_label', 'Severity')}: ${result.severity}`);
    }

    const immediateSteps = Array.isArray(result.recovery_plan?.immediate_actions)
      ? result.recovery_plan.immediate_actions.slice(0, 2).filter(Boolean)
      : [];
    if (!isUncertainResult && immediateSteps.length > 0) {
      speechParts.push(immediateSteps.join('. '));
    } else if (!isUncertainResult && result.disease_overview?.description) {
      speechParts.push(result.disease_overview.description);
    }

    speakText(speechParts.filter(Boolean).join('. '), activeVoiceLang, {
      rate: activeLang === 'kn' || activeLang === 'hi' ? 0.92 : 0.95,
      onEnd,
      onError: onEnd,
      onUnsupported: () => {
        toast.error(
          activeLang === 'kn'
            ? 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಓದುವಿಕೆ ಬೆಂಬಲಿತವಾಗಿಲ್ಲ.'
            : activeLang === 'hi'
              ? 'इस ब्राउज़र में वॉइस रीडिंग उपलब्ध नहीं है।'
              : 'Read-aloud is not supported in this browser.'
        );
        onEnd?.();
      },
    });
  };

  const anyQualityWarning = images.find((img) => img.qualityWarning)?.qualityWarning || null;
  const isUncertainResult = Boolean(
    result && (
      result.is_uncertain ||
      result.is_validated_severity === false ||
      ['needs_retake', 'unavailable'].includes(String(result.diagnostic_status || '').toLowerCase()) ||
      (result.confidence_score != null && Number(result.confidence_score) < 55)
    )
  );

  // Determine whether Recovery Comparison is genuinely valid
  const bothInconclusive = Boolean(previousReport?.is_uncertain && result?.is_uncertain);
  const eitherInconclusive = Boolean(previousReport?.is_uncertain || result?.is_uncertain);

  return (
    <div className="w-full max-w-full relative">
      <HistorySidebar
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        onSelectHistory={(item) => {
          setResult(item);
          setReportTab('overview');
          setImages([]);
        }}
      />

      <div className="max-w-[1400px] mx-auto w-full space-y-4">
        {/* Clean Header (Duplicate Scan History button removed) */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
          <div>
            <h1 className="text-[20px] sm:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">
              {t('crop_health_title', 'Crop Health')} <span className="text-[#047857] dark:text-[#D3F881]">{t('scan_badge', 'Scan')}</span>
            </h1>
            <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
              {t('scan_subtitle', 'Upload up to 3 clear leaf photos to check crop health and get safe next steps.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {quota && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] text-gray-700 dark:text-gray-200">
                <Crown size={13} className={quota.is_premium ? 'text-amber-500' : 'text-[#047857]'} />
                {quota.is_premium ? (
                  <span>{t('pro_unlimited_scans', 'Pro · Unlimited Scans')}</span>
                ) : (
                  <span>{quota.scans_used}/{quota.limit} {t('free_scans_used', 'Free Scans Used')}</span>
                )}
                {!quota.is_premium && (
                  <Link to="/settings?tab=billing" className="text-[#047857] dark:text-[#D3F881] underline ml-1">
                    {t('upgrade', 'Upgrade')}
                  </Link>
                )}
              </div>
            )}
            {!isOnline && (
              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                <CloudOff size={13} /> {t('offline', 'Offline')}
              </span>
            )}
          </div>
        </div>

        {/* Internal Navigation Tabs (Only Navigation Control) */}
        <PageTabBar
          tabs={[
            { id: 'new', label: t('new_scan', 'New Scan'), icon: ScanIcon },
            { id: 'history', label: t('scan_history', 'Scan History'), icon: History },
            { id: 'reports', label: t('disease_reports', 'Disease Reports'), icon: FileText },
          ]}
          activeTab={activeTab}
          onChange={handleSelectTab}
        />

        {activeTab === 'history' || activeTab === 'reports' ? (
          <ScanHistory
            embedded
            filterPreset={activeTab === 'reports' ? 'reports' : 'all'}
            onSelectReport={(report) => {
              setResult(report);
              setReportTab('overview');
              setImages([]);
              handleSelectTab('new');
            }}
            onStartNewScan={() => {
              resetForNewScan();
              handleSelectTab('new');
            }}
          />
        ) : (
          <div className="space-y-5">
            {/* Offline Queue Sync Bar */}
            {queuedScans.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                  <CloudOff size={18} />
                  <span>{queuedScans.length} {t('scans_waiting_upload', 'saved scan(s) waiting to upload')}</span>
                </div>
                <button
                  type="button"
                  onClick={handleSyncOfflineScans}
                  disabled={syncingQueue}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw size={14} className={syncingQueue ? 'animate-spin' : ''} />
                  {syncingQueue ? t('uploading', 'Uploading...') : t('upload_now', 'Upload Now')}
                </button>
              </div>
            )}

            {/* Honest AI Outage Notice (before farmer uploads) */}
            {aiStatus === 'unavailable' && !result && !loading && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
                  <AlertTriangle size={18} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>{t('ai_outage_notice', 'AI photo analysis is temporarily unavailable right now. You can still consult an expert directly.')}</span>
                </div>
                <Link
                  to="/consult"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46]"
                >
                  <UserCheck size={14} /> {t('consult_expert', 'Consult Expert')}
                </Link>
              </div>
            )}

            {/* Follow-up Link Banner */}
            {parentReportId && !result && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-[#047857]/30 flex items-center justify-between gap-3 text-xs font-semibold text-[#047857] dark:text-[#D3F881]">
                <span>Follow-up photo will be linked to your earlier scan for recovery tracking.</span>
                <button type="button" onClick={() => setParentReportId(null)} className="underline cursor-pointer">
                  Unlink
                </button>
              </div>
            )}

            <AnimatePresence mode="wait">
              {/* ── PHASE 4: MODERN ANALYSIS EXPERIENCE ── */}
              {loading && (
                <motion.div
                  key="analyzing"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="bg-white dark:bg-[#13261F] rounded-2xl p-6 sm:p-8 border border-gray-200/80 dark:border-[#1E3B2F] shadow-xs"
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                    <div className="lg:col-span-5 relative rounded-2xl overflow-hidden bg-slate-900 h-64 sm:h-80 border border-gray-200 dark:border-[#1E3B2F]">
                      {primaryPreview && (
                        <img src={primaryPreview} alt="Crop being checked" className="w-full h-full object-contain opacity-90" />
                      )}
                      {/* Subtle animated scanning line (reduced-motion safe via CSS class) */}
                      <motion.div
                        aria-hidden="true"
                        animate={{ y: ['0%', '100%', '0%'] }}
                        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#34d399] to-transparent shadow-[0_0_16px_4px_rgba(52,211,153,0.45)] motion-reduce:hidden"
                      />
                    </div>
                    <div className="lg:col-span-7 space-y-5">
                      <div>
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                          <Loader2 size={20} className="animate-spin text-[#047857]" />
                          {t('analyzing_crop_photo', 'Analysing Your Crop Photo')}
                        </h2>
                        <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                          {t('keep_page_open', 'Checking the image carefully. Please keep this page open.')}
                        </p>
                      </div>

                      {/* Genuine Processing Stages (no fake percentage progress) */}
                      <div className="space-y-2.5 text-sm">
                        {[
                          { id: 'checking', label: t('stage_checking', 'Checking photo quality & lighting'), done: analysisStage !== 'checking' },
                          { id: 'uploading', label: t('stage_uploading', 'Sending photo for AI crop check'), done: analysisStage === 'finalizing' },
                          { id: 'finalizing', label: t('stage_finalizing', 'Preparing your report'), done: false },
                        ].map((st) => {
                          const isCurrent = analysisStage === st.id;
                          return (
                            <div key={st.id} className="flex items-center gap-2.5">
                              {st.done ? (
                                <CheckCircle2 size={17} className="text-[#047857] shrink-0" />
                              ) : isCurrent ? (
                                <Loader2 size={17} className="animate-spin text-[#047857] shrink-0" />
                              ) : (
                                <span className="w-4 h-4 rounded-full border-2 border-gray-300 dark:border-gray-600 shrink-0" />
                              )}
                              <span className={st.done || isCurrent ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}>
                                {st.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Loading Skeletons */}
                      <div className="space-y-2 pt-2">
                        <div className="h-4 w-3/4 rounded-md bg-gray-100 dark:bg-slate-800 animate-pulse" />
                        <div className="h-4 w-1/2 rounded-md bg-gray-100 dark:bg-slate-800 animate-pulse" />
                      </div>

                      <button
                        type="button"
                        onClick={handleCancelAnalysis}
                        className="px-4 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-700 dark:text-gray-200 hover:border-rose-400 hover:text-rose-600 transition cursor-pointer"
                      >
                        {t('cancel_analysis', 'Cancel Analysis')}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* ── PHASE 5: FULL-WIDTH REDESIGNED DIAGNOSIS REPORT ── */}
              {result && !loading && (
                <motion.div
                  key="report"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="space-y-5 w-full"
                >
                  <AnalysisCard
                    result={result}
                    onRetake={resetForNewScan}
                    onRequestExpert={() => document.getElementById('action-ask-expert-btn')?.click()}
                  />

                  {/* 6 Clean Report Tabs */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-gray-200 dark:border-[#1E3B2F]">
                    {REPORT_TABS.map((tab) => {
                      const Icon = tab.icon;
                      const active = reportTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setReportTab(tab.id)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-bold whitespace-nowrap rounded-t-xl border-b-2 transition cursor-pointer ${
                            active
                              ? 'border-[#047857] text-[#047857] dark:text-[#D3F881] bg-[#047857]/5 dark:bg-emerald-950/30'
                              : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                          }`}
                        >
                          <Icon size={15} />
                          <span>{t(tab.labelKey, tab.label)}</span>
                        </button>
                      );
                    })}
                  </div>

                  {reportTab === 'overview' && (
                    <div className="space-y-4">
                      <AIInsights result={result} />
                      {!isUncertainResult && result.disease_overview?.description && (
                        <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 border border-gray-200/80 dark:border-[#1E3B2F]">
                          <h3 className="text-base font-bold text-gray-900 dark:text-white mb-2">Summary</h3>
                          <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
                            {result.disease_overview.description}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {reportTab === 'symptoms' && <DiseaseOverview result={result} />}

                  {reportTab === 'treatment' && <TreatmentTable result={result} />}

                  {reportTab === 'prevention' && (
                    <div className="space-y-4">
                      <RecoveryPlan result={result} />
                      <PreventionAndSafety result={result} ui={uiStrings} />
                    </div>
                  )}

                  {reportTab === 'products' && (
                    isUncertainResult ? (
                      <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200">
                        Product suggestions are withheld because this diagnosis is uncertain. Retake a clear photo or consult a crop expert before buying any inputs.
                      </div>
                    ) : (result.recommended_products || []).length === 0 ? (
                      <div className="p-6 rounded-2xl bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] text-center">
                        <ShoppingBag size={24} className="mx-auto text-gray-400 mb-2" />
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                          No matching products recommended for this report.
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          Follow the care tips in Treatment and Prevention, or ask an expert for local options.
                        </p>
                      </div>
                    ) : (
                      <RecommendedProducts result={result} />
                    )
                  )}

                  {reportTab === 'recovery' && (
                    <div className="space-y-5">
                      {/* Phase 6: Strict Recovery Comparison */}
                      <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 border border-gray-200/80 dark:border-[#1E3B2F]">
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                          <div>
                            <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                              <HeartPulse size={18} className="text-[#047857] dark:text-[#D3F881]" />
                              {t('before_after_comparison', 'Before & After Comparison')}
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              Only compares scans linked to the same crop and farm plot.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => startFollowUpScan(result)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-xs font-bold cursor-pointer"
                          >
                            <Camera size={14} /> {t('upload_followup_photo', 'Upload Follow-Up Photo')}
                          </button>
                        </div>

                        {!previousReport ? (
                          <div className="p-5 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-dashed border-gray-200 dark:border-[#1E3B2F] text-center">
                            <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                              {t('no_linked_earlier_scan', 'No linked earlier scan found for comparison.')}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                              Link your scans to the same farm plot or use "Upload Follow-Up Photo" in 7 days to compare progress.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {eitherInconclusive && (
                              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                                {bothInconclusive
                                  ? 'Recovery cannot be determined because both scans are inconclusive. Retake clearer photos in natural daylight or ask a crop expert.'
                                  : 'Recovery cannot be reliably measured because one of these scans is inconclusive.'}
                              </div>
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F] space-y-2">
                                <p className="text-xs font-bold uppercase text-gray-500 dark:text-gray-400">
                                  Previous ({previousReport.created_at ? new Date(previousReport.created_at).toLocaleDateString() : 'Earlier'})
                                </p>
                                {previousReport.image_url && (
                                  <img
                                    src={previousReport.image_url}
                                    alt="Previous crop photo"
                                    className="w-full h-44 rounded-lg object-cover border border-gray-200 dark:border-[#1E3B2F]"
                                  />
                                )}
                                <p className="font-bold text-gray-900 dark:text-white text-sm">
                                  {isPlaceholder(previousReport.disease_name)
                                    ? 'Inconclusive scan'
                                    : String(previousReport.disease_name).replace(/___/g, ' ')}
                                </p>
                                <p className="text-xs text-gray-600 dark:text-gray-300">
                                  Severity: {previousReport.is_validated_severity && previousReport.severity ? previousReport.severity : 'Not assessed'}
                                </p>
                              </div>
                              <div className="p-4 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-[#047857]/30 space-y-2">
                                <p className="text-xs font-bold uppercase text-[#047857] dark:text-[#D3F881]">
                                  Current ({result.created_at ? new Date(result.created_at).toLocaleDateString() : 'Today'})
                                </p>
                                {result.image_url && (
                                  <img
                                    src={result.image_url}
                                    alt="Current crop photo"
                                    className="w-full h-44 rounded-lg object-cover border border-gray-200 dark:border-[#1E3B2F]"
                                  />
                                )}
                                <p className="font-bold text-gray-900 dark:text-white text-sm">
                                  {isPlaceholder(result.disease_name)
                                    ? 'Inconclusive scan'
                                    : String(result.disease_name).replace(/___/g, ' ')}
                                </p>
                                <p className="text-xs text-gray-600 dark:text-gray-300">
                                  Severity: {result.is_validated_severity && result.severity ? result.severity : 'Not assessed'}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <RecoveryTracker result={result} onUpdateReport={(updated) => setResult(updated)} />
                    </div>
                  )}

                  <ActionPanel
                    result={result}
                    onDownloadPDF={handleDownloadPDF}
                    onShare={handleOpenShareModal}
                    onListen={handleListen}
                    onSaveHistory={() => setIsHistoryOpen(true)}
                    onScanAnother={resetForNewScan}
                    onUpdateReport={(updated) => setResult(updated)}
                  />
                </motion.div>
              )}

              {/* ── PHASE 3: 60% / 40% INITIAL SCAN PAGE ── */}
              {!loading && !result && (
                <motion.div
                  key="upload"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
                >
                  {/* LEFT SECTION (~60%): Upload + Optional Context + Analyse CTA */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* Honest Service / Network Error Card (NEVER disguised as a diagnosis) */}
                    {analysisError && (
                      <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-3">
                        <div className="flex items-start gap-3">
                          <AlertTriangle className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" size={20} />
                          <div>
                            <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200">
                              {t('could_not_complete_analysis', 'Could Not Complete Analysis')}
                            </h3>
                            <p className="text-sm text-rose-800 dark:text-rose-300 mt-1">
                              {analysisError.message}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2.5 pl-8">
                          <button
                            type="button"
                            onClick={handleScan}
                            className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] cursor-pointer"
                          >
                            {t('try_again', 'Try Again')}
                          </button>
                          <Link
                            to="/consult"
                            className="px-4 py-2 rounded-xl bg-white dark:bg-[#0D1A15] border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold"
                          >
                            {t('consult_expert', 'Consult Expert')}
                          </Link>
                          {analysisError.type === 'network' && images.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowOfflineConsentModal(true)}
                              className="px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-bold cursor-pointer"
                            >
                              {t('save_offline', 'Save Offline')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F] space-y-5">
                      <input ref={fileInputRef} type="file" multiple className="hidden" accept="image/*" onChange={handleFileChange} />
                      <input ref={nativeCameraInputRef} type="file" className="hidden" accept="image/*" capture="environment" onChange={handleFileChange} />

                      {/* Large Drag-and-Drop Area or Camera */}
                      {isCameraActive ? (
                        <div className="relative rounded-2xl bg-black overflow-hidden h-80 sm:h-96">
                          <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                          <canvas ref={canvasRef} className="hidden" />
                          <button
                            type="button"
                            onClick={stopCamera}
                            aria-label="Close camera"
                            className="absolute top-3 right-3 p-2 bg-black/60 text-white rounded-full cursor-pointer"
                          >
                            <X size={18} />
                          </button>
                          <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                const next = facingMode === 'environment' ? 'user' : 'environment';
                                setFacingMode(next);
                                startCamera(next);
                              }}
                              className="p-2.5 bg-black/60 text-white rounded-full cursor-pointer"
                              aria-label="Switch camera"
                            >
                              <RefreshCw size={17} />
                            </button>
                            <button
                              type="button"
                              onClick={capturePhoto}
                              className="px-6 py-2.5 bg-[#047857] hover:bg-[#065f46] text-white font-bold text-sm rounded-full shadow-lg inline-flex items-center gap-2 cursor-pointer"
                            >
                              <Camera size={18} /> Capture Photo
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                          onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setIsDragging(false);
                            if (e.dataTransfer.files?.length) processIncomingFiles(e.dataTransfer.files);
                          }}
                          className={`relative rounded-2xl border-2 border-dashed transition-all p-3 sm:p-8 sm:min-h-[250px] flex flex-col items-center justify-center text-center ${
                            isDragging
                              ? 'border-[#047857] bg-[#047857]/10'
                              : 'border-gray-300 dark:border-[#1E3B2F] bg-[#F8FAFC] dark:bg-[#0D1A15] hover:border-[#047857]'
                          }`}
                        >
                          {primaryPreview ? (
                            <div className="w-full space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {images.map((img, idx) => (
                                  <div key={idx} className="relative rounded-xl overflow-hidden border border-gray-200 dark:border-[#1E3B2F] bg-black aspect-[4/3]">
                                    <img src={img.preview} alt={`Crop photo ${idx + 1}`} className="w-full h-full object-cover" />
                                    <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleRetakeSingle(idx)}
                                        className="px-2 py-1 rounded-md bg-white/20 backdrop-blur-xs text-white text-xs font-semibold hover:bg-white/30 cursor-pointer"
                                      >
                                        {t('retake', 'Retake')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveImage(idx)}
                                        aria-label={`Remove photo ${idx + 1}`}
                                        className="p-1 rounded-md bg-rose-600/90 text-white hover:bg-rose-700 cursor-pointer"
                                      >
                                        <X size={13} />
                                      </button>
                                    </div>
                                    {img.wasCompressed && (
                                      <span className="absolute top-2 left-2 bg-black/65 text-[#D3F881] text-[10px] font-bold px-2 py-0.5 rounded-full">
                                        {formatBytes(img.compressedBytes)}
                                      </span>
                                    )}
                                  </div>
                                ))}
                                {images.length < MAX_SCAN_IMAGES && (
                                  <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="aspect-[4/3] rounded-xl border-2 border-dashed border-gray-300 dark:border-[#1E3B2F] flex flex-col items-center justify-center gap-1 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:border-[#047857] hover:text-[#047857] cursor-pointer"
                                  >
                                    <Plus size={20} />
                                    <span>{t('add_angle', 'Add Angle')} ({images.length}/{MAX_SCAN_IMAGES})</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="w-16 h-16 rounded-2xl bg-white dark:bg-[#13261F] shadow-xs border border-gray-200/70 dark:border-[#1E3B2F] hidden sm:flex items-center justify-center mb-4 text-[#047857] dark:text-[#D3F881]">
                                <UploadCloud size={32} />
                              </div>
                              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                                {t('drop_leaf_photos', 'Drop leaf photos here')}
                              </h2>
                              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-md">
                                {t('drop_leaf_hint', 'Select up to 3 clear photos (JPG, PNG, or WebP) of affected leaves.')}
                              </p>
                            </>
                          )}

                          <div className="flex w-full flex-wrap items-center justify-center gap-3 mt-3">
                            <button
                              type="button"
                              onClick={() => startCamera()}
                              disabled={cameraLoading}
                              className="inline-flex min-h-12 w-full sm:w-auto justify-center items-center gap-2 px-5 py-2.5 rounded-xl bg-[#047857] hover:bg-[#065f46] text-white text-sm font-bold transition cursor-pointer"
                            >
                              <Camera size={17} /> {t('open_camera', 'Open Camera')}
                            </button>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="inline-flex min-h-12 w-full sm:w-auto justify-center items-center gap-2 px-5 py-2.5 rounded-xl bg-white dark:bg-[#13261F] border border-gray-300 dark:border-[#1E3B2F] hover:border-[#047857] text-gray-800 dark:text-gray-100 text-sm font-bold transition cursor-pointer"
                            >
                              <ImageIcon size={17} /> {t('upload_from_gallery', 'Upload from Gallery')}
                            </button>
                          </div>
                        </div>
                      )}

                      {anyQualityWarning && (
                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                          <span>{anyQualityWarning}</span>
                        </div>
                      )}

                      {/* Optional Crop Details */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label htmlFor="scan-plot-select" className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                            <MapPin size={12} className="inline mr-1 text-[#047857]" />
                            {t('farm_plot_optional', 'Farm Plot (optional)')}
                          </label>
                          <select
                            id="scan-plot-select"
                            value={selectedPlotId}
                            onChange={(e) => setSelectedPlotId(e.target.value)}
                            className="w-full text-sm text-gray-800 dark:text-gray-100 bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 focus:ring-2 focus:ring-[#047857] focus:outline-none"
                          >
                            <option value="">{t('no_specific_plot', 'No specific plot')}</option>
                            {farms.map((farm) => (
                              <option key={farm.id || farm._id} value={farm.id || farm._id}>
                                {farm.name}{farm.area_acres ? ` (${farm.area_acres} acres)` : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label htmlFor="scan-crop-select" className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                            <Sprout size={12} className="inline mr-1 text-[#047857]" />
                            {t('crop_name_optional', 'Crop Name (optional)')}
                          </label>
                          <select
                            id="scan-crop-select"
                            value={cropHint}
                            onChange={(e) => setCropHint(e.target.value)}
                            className="w-full text-sm text-gray-800 dark:text-gray-100 bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 focus:ring-2 focus:ring-[#047857] focus:outline-none"
                          >
                            <option value="">{t('detect_automatically', 'Detect automatically')}</option>
                            {CROP_OPTIONS.map((crop) => (
                              <option key={crop} value={crop}>{crop}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label htmlFor="scan-symptoms-input" className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                            {t('describe_symptoms_optional', 'Describe Symptoms (optional)')}
                          </label>
                          {hasVoiceSupport && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isListeningSymptoms) {
                                  stopSymptomVoice();
                                } else {
                                  symptomBaseRef.current = symptomsNote.trim();
                                  resetSymptomTranscript();
                                  toggleSymptomVoice();
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                                isListeningSymptoms
                                  ? 'bg-rose-500 text-white animate-pulse'
                                  : 'bg-[#047857]/10 text-[#047857] dark:text-[#D3F881] hover:bg-[#047857]/20'
                              }`}
                              aria-label={isListeningSymptoms ? t('stop_listening', 'Stop listening') : t('speak_symptoms', 'Speak symptoms')}
                            >
                              {isListeningSymptoms ? <MicOff size={13} /> : <Mic size={13} />}
                              <span>{isListeningSymptoms ? t('stop_listening', 'Stop listening') : t('speak_symptoms', 'Speak symptoms')}</span>
                            </button>
                          )}
                        </div>
                        {isListeningSymptoms && symptomInterim && (
                          <div className="mb-1.5 px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                            <Mic size={12} className="text-rose-500 shrink-0" />
                            <span className="truncate">{t('hearing_voice', 'Hearing')}: <em>"{symptomInterim}"</em></span>
                          </div>
                        )}
                        <textarea
                          id="scan-symptoms-input"
                          rows={2}
                          value={symptomsNote}
                          onChange={(e) => setSymptomsNote(e.target.value)}
                          placeholder={t('symptoms_placeholder', 'Example: Brown spots appeared on lower leaves after rain 3 days ago.')}
                          className="w-full text-sm text-gray-800 dark:text-gray-100 bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] rounded-xl px-3 py-2.5 focus:ring-2 focus:ring-[#047857] focus:outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleScan}
                        disabled={!primaryFile || loading}
                        className={`w-full py-3.5 rounded-xl font-bold text-base text-white transition flex items-center justify-center gap-2 ${
                          !primaryFile || loading
                            ? 'bg-gray-300 dark:bg-gray-700 cursor-not-allowed'
                            : 'bg-[#047857] hover:bg-[#065f46] shadow-sm cursor-pointer'
                        }`}
                      >
                        <ScanIcon size={19} />
                        {!isOnline ? t('save_photo_offline', 'Save Photo Offline') : t('analyse_my_crop', 'Analyse My Crop')}
                      </button>
                    </div>
                  </div>

                  {/* RIGHT SECTION (~40%): Guide + Recent Scans + Expert Shortcut */}
                  <div className="lg:col-span-5">
                    <ScanPhotoGuide
                      recentScans={recentScans}
                      loadingRecent={loadingRecent}
                      onOpenReport={(scan) => {
                        setResult(scan);
                        setReportTab('overview');
                        setImages([]);
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Offline Queue Explicit Consent Modal */}
      {showOfflineConsentModal && (
        <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#13261F] rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 dark:border-[#1E3B2F] space-y-4">
            <div className="flex items-center gap-3 text-amber-700 dark:text-amber-300">
              <CloudOff size={22} />
              <h3 className="text-base font-bold text-gray-900 dark:text-white">Save Scan Offline?</h3>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
              You appear to be offline. Save your photo locally on this device so you can upload it once internet returns?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowOfflineConsentModal(false)}
                className="px-4 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmOfflineSave}
                className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] cursor-pointer"
              >
                Allow & Save Locally
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Privacy Consent Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#13261F] rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 dark:border-[#1E3B2F] space-y-4">
            <div className="flex items-center gap-2.5 text-[#047857] dark:text-[#D3F881]">
              <Share2 size={20} />
              <h3 className="text-base font-bold text-gray-900 dark:text-white">Share Report Privacy</h3>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
              Reports stay private by default. Turning on sharing lets anyone with the link view this report.
            </p>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200 dark:border-[#1E3B2F] text-xs text-gray-700 dark:text-gray-200 cursor-pointer">
              <input
                type="checkbox"
                checked={shareIncludeLocation}
                onChange={(e) => setShareIncludeLocation(e.target.checked)}
                className="mt-0.5 accent-[#047857]"
              />
              <span>Include linked farm plot name on shared report (optional)</span>
            </label>
            <div className="flex items-center justify-between gap-2 pt-2">
              {result?.is_public ? (
                <button
                  type="button"
                  disabled={shareSubmitting}
                  onClick={() => handleConfirmShare(false)}
                  className="px-3.5 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold hover:bg-rose-50 cursor-pointer"
                >
                  Make Private
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                  <ShieldCheck size={13} /> Private until confirmed
                </span>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowShareModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={shareSubmitting}
                  onClick={() => handleConfirmShare(true)}
                  className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46] disabled:opacity-50 cursor-pointer"
                >
                  {shareSubmitting ? 'Saving...' : 'Enable Link & Copy'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Scan;
