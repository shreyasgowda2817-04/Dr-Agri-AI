import CallCheck from '../components/consultation/CallCheck';
import { createPortal } from 'react-dom';
import CallAlerts from '../components/consultation/CallAlerts';
import ExpertMessages, { useInbox } from '../components/consultation/ExpertMessages';
import { MessageCircle } from 'lucide-react';
import { useTranslation } from "react-i18next";
import { useState, useEffect, useRef, useCallback } from 'react';
import WebRTCVideoCall from '../components/consultation/WebRTCVideoCall';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Video,
  PhoneCall,
  User,
  FileText,
  Activity,
  AlertCircle,
  ShoppingCart,
  CheckCircle,
  Clock,
  X,
  Users,
  Calendar,
  Star,
  DollarSign,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  Image as ImageIcon,
  Check,
  PhoneOff
} from 'lucide-react';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { PageContainer } from '../components/ui/LayoutPrimitives';
import api from '../services/api';
import { resolveWsUrl } from '../utils/apiConfig';
import { readAuthStorage } from '../utils/authStorage';

const ExpertDashboard = () => {
  const { t } = useTranslation();
  const user = useSelector(state => state.auth.user);

  // Active Tab: 'live' | 'appointments' | 'availability' | 'history' | 'reviews' | 'earnings'
  const [activeTab, setActiveTab] = useState('live');

  // Live Consultation State
  const [activeCall, setActiveCall] = useState(false);
  const inbox = useInbox(!activeCall && (user?.id || user?._id), activeTab === 'messages');
  const [roomName, setRoomName] = useState('');
  const [farmerId, setFarmerId] = useState(null);
  const [activeCallId, setActiveCallId] = useState(null);
  const [activePeerName, setActivePeerName] = useState('Farmer');
  const [callConnectedAt, setCallConnectedAt] = useState(null);
  const [caseId, setCaseId] = useState(null);
  const caseGeneration = useRef(0);
  const [caseAccessError, setCaseAccessError] = useState('');

  // AI Triage & Crop Scans State
  const [triageData, setTriageData] = useState(null);
  const [loadingTriage, setLoadingTriage] = useState(false);
  const [farmerCrops, setFarmerCrops] = useState([]);
  const [loadingCrops, setLoadingCrops] = useState(false);
  const [selectedCropImage, setSelectedCropImage] = useState(null);

  // Digital Prescription State
  const [prescriptionForm, setPrescriptionForm] = useState({ diagnosis: '', notes: '', precautions: '', follow_up_at: '' });
  const [sendingPrescription, setSendingPrescription] = useState(false);
  const [supplies, setSupplies] = useState([]);
  const [selectedProducts, setSelectedProducts] = useState([]);

  // Queue State
  const [incomingCall, setIncomingCall] = useState(null);
  const [incomingCallsQueue, setIncomingCallsQueue] = useState([]);
  const [queueLength, setQueueLength] = useState(0);
  const [waitingSince, setWaitingSince] = useState(null);

  // Overview / Stats State
  const [overview, setOverview] = useState({
    total_consultations: 0,
    active_queue_count: 0,
    today_appointments_count: 0,
    average_rating: 0,
    total_reviews: 0,
    total_prescriptions: 0,
    fee_per_consultation: 0.0,
    total_earnings: null,
    is_available: false,
    working_hours: { start: '09:00', end: '18:00', timezone: 'Asia/Kolkata' },
    available_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    specializations: [],
    title: 'Agronomy specialist',
    bio: ''
  });
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [approvalRequired, setApprovalRequired] = useState(false);

  // Appointments / History / Reviews State
  const [appointments, setAppointments] = useState([]);
  const [loadingAppointments, setLoadingAppointments] = useState(false);
  const [appointmentFilter, setAppointmentFilter] = useState('all');
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [reviews, setReviews] = useState([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  // Availability Settings Form State
  const [availabilityForm, setAvailabilityForm] = useState({
    is_available: false,
    working_hours: { start: '09:00', end: '18:00', timezone: 'Asia/Kolkata' },
    available_days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    fee_per_consultation: 0.0,
    title: 'Agronomy specialist',
    specializations: [],
    crops: [],
    experience_years: null,
    bio: ''
  });
  const [savingAvailability, setSavingAvailability] = useState(false);

  // Refs for polling closures
  const activeCallRef = useRef(activeCall);
  const incomingCallRef = useRef(incomingCall);
  const incomingCallsQueueRef = useRef(incomingCallsQueue);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    incomingCallRef.current = incomingCall;
  }, [incomingCall]);

  useEffect(() => {
    incomingCallsQueueRef.current = incomingCallsQueue;
  }, [incomingCallsQueue]);

  const fetchOverviewData = useCallback(async () => {
    try {
      const res = await api.get('/consultations/expert/overview');
      setApprovalRequired(false);
      if (res?.data && typeof res.data === 'object' && !Array.isArray(res.data)) {
        setOverview(prev => ({
          ...prev,
          ...res.data,
          average_rating: typeof res.data.average_rating === 'number' ? res.data.average_rating : (prev.average_rating ?? 0),
          total_consultations: typeof res.data.total_consultations === 'number' ? res.data.total_consultations : (prev.total_consultations ?? 0),
          total_earnings: typeof res.data.total_earnings === 'number' ? res.data.total_earnings : (null),
          fee_per_consultation: typeof res.data.fee_per_consultation === 'number' ? res.data.fee_per_consultation : (prev.fee_per_consultation ?? 0),
          today_appointments_count: typeof res.data.today_appointments_count === 'number' ? res.data.today_appointments_count : (prev.today_appointments_count ?? 0),
          total_reviews: typeof res.data.total_reviews === 'number' ? res.data.total_reviews : (prev.total_reviews ?? 0),
          total_prescriptions: typeof res.data.total_prescriptions === 'number' ? res.data.total_prescriptions : (prev.total_prescriptions ?? 0),
          is_available: res.data.is_available ?? prev.is_available ?? false,
        }));
        setAvailabilityForm(prev => ({
          ...prev,
          is_available: res.data.is_available ?? prev.is_available ?? false,
          working_hours: res.data.working_hours || prev.working_hours,
          available_days: res.data.available_days || prev.available_days,
          fee_per_consultation: res.data.fee_per_consultation ?? prev.fee_per_consultation ?? 0,
          title: res.data.title || prev.title,
          specializations: res.data.specializations || prev.specializations,
          crops: res.data.crops || prev.crops,
          experience_years: res.data.experience_years ?? null,
          bio: res.data.bio || prev.bio
        }));
      }
    } catch (err) {
      if (err.response?.status === 403) setApprovalRequired(true);
      console.warn("Could not load expert overview:", err);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const fetchAppointments = useCallback(async () => {
    setLoadingAppointments(true);
    try {
      const res = await api.get('/consultations/expert/appointments');
      setAppointments(res.data || []);
    } catch (err) {
      console.warn("Could not fetch appointments:", err);
    } finally {
      setLoadingAppointments(false);
    }
  }, []);

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await api.get('/consultations/expert/history');
      setHistory(res.data || []);
    } catch (err) {
      console.warn("Could not fetch history:", err);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const fetchReviews = useCallback(async () => {
    setLoadingReviews(true);
    try {
      const res = await api.get('/consultations/expert/reviews');
      setReviews(res.data || []);
    } catch (err) {
      console.warn("Could not fetch reviews:", err);
    } finally {
      setLoadingReviews(false);
    }
  }, []);

  useEffect(() => {
    const fetchSupplies = async () => {
      try {
        const res = await api.get('/marketplace/supplies');
        setSupplies(res.data || []);
      } catch (err) {
        console.error("Failed to fetch supplies", err);
      }
    };
    fetchSupplies();

    if (user) {
      fetchOverviewData();
      fetchAppointments();
      const checkActiveConsultation = async () => {
        try {
          const res = await api.get('/consultations/my-active-call');
          if (res.data?.has_active_call && ['accepted','in_progress'].includes(res.data.call?.status)) {
            const c = res.data.call;
            setRoomName(c.room_name);
            setActiveCallId(c.id);
            setActivePeerName(c.peer_name || 'Farmer');
            setCallConnectedAt(c.connected_at || null);
            setActiveCall(c.call_type || 'video');
            setActiveTab('live');
            if (c.farmer_id) {
              setFarmerId(c.farmer_id);
              loadCase(c.farmer_id, c.id);
            }
          }
        } catch {}
      };
      checkActiveConsultation();
    }
  }, [user, fetchOverviewData, fetchAppointments]);

  // Tab switch fetcher
  useEffect(() => {
    if (activeTab === 'appointments') fetchAppointments();
    if (activeTab === 'history') fetchHistory();
    if (activeTab === 'reviews') fetchReviews();
    if (activeTab === 'earnings') fetchOverviewData();
  }, [activeTab, fetchAppointments, fetchHistory, fetchReviews, fetchOverviewData]);

  const loadCase = useCallback(async (id, callId) => {
    if (!id || !callId) return;
    const generation = ++caseGeneration.current;
    setCaseId(callId); setFarmerId(id); setTriageData(null); setFarmerCrops([]);
    setSelectedCropImage(null); setSelectedProducts([]); setPrescriptionForm({diagnosis:'',notes:'',precautions:'',follow_up_at:''});
    setCaseAccessError(''); setLoadingTriage(true); setLoadingCrops(true);
    const path = `?call_id=${encodeURIComponent(callId)}`;
    const [summary, scans] = await Promise.allSettled([
      api.get(`/consultations/triage/${encodeURIComponent(id)}${path}`),
      api.get(`/consultations/farmer-crops/${encodeURIComponent(id)}${path}`)
    ]);
    if (generation !== caseGeneration.current) return;
    if (summary.status === 'fulfilled') setTriageData(summary.value.data);
    else setCaseAccessError(summary.reason?.response?.status === 403 ? 'Farmer has not shared crop reports for this case.' : 'Crop history could not be loaded.');
    if (scans.status === 'fulfilled') setFarmerCrops(scans.value.data || []);
    setLoadingTriage(false); setLoadingCrops(false);
  }, []);

  // Dismiss an incoming call cleanly from queue and active slot
  const dismissIncomingCall = useCallback((callId, reason = null, preserveTriage = false) => {
    setIncomingCallsQueue(prev => {
      const filtered = prev.filter(c => c.id !== callId);
      setQueueLength(filtered.length);

      if (incomingCallRef.current?.id === callId) {
        if (filtered.length > 0) {
          const nextCall = filtered[0];
          setIncomingCall(nextCall);

          setWaitingSince(new Date(nextCall.createdAt));
        } else {
          setIncomingCall(null);
          if (!preserveTriage && !activeCallRef.current) {
            setTriageData(null);
            setFarmerCrops([]);
          }
          setWaitingSince(null);
        }
      }
      return filtered;
    });

    if (reason) {
      toast.info(reason);
    }
  }, []);

  // Register an incoming call into queue and activate if idle
  const registerIncomingCall = useCallback((callData) => {
    if (activeCallRef.current) return;
    if (!callData?.id) return;

    const createdTime = callData.createdAt || callData.created_at || new Date().toISOString();
    const callAgeMs = new Date().getTime() - new Date(createdTime).getTime();
    if (callData.invitation_expires_at ? Date.parse(callData.invitation_expires_at) <= Date.now() : callAgeMs >= 150000) return; // Discard expired calls older than 95s

    const normalizedCall = {
      id: callData.id,
      room: callData.room || callData.room_name,
      room_name: callData.room || callData.room_name,
      farmerId: callData.farmerId || callData.farmer_id,
      farmer_id: callData.farmerId || callData.farmer_id,
      farmerName: callData.farmerName || callData.farmer_name || 'Farmer',
      farmer_name: callData.farmerName || callData.farmer_name || 'Farmer',
      callType: callData.callType || callData.call_type || 'video',
      call_type: callData.callType || callData.call_type || 'video',
      crop_issue: callData.crop_issue,
      createdAt: createdTime,
      created_at: createdTime
    };

    setIncomingCallsQueue(prev => {
      const exists = prev.some(c => c.id === normalizedCall.id);
      if (exists) {
        return prev.map(c => c.id === normalizedCall.id ? { ...c, ...normalizedCall } : c);
      }
      return [...prev, normalizedCall];
    });

    // If no active incoming call, or if this updates the currently shown incoming call
    if (!incomingCallRef.current || incomingCallRef.current.id === normalizedCall.id) {
      setIncomingCall(normalizedCall);

      setWaitingSince(new Date(createdTime));
    }

    setQueueLength(prev => Math.max(prev, 1));

  }, []);

  // Real-time Queue Polling Loop (Protected from clearing active calls)
  useEffect(() => {
    if (!user) return;
    let isPolling = true;
    let pollCount = 0;

    const pollQueue = async () => {
      if (!isPolling) return;
      pollCount++;
      try {
        const res = await api.get('/consultations/active-calls');
        const calls = res.data || [];
        setQueueLength(calls.length);

        if (calls.length > 0 && !activeCallRef.current) {
          calls.forEach(c => registerIncomingCall(c));
        } else if (calls.length === 0 && !activeCallRef.current) {
          // Protected check: DO NOT immediately clear incomingCall
          const currentCall = incomingCallRef.current;
          if (currentCall) {
            const callAgeMs = new Date().getTime() - new Date(currentCall.createdAt).getTime();
            if (callAgeMs >= 95000) {
              dismissIncomingCall(currentCall.id, "Consultation request timed out.");
            } else if (callAgeMs >= 6000) {
              try {
                const statusRes = await api.get(`/consultations/call/${currentCall.id}/status`);
                const status = statusRes.data?.status;
                if (status && status !== 'calling') {
                  const msg = status === 'cancelled'
                    ? 'The farmer cancelled the consultation request.'
                    : status === 'missed'
                    ? 'Consultation request timed out.'
                    : null;
                  dismissIncomingCall(currentCall.id, msg);
                }
              } catch {}
            }
          }
        }

        // Keep appointments list & overview counters synced automatically
        if (pollCount % 2 === 0) {
          fetchAppointments();
        }
      } catch (err) {
        console.warn("Queue polling check:", err);
      }

      if (isPolling) {
        setTimeout(pollQueue, 3000);
      }
    };

    pollQueue();
    return () => { isPolling = false; };
  }, [user, registerIncomingCall, dismissIncomingCall, fetchAppointments]);

  // Real-time Push WebSocket with Auto-Reconnect for instant incoming consultation alerts
  useEffect(() => {
    const expertUserId = user?.id || user?._id || user?.sub;
    if (!expertUserId) return;
    let ws = null;
    let pingInterval = null;
    let reconnectTimeout = null;
    let isMounted = true;
    let retries = 0;

    const connectExpertWs = () => {
      try {
        const wsUrl = resolveWsUrl(`/api/v1/consultations/ws/experts/${expertUserId}`);

        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!isMounted) return;
          const token = readAuthStorage('token');
          if (!token) { ws.close(); return; }
          ws.send(JSON.stringify({ type: 'authenticate', token }));
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          try {
            if (event.data === "pong") return;
            const data = JSON.parse(event.data);
            if (data.type === 'authenticated') {
              if (pingInterval) clearInterval(pingInterval);
              pingInterval = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping'); }, 15000);
            } else if (data.type === 'incoming_call' && !activeCallRef.current) {
              registerIncomingCall(data);
              toast.info(`Incoming consultation from ${data.farmer_name || 'Farmer'}!`, { autoClose: 6000 });
              fetchAppointments();
              fetchOverviewData();
            } else if (data.type === 'new_appointment') {
              toast.info(`New consultation request from ${data.farmer_name || 'Farmer'}!`, { autoClose: 6000 });
              fetchAppointments();
              fetchOverviewData();
            } else if (['call_cancelled','call_expired'].includes(data.type)) {
              dismissIncomingCall(data.id, 'The farmer cancelled the consultation request.');
              fetchAppointments();
              fetchOverviewData();
            }
          } catch {}
        };

        ws.onerror = () => {};
        ws.onclose = (event) => {
          if (pingInterval) clearInterval(pingInterval);
          if (isMounted && retries < 4 && ![4401,4403,4409].includes(event.code)) {
            reconnectTimeout = setTimeout(() => {
              if (isMounted) connectExpertWs();
            }, 1000 * 2 ** retries++);
          }
        };
      } catch (err) {
        console.warn("Could not connect expert WS:", err);
      }
    };

    connectExpertWs();

    return () => {
      isMounted = false;
      if (pingInterval) clearInterval(pingInterval);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (ws) {
        try { ws.close(); } catch {}
      }
    };
  }, [user?.id, user?._id, registerIncomingCall, dismissIncomingCall, fetchAppointments, fetchOverviewData]);

  // Wait time counter
  const [waitTimeStr, setWaitTimeStr] = useState('0:00');
  useEffect(() => {
    if (!waitingSince) return;
    const interval = setInterval(() => {
      const seconds = Math.floor((new Date() - waitingSince) / 1000);
      const m = Math.floor(seconds / 60);
      const s = seconds % 60;
      setWaitTimeStr(`${m}:${s.toString().padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(interval);
  }, [waitingSince]);

  // Accept Consultation
  const acceptCall = async (callIdToAccept = null) => {
    const targetId = callIdToAccept || incomingCall?.id;
    if (!targetId) return;

    try {
      const res = await api.post(`/consultations/call/${targetId}/accept`);
      if (!res.data?.room_name || !res.data?.farmer_id) throw new Error('Acceptance not confirmed');
      setRoomName(res.data.room_name);
      setActiveCallId(targetId);
      setActivePeerName(res.data.farmer_name || incomingCall?.farmerName || 'Farmer');
      setCallConnectedAt(res.data.connected_at || null);
      setActiveCall(res.data.call_type || 'video');
      dismissIncomingCall(targetId, null, true);
      setActiveTab('live');
      toast.info('Consultation accepted. Connecting to the participant.');
      loadCase(res.data.farmer_id, targetId);
      fetchAppointments(); fetchOverviewData();
    } catch (err) {
      toast.error(typeof err.response?.data?.detail === 'string' ? err.response.data.detail : 'Acceptance not confirmed. Refresh and retry.');
      fetchAppointments();
    }
  };

  // Decline Consultation
  const declineCall = async (callIdToDecline = null) => {
    const targetId = callIdToDecline || incomingCall?.id;
    if (!targetId) return;

    try {
      await api.post(`/consultations/call/${targetId}/decline`);
      dismissIncomingCall(targetId, "Consultation request declined.");
      fetchAppointments();
      fetchOverviewData();
    } catch {
      toast.error("Decline not confirmed. Please retry.");
      fetchAppointments();
    }
  };

  // Mark Consultation Complete
  const handleConsultationEnd = async (serverStatus) => {
    if (!activeCallId) return;
    try {
      const status = typeof serverStatus === 'string' ? serverStatus : (await api.post(`/consultations/call/${activeCallId}/complete`)).data?.status;
      if (!['completed','cancelled','missed','declined','expired'].includes(status)) throw new Error('End not confirmed');
      setActiveCall(false); setActiveCallId(null); setActivePeerName('Farmer'); setCallConnectedAt(null);
      caseGeneration.current++;
      setTriageData(null); setFarmerCrops([]); setSelectedCropImage(null);
      if (status !== 'completed') { setCaseId(null); setFarmerId(null); setPrescriptionForm({diagnosis:'',notes:'',precautions:'',follow_up_at:''}); }
      toast.info(status === 'completed' ? 'Consultation completed. You can save the case report.' : 'Consultation ended without a completed session.');
      fetchOverviewData(); fetchAppointments(); fetchHistory();
    } catch { toast.error('End not confirmed. Retry when connected.'); }
  };

  // Submit Treatment Record / Prescription
  const submitPrescription = async (e) => {
    e.preventDefault();
    const targetFarmerId = farmerId || triageData?.farmer_id;
    if (!targetFarmerId || !caseId) {
      toast.error("Please select an active farmer or appointment before submitting prescription.");
      return;
    }
    setSendingPrescription(true);
    try {
      await api.post('/consultations/prescriptions', {
        farmer_id: targetFarmerId,
        call_id: caseId,
        diagnosis: prescriptionForm.diagnosis,
        prescribed_products: selectedProducts,
        notes: prescriptionForm.notes,
        precautions: prescriptionForm.precautions,
        follow_up_at: prescriptionForm.follow_up_at ? new Date(prescriptionForm.follow_up_at).toISOString() : null
      });
      toast.success("Treatment Record Saved! Sent to Farmer.");
      setPrescriptionForm({ diagnosis: '', notes: '', precautions: '', follow_up_at: '' });
      setSelectedProducts([]);
      fetchOverviewData();
      fetchAppointments();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Failed to save treatment record.");
    } finally {
      setSendingPrescription(false);
    }
  };

  const toggleProduct = (productId) => {
    if (selectedProducts.includes(productId)) {
      setSelectedProducts(selectedProducts.filter(id => id !== productId));
    } else {
      setSelectedProducts([...selectedProducts, productId]);
    }
  };

  // Toggle Availability Switch
  const toggleAvailabilityQuick = async () => {
    const newStatus = !overview.is_available;
    try {
      await api.put('/consultations/expert/availability', {
        ...availabilityForm,
        is_available: newStatus
      });
      setOverview(prev => ({ ...prev, is_available: newStatus }));
      setAvailabilityForm(prev => ({ ...prev, is_available: newStatus }));
      toast.success(newStatus ? "You are now ONLINE and accepting farmer consultations!" : "You are now OFFLINE. New call requests paused.");
    } catch {
      toast.error("Failed to update availability status.");
    }
  };

  // Save Full Availability Schedule
  const saveSchedule = async (e) => {
    e.preventDefault();
    setSavingAvailability(true);
    try {
      await api.put('/consultations/expert/availability', {...availabilityForm, specializations: availabilityForm.specializations.map(x => x.trim()).filter(Boolean), crops: availabilityForm.crops.map(x => x.trim()).filter(Boolean)});
      setOverview(prev => ({
        ...prev,
        is_available: availabilityForm.is_available,
        working_hours: availabilityForm.working_hours,
        available_days: availabilityForm.available_days,
        fee_per_consultation: availabilityForm.fee_per_consultation,
        title: availabilityForm.title,
        specializations: availabilityForm.specializations,
        bio: availabilityForm.bio
      }));
      toast.success("Weekly availability schedule & working hours updated!");
    } catch {
      toast.error("Failed to update schedule.");
    } finally {
      setSavingAvailability(false);
    }
  };

  const daysOfWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const toggleDay = (day) => {
    setAvailabilityForm(prev => {
      const exists = prev.available_days.includes(day);
      return {
        ...prev,
        available_days: exists 
          ? prev.available_days.filter(d => d !== day)
          : [...prev.available_days, day]
      };
    });
  };

  return (
    <PageContainer maxWidth="max-w-[1600px]">
      {!activeCall && !incomingCall && activeTab === "live" && <CallCheck/>}
      <CallAlerts key={user?.id || user?._id} callId={!activeCall && incomingCall?.id} showCall={() => setActiveTab('live')} />
      {incomingCall && inbox.thread && activeTab === 'messages' && createPortal(
        <button className="fixed z-[100010] top-2 left-1/2 -translate-x-1/2 bg-emerald-700 text-white p-3 rounded-xl"
          onClick={() => setActiveTab('live')}>Incoming call · View</button>, document.body)}
      {/* ─── Compact Expert SaaS Header Bar ─── */}
      <div className="bg-white dark:bg-[#0F2920] rounded-2xl p-4 sm:p-5 border border-gray-200/90 dark:border-[#1E3B2F] shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 p-0.5 flex items-center justify-center shrink-0">
            <img
              src={user?.avatar_url || `https://ui-avatars.com/api/?name=${(user?.name || 'Expert').replace(' ', '+')}&background=065f46&color=fff&size=128`}
              alt={user?.name}
              className="w-full h-full rounded-xl object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
              <span className="bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] border border-emerald-200 dark:border-emerald-800 text-xs font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                <ShieldCheck size={12} />
                Verified Agronomist
              </span>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1.5 border ${
                activeCall ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800' :
                (overview?.is_available ?? false) ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800' : 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}>
                <span className={`w-2 h-2 rounded-full ${
                  activeCall ? 'bg-amber-500 animate-ping' :
                  (overview?.is_available ?? false) ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
                }`}></span>
                {activeCall ? 'In Live Call' : (overview?.is_available ?? false) ? 'Online • Accepting Calls' : 'Offline'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight leading-tight text-gray-900 dark:text-white truncate">
              Dr. {(user?.name || 'Agronomy Specialist').replace(/^Dr\.\s*/i, '')}
            </h1>
            <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-300 mt-0.5 truncate">
              {overview?.title || 'Senior Agricultural Consultant'} • {overview?.working_hours?.start || '09:00'} - {overview?.working_hours?.end || '18:00'} IST
            </p>
          </div>
        </div>

        {/* Quick Actions & Live Status Toggle */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={toggleAvailabilityQuick}
            className={`px-4 min-h-[44px] py-2 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-2 transition cursor-pointer ${
              (overview?.is_available ?? false)
                ? 'bg-[#047857] text-white hover:bg-[#065f46]'
                : 'bg-gray-100 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-200 dark:border-slate-700'
            }`}
          >
            <Clock size={16} />
            {(overview?.is_available ?? false) ? 'Switch to Offline' : 'Go Online Now'}
          </button>
          <div className="bg-[#F8FAFC] dark:bg-slate-800/70 border border-gray-200/80 dark:border-slate-700 rounded-xl px-3.5 py-2 flex items-center gap-2.5">
            <Users size={16} className={queueLength > 0 ? "text-[#047857] dark:text-[#D3F881] animate-pulse" : "text-gray-400"} />
            <div>
              <p className="text-[11px] text-gray-500 dark:text-slate-400 uppercase tracking-wider font-semibold leading-none">Queue</p>
              <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white mt-0.5">
                {queueLength === 0 ? "No farmers waiting" : queueLength === 1 ? "1 farmer waiting" : `${queueLength} farmers waiting`}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Offline Alert Banner */}
      {approvalRequired && <p className="p-4 mb-3 border border-amber-300 rounded-xl text-amber-800 bg-amber-50">Expert approval is required before you can receive consultations. Contact your administrator.</p>}
      {!(overview?.is_available ?? false) && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-4 text-amber-900 shadow-sm">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="text-sm font-bold">You are currently OFFLINE</p>
              <p className="text-xs text-amber-700 mt-0.5">Farmers see you as unavailable. Switch your status to Online to receive live calls.</p>
            </div>
          </div>
          <button
            onClick={toggleAvailabilityQuick}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shrink-0 transition shadow-sm"
          >
            Go Online Now
          </button>
        </div>
      )}

      {/* ─── High-Impact KPI Statistics Row ─── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-emerald-100 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between mb-3">
            <span className="agri-kpi-label text-gray-500">Completed Sessions</span>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
              <CheckCircle size={20} />
            </div>
          </div>
          <div className="agri-kpi-value text-gray-900">{overview?.total_consultations ?? 0}</div>
          <p className="text-xs text-emerald-600 font-semibold mt-1 flex items-center gap-1">
            <Sparkles size={12} /> Real verified consultations
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-emerald-100 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between mb-3">
            <span className="agri-kpi-label text-gray-500">Today's Appointments</span>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <Calendar size={20} />
            </div>
          </div>
          <div className="agri-kpi-value text-gray-900">{overview?.today_appointments_count ?? 0}</div>
          <p className="text-xs text-blue-600 font-semibold mt-1">
            {queueLength} in waiting queue
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-emerald-100 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between mb-3">
            <span className="agri-kpi-label text-gray-500">Farmer Rating</span>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-500 flex items-center justify-center font-bold">
              <Star size={20} className="fill-amber-400 text-amber-400" />
            </div>
          </div>
          <div className="agri-kpi-value text-gray-900 flex items-baseline gap-1">
            {(overview?.average_rating ?? 0).toFixed(1)} <span className="text-sm text-gray-400 font-medium">/ 5.0</span>
          </div>
          <p className="text-xs text-amber-600 font-semibold mt-1">
            Based on {overview?.total_reviews ?? 0} farmer reviews
          </p>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-emerald-100 shadow-sm hover:shadow-md transition">
          <div className="flex items-center justify-between mb-3">
            <span className="agri-kpi-label text-gray-500">Estimated Revenue</span>
            <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold">
              <DollarSign size={20} />
            </div>
          </div>
          <div className="agri-kpi-value text-gray-900">
            {overview.total_earnings == null ? "Not tracked" : `₹${overview.total_earnings.toLocaleString()}`}
          </div>
          <p className="text-xs text-teal-600 font-semibold mt-1">
            ₹{overview?.fee_per_consultation ?? 0} per session rate
          </p>
        </div>
      </div>

      {/* ─── Clean Agricultural Tab Navigation ─── */}
      <div className="flex items-center gap-2 border-b border-gray-200 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'messages', label: 'Messages', icon: <MessageCircle size={16} />, badge: inbox.count || null },
          { id: 'live', label: 'Live Consultation & Queue', icon: <Video size={16} />, badge: queueLength > 0 ? queueLength : null },
          { id: 'appointments', label: 'Appointments & Requests', icon: <Calendar size={16} />, badge: appointments.length > 0 ? appointments.length : null },
          { id: 'availability', label: 'Availability & Working Hours', icon: <Clock size={16} /> },
          { id: 'history', label: 'Consultation History', icon: <FileText size={16} /> },
          { id: 'reviews', label: 'Farmer Feedback', icon: <Star size={16} /> },
          { id: 'earnings', label: 'Earnings & Analytics', icon: <DollarSign size={16} /> },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-3 font-bold text-xs sm:text-sm rounded-t-xl flex items-center gap-2 whitespace-nowrap transition border-b-2 -mb-[2px] ${
              activeTab === tab.id
                ? 'border-emerald-600 text-emerald-800 bg-emerald-50/60'
                : 'border-transparent text-gray-500 hover:text-emerald-700 hover:bg-gray-50'
            }`}
          >
            {tab.icon}
            {tab.label}
            {tab.badge && (
              <span className="bg-emerald-600 text-white text-xs font-bold px-2 py-0.5 rounded-full ml-1">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ─── Global Call Alert Banner (Visible on ALL tabs when incoming call is ringing) ─── */}
      <AnimatePresence>
        {incomingCall && !activeCall && activeTab !== 'live' && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.99 }}
            className="bg-gradient-to-r from-emerald-900 via-teal-900 to-emerald-950 border-2 border-emerald-400 rounded-3xl p-4 sm:p-5 text-white shadow-2xl relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-red-500 via-emerald-400 to-teal-300 animate-pulse" />
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 w-full sm:w-auto">
                <div className={`w-12 h-12 ${incomingCall.callType === 'audio' ? 'bg-blue-600' : 'bg-emerald-500'} rounded-2xl flex items-center justify-center shadow-lg shrink-0 relative`}>
                  {incomingCall.callType === 'audio' ? <PhoneCall className="w-6 h-6 text-white" /> : <Video className="w-6 h-6 text-white" />}
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 rounded-full animate-ping" />
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 rounded-full border-2 border-emerald-950" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="bg-red-500 text-white text-xs font-bold uppercase px-2 py-0.5 rounded-full animate-pulse tracking-wide">
                      Incoming Call
                    </span>
                    <span className="text-xs text-emerald-300 font-semibold">
                      Wait: {waitTimeStr}
                    </span>
                    {incomingCallsQueue.length > 1 && (
                      <span className="bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 text-xs font-semibold px-2 py-0.5 rounded-full">
                        +{incomingCallsQueue.length - 1} in queue
                      </span>
                    )}
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white mt-0.5">
                    {incomingCall.farmerName || 'Farmer'} is calling ({incomingCall.callType === 'audio' ? 'Voice' : incomingCall.callType === 'text' ? 'Text' : 'Video'})
                  </h3>
                  <p className="text-xs text-emerald-200/90 font-medium">
                    Issue: <span className="text-white font-semibold">{incomingCall.crop_issue || 'Crop Health Consultation'}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                <button
                  onClick={() => declineCall(incomingCall.id)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-gray-200 hover:text-white transition flex items-center gap-1.5"
                >
                  <PhoneOff size={14} /> Decline
                </button>
                <button
                  onClick={() => acceptCall(incomingCall.id)}
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-gray-950 transition shadow-xl flex items-center justify-center gap-2 tracking-wide font-sans cursor-pointer"
                >
                  <Video size={15} /> Accept & Start Call
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── TAB 1: LIVE CONSULTATION & QUEUE ─── */}
      {activeTab === 'messages' && <ExpertMessages inbox={inbox} role="expert" />}
      {activeTab === 'live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[550px]">
          
          {/* Main Left: Video Room / Interactive Waiting Screen */}
          <div className="lg:col-span-8 bg-gray-900 rounded-3xl overflow-hidden shadow-2xl relative flex flex-col min-h-[420px] sm:min-h-[520px]">
            {activeCall ? (
              <div className="flex-1 flex flex-col h-full w-full">
                <WebRTCVideoCall
                  roomName={roomName}
                  callId={activeCallId}
                  callType={activeCall}
                  currentUser={{
                    id: user?.id,
                    displayName: `Dr. ${user?.name || 'Expert'}`,
                    name: user?.name || 'Expert',
                    role: 'expert'
                  }}
                  peerName={triageData?.farmer_name || activePeerName || 'Farmer'}
                  onEndCall={handleConsultationEnd}
                  isExpert={true}
                  initialConnectedAt={callConnectedAt}
                />
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-[url('https://images.unsplash.com/photo-1625246333195-78d9c38ad449?ixlib=rb-4.0.3&auto=format&fit=crop&w=1740&q=80')] bg-cover bg-center">
                <div className="absolute inset-0 bg-gray-950/85 backdrop-blur-md"></div>

                <AnimatePresence>
                  {incomingCall ? (
                    <motion.div 
                      initial={{ scale: 0.9, opacity: 0, y: 20 }}
                      animate={{ scale: 1, opacity: 1, y: 0 }}
                      exit={{ scale: 0.9, opacity: 0, y: -20 }}
                      className="bg-white/10 backdrop-blur-xl border border-white/20 p-6 sm:p-8 rounded-3xl shadow-2xl z-20 w-full max-w-lg flex flex-col relative overflow-hidden mx-4 text-white"
                    >
                      <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-500 animate-pulse"></div>

                      <div className="flex items-start justify-between mb-6">
                        <div className="flex items-center gap-3.5">
                          <div className={`w-12 h-12 ${incomingCall.callType === 'audio' ? 'bg-blue-500' : 'bg-emerald-500'} rounded-2xl flex items-center justify-center shadow-lg shrink-0`}>
                            {incomingCall.callType === 'audio' ? <PhoneCall className="w-6 h-6 text-white" /> : <Video className="w-6 h-6 text-white" />}
                          </div>
                          <div>
                            <h3 className="text-lg sm:text-xl font-bold text-white tracking-tight">{t("farmer_consultation_")}</h3>
                            <p className="text-sm text-emerald-300 font-medium">
                              {incomingCall.callType === 'audio' ? 'Voice Request' : 'Video Request'} • Wait: {waitTimeStr}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {incomingCallsQueue.length > 1 && (
                            <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-semibold px-2 py-0.5 rounded-full">
                              +{incomingCallsQueue.length - 1} in queue
                            </span>
                          )}
                          <span className="bg-red-500/20 text-red-300 border border-red-500/30 text-xs font-semibold px-2 py-0.5 rounded-full animate-pulse">
                            Ringing
                          </span>
                        </div>
                      </div>

                      <div className="bg-black/40 rounded-2xl p-4 mb-4 border border-white/5 space-y-3">
                        <div className="flex justify-between items-center">
                          <span className="text-xs text-gray-400 font-bold uppercase tracking-wider">{t("farmer")}</span>
                          <span className="text-sm text-white font-bold">{incomingCall.farmerName || 'Farmer'}</span>
                        </div>
                        <div className="flex justify-between items-center border-t border-white/5 pt-2.5">
                          <span className="text-xs text-gray-400 font-bold uppercase tracking-wider">{t("detected_issue")}</span>
                          <span className="text-sm text-amber-400 font-bold">
                            {triageData?.most_common_disease ? triageData.most_common_disease.replace(/___/g, ' ') : (loadingTriage ? 'Loading AI triage analysis...' : 'General Agronomy Consultation')}
                          </span>
                        </div>
                        <div className="flex justify-between items-center border-t border-white/5 pt-2.5">
                          <span className="text-xs text-gray-400 font-bold uppercase tracking-wider">{t("ai_confidence")}</span>
                          <span className="text-sm text-emerald-400 font-bold">
                            {triageData?.average_confidence ? `${(triageData.average_confidence * 100).toFixed(0)}% Match` : (loadingTriage ? 'Analyzing...' : 'Not assessed')}
                          </span>
                        </div>
                      </div>

                      {incomingCallsQueue.length > 1 && (
                        <div className="mb-4">
                          <p className="text-xs text-gray-300 font-semibold mb-2">Other queued requests:</p>
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {incomingCallsQueue.map(c => (
                              <button
                                key={c.id}
                                onClick={() => {
                                  setIncomingCall(c);

                                  setWaitingSince(new Date(c.createdAt));
                                }}
                                className={`text-xs px-2.5 py-1 rounded-xl border transition shrink-0 ${
                                  incomingCall.id === c.id 
                                    ? 'bg-emerald-500/30 border-emerald-400 text-white font-bold' 
                                    : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                                }`}
                              >
                                {c.farmerName} • {c.callType === 'audio' ? 'Voice' : 'Video'}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <button
                          onClick={() => declineCall()}
                          className="py-3 bg-red-600/30 hover:bg-red-600/50 text-red-200 border border-red-500/30 font-bold rounded-xl text-sm transition"
                        >
                          Decline
                        </button>
                        <button
                          onClick={() => acceptCall()}
                          className="py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm transition shadow-lg shadow-emerald-900/50 flex items-center justify-center gap-2"
                        >
                          <Video size={16} />
                          {t("accept_consultation")}
                        </button>
                      </div>
                    </motion.div>
                  ) : (
                    <div className="text-center p-8 max-w-md z-10 text-white">
                      <div className="w-20 h-20 bg-white/10 rounded-3xl flex items-center justify-center mx-auto mb-4 border border-white/15 backdrop-blur-md">
                        <Clock className="w-10 h-10 text-emerald-400 animate-pulse" />
                      </div>
                      <h3 className="text-2xl font-bold tracking-tight mb-2">Standing By For Farmers</h3>
                      <p className="text-sm text-gray-300 leading-relaxed mb-6">
                        Your consultation channel is active and synced with Dr Agri AI triage. Incoming farmer requests will trigger real-time notifications here.
                      </p>
                      <div className="inline-flex items-center gap-2 bg-emerald-500/20 border border-emerald-500/30 text-emerald-200 px-4 py-2 rounded-full text-xs font-semibold">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                        Auto-refresh active every 3s
                      </div>
                    </div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>

          {/* Right Side: AI Crop Triage & e-Prescription Action Panel */}
          <div className="lg:col-span-4 bg-white rounded-3xl shadow-sm border border-emerald-100 p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-gray-100 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                    <Activity size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900 leading-none">{t("ai_crop_assessment")}</h2>
                    <p className="text-xs text-gray-500 mt-1">{t("review_diagnostic_da")}</p>
                  </div>
                </div>
                {farmerCrops.length > 0 && (
                  <button
                    onClick={() => setSelectedCropImage(farmerCrops[0])}
                    className="text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1 transition"
                  >
                    <ImageIcon size={13} /> View Scans ({farmerCrops.length})
                  </button>
                )}
              </div>

              {loadingTriage ? (
                <div className="py-12 flex flex-col items-center justify-center text-gray-400">
                  <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mb-3"></div>
                  <p className="text-xs font-medium">{t("analyzing_farm_histo")}</p>
                </div>
              ) : triageData ? (
                <div className="space-y-4">
                  {/* Farmer Summary Pill */}
                  <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs">
                          <User size={16} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-gray-900">{triageData.farmer_name}</h4>
                          <p className="text-xs text-gray-500">{triageData.total_scans} Total Crop Scans</p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                        {triageData.risk_level || 'Not assessed'}
                      </span>
                    </div>

                    <div className="text-xs text-gray-700 mt-3 pt-2.5 border-t border-gray-200/60 flex items-center justify-between">
                      <span className="font-semibold text-gray-500">Suspected Disease:</span>
                      <span className="font-bold text-emerald-800">{triageData.most_common_disease}</span>
                    </div>
                  </div>

                  {/* High-Resolution Scans Thumbnail Strip */}
                  {farmerCrops.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <ImageIcon size={13} className="text-emerald-600" /> Authorized Crop Photos
                      </p>
                      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                        {farmerCrops.slice(0, 4).map((crop) => (
                          <div
                            key={crop.id}
                            onClick={() => setSelectedCropImage(crop)}
                            className="w-16 h-16 rounded-xl border border-gray-200 overflow-hidden relative cursor-pointer hover:ring-2 hover:ring-emerald-500 shrink-0 transition"
                          >
                            <img src={crop.image_url} alt={crop.crop_name} className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/20 hover:bg-transparent transition"></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}


                </div>
              ) : (
                <div className="py-16 flex flex-col items-center justify-center text-gray-400 text-center px-4">
                  <AlertCircle size={40} className="mb-3 text-emerald-200" />
                  <p className="font-bold text-sm text-gray-600">Awaiting Consultation</p>
                  <p className="text-xs text-gray-400 mt-1">Crop reports are available only after the farmer consents and you accept the consultation.</p>
                </div>
              )}
              {caseId && (
                <div className="space-y-2">
                  {/* Prescription & Treatment Plan Form */}
                  <div className="bg-emerald-50/50 rounded-2xl p-4 border border-emerald-100 mt-2">
                    <h3 className="text-xs font-bold text-emerald-900 uppercase tracking-wide mb-3 flex items-center gap-2">
                      <ShoppingCart size={14} className="text-emerald-700" />
                      {t("treatment_recommenda")}
                    </h3>

                    {caseAccessError && <p className="text-xs text-gray-700 mb-2">{caseAccessError}</p>}
                    <form onSubmit={submitPrescription} className="space-y-3">
                      <label className="block text-xs">Precautions<textarea maxLength={2000} value={prescriptionForm.precautions} onChange={e => setPrescriptionForm(p => ({...p, precautions:e.target.value}))} className="w-full border rounded-lg p-2" /></label>
                      <label className="block text-xs">Follow-up (optional)<input type="datetime-local" value={prescriptionForm.follow_up_at} onChange={e => setPrescriptionForm(p => ({...p, follow_up_at:e.target.value}))} className="w-full border rounded-lg p-2" /></label>
                      <div>
                        <label className="text-xs font-semibold text-gray-700 block mb-1">
                          {t("confirmed_diagnosis")}
                        </label>
                        <input
                          required
                          type="text"
                          value={prescriptionForm.diagnosis}
                          onChange={(e) => setPrescriptionForm({ ...prescriptionForm, diagnosis: e.target.value })}
                          className="w-full bg-white text-gray-900 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                          placeholder="e.g. Tomato Early Blight"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-gray-700 block mb-1">
                          {t("recommended_products")}
                        </label>
                        <div className="bg-white border border-gray-200 rounded-xl p-2 max-h-28 overflow-y-auto custom-scrollbar space-y-1">
                          {supplies.map((prod) => (
                            <div
                              key={prod.id}
                              onClick={() => toggleProduct(prod.id)}
                              className={`flex items-center gap-2 p-1.5 rounded-lg cursor-pointer transition text-sm border ${
                                selectedProducts.includes(prod.id)
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                                  : 'hover:bg-gray-50 border-transparent text-gray-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={selectedProducts.includes(prod.id)}
                                readOnly
                                className="w-3.5 h-3.5 text-emerald-600 rounded"
                              />
                              <span className="font-semibold truncate flex-1">{prod.name}</span>
                              <span className="text-xs text-gray-500 font-semibold">₹{prod.price}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-gray-700 block mb-1">
                          {t("treatment_notes")}
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={prescriptionForm.notes}
                          onChange={(e) => setPrescriptionForm({ ...prescriptionForm, notes: e.target.value })}
                          placeholder="Enter the verified treatment instructions and precautions..."
                          className="w-full bg-white text-gray-900 placeholder-gray-400 border border-gray-200 rounded-xl p-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={sendingPrescription || !caseId}
                        className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2.5 rounded-xl text-xs transition shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {sendingPrescription ? (
                          <span className="animate-pulse">{t("saving_record___")}</span>
                        ) : (
                          <>
                            <CheckCircle size={15} />
                            Save and send to farmer
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── TAB 2: APPOINTMENTS & REQUESTS ─── */}
      {activeTab === 'appointments' && (
        <div className="bg-white rounded-3xl p-6 border border-emerald-100 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900">Upcoming Consultations & Active Queue</h2>
              <p className="text-sm text-gray-500 mt-0.5">Real-time consultation requests and appointments from farmers across India</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  fetchAppointments();
                  fetchOverviewData();
                }}
                className="self-start sm:self-auto px-3.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw size={13} className={loadingAppointments ? "animate-spin text-emerald-600" : ""} /> Refresh List
              </button>
            </div>
          </div>

          {/* Active Ringing Alert in Appointments tab */}
          {incomingCall && !activeCall && (
            <div className="bg-gradient-to-r from-emerald-950 via-teal-900 to-emerald-900 border-2 border-emerald-400/80 rounded-2xl p-4 sm:p-5 text-white shadow-xl flex flex-col md:flex-row items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-300">
              <div className="flex items-center gap-3.5">
                <div className={`w-12 h-12 ${incomingCall.callType === 'audio' ? 'bg-blue-600' : 'bg-emerald-500'} rounded-2xl flex items-center justify-center shadow-lg shrink-0 relative`}>
                  {incomingCall.callType === 'audio' ? <PhoneCall className="w-6 h-6 text-white" /> : <Video className="w-6 h-6 text-white" />}
                  <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full animate-ping" />
                  <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="bg-red-500 text-white text-xs font-bold uppercase px-2 py-0.5 rounded-full animate-pulse">
                      Live Ringing Call
                    </span>
                    <span className="text-xs text-emerald-300 font-semibold">
                      Wait: {waitTimeStr}
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-white mt-0.5">
                    {incomingCall.farmerName || 'Farmer'} is waiting on the line ({incomingCall.callType === 'audio' ? 'Voice' : incomingCall.callType === 'text' ? 'Text' : 'Video'})
                  </h4>
                  <p className="text-xs text-emerald-200/90 font-medium">
                    Issue: {incomingCall.crop_issue || 'Crop Inspection & Advisory'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
                <button
                  onClick={() => declineCall(incomingCall.id)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-gray-200 hover:text-white transition"
                >
                  Decline
                </button>
                <button
                  onClick={() => acceptCall(incomingCall.id)}
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-gray-950 transition shadow-lg flex items-center gap-2"
                >
                  <Video size={14} /> Accept Consultation Now
                </button>
              </div>
            </div>
          )}

          {/* Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'all', label: 'All Requests', count: appointments.length },
              { id: 'calling', label: 'Live Ringing', count: appointments.filter(a => a.status === 'calling').length },
              { id: 'scheduled', label: 'Scheduled & Upcoming', count: appointments.filter(a => ['scheduled', 'requested', 'pending'].includes(a.status)).length },
              { id: 'accepted', label: 'In Progress / Accepted', count: appointments.filter(a => a.status === 'accepted').length },
              { id: 'missed', label: 'Missed Calls', count: appointments.filter(a => a.status === 'missed').length },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setAppointmentFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  appointmentFilter === tab.id
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-600'
                }`}
              >
                {tab.label}
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                  appointmentFilter === tab.id ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'
                }`}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {loadingAppointments ? (
            <div className="py-16 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mx-auto mb-3"></div>
              <p className="text-xs text-gray-500 font-semibold">Loading appointments from database...</p>
            </div>
          ) : appointments.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <Calendar size={48} className="mx-auto mb-3 text-gray-300" />
              <h4 className="text-base font-bold text-gray-700">No Pending Consultation Requests</h4>
              <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                All requests have been answered. Keep your status Online to receive incoming direct video and voice consultations.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {appointments
                .filter(apt => {
                  if (appointmentFilter === 'all') return true;
                  if (appointmentFilter === 'calling') return apt.status === 'calling';
                  if (appointmentFilter === 'scheduled') return ['scheduled', 'requested', 'pending'].includes(apt.status);
                  if (appointmentFilter === 'accepted') return apt.status === 'accepted';
                  if (appointmentFilter === 'missed') return apt.status === 'missed';
                  return true;
                })
                .map((apt) => {
                  const formatTime = (timeStr) => {
                    if (!timeStr) return 'Recently';
                    try {
                      const d = new Date(timeStr);
                      return isNaN(d.getTime()) ? String(timeStr) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                    } catch {
                      return String(timeStr);
                    }
                  };

                  return (
                    <div key={apt.id} className="bg-emerald-50/30 rounded-2xl p-5 border border-emerald-100 hover:shadow-md transition flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-3">
                            <img src={apt.farmer_avatar} alt={apt.farmer_name} className="w-12 h-12 rounded-xl object-cover border border-emerald-200" />
                            <div>
                              <h4 className="font-bold text-sm text-gray-900">{apt.farmer_name}</h4>
                              <p className="text-xs text-gray-500">{apt.farmer_location}</p>
                              {apt.farmer_phone && (
                                <p className="text-xs text-gray-400">{apt.farmer_phone}</p>
                              )}
                            </div>
                          </div>
                          <span className={`text-xs font-semibold uppercase px-2 py-0.5 rounded-full ${
                            apt.status === 'calling' ? 'bg-red-500 text-white animate-pulse' :
                            apt.status === 'accepted' ? 'bg-emerald-100 text-emerald-800' :
                            ['scheduled', 'requested', 'pending'].includes(apt.status) ? 'bg-blue-100 text-blue-800' :
                            'bg-amber-100 text-amber-800'
                          }`}>
                            {apt.status === 'calling' ? 'Ringing Now' :
                             apt.status === 'accepted' ? 'In Progress' :
                             apt.status === 'scheduled' ? 'Scheduled' :
                             apt.status === 'missed' ? 'Missed Call' : apt.status}
                          </span>
                        </div>

                        <div className="bg-white rounded-xl p-3 border border-emerald-100/60 mb-4 space-y-1.5 text-xs">
                          <div className="flex justify-between">
                            <span className="text-gray-500 font-medium">Reported Issue:</span>
                            <span className="font-bold text-gray-900 text-right truncate max-w-[150px]">{apt.crop_issue}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500 font-medium">Call Mode:</span>
                            <span className="font-bold text-emerald-800 capitalize">{apt.call_type || 'video'}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-500 font-medium">Requested Time:</span>
                            <span className="text-gray-600 font-medium">{formatTime(apt.scheduled_time || apt.created_at)}</span>
                          </div>
                          {apt.notes && (
                            <div className="pt-1 border-t border-gray-100">
                              <span className="text-gray-500 text-xs block">Notes: {apt.notes}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-2">
                        {apt.status === 'calling' ? (
                          <>
                            <button
                              onClick={() => declineCall(apt.id)}
                              className="flex-1 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition"
                            >
                              Decline
                            </button>
                            <button
                              onClick={() => acceptCall(apt.id)}
                              className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow flex items-center justify-center gap-1.5"
                            >
                              <Video size={14} /> Accept Call
                            </button>
                          </>
                        ) : ['accepted','in_progress'].includes(apt.status) ? (
                          <button
                            onClick={() => acceptCall(apt.id)}
                            className="w-full py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition shadow flex items-center justify-center gap-1.5"
                          >
                            <Video size={14} /> Reconnect Call Room
                          </button>
                        ) : ['scheduled', 'requested', 'pending'].includes(apt.status) ? (
                          <button
                            disabled={!apt.joinable}
                            onClick={() => acceptCall(apt.id)}
                            className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition shadow flex items-center justify-center gap-1.5"
                          >
                            <Video size={14} /> Start Consultation
                          </button>
                        ) : (
                          <button
                            disabled
                            onClick={() => {}}
                            className="w-full py-2 bg-gray-800 hover:bg-gray-900 text-white text-xs font-bold rounded-xl transition shadow flex items-center justify-center gap-1.5"
                          >
                            Consultation unavailable
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB 3: AVAILABILITY & WORKING HOURS ─── */}
      {activeTab === 'availability' && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-emerald-100 shadow-sm max-w-4xl space-y-6">
          <div className="pb-4 border-b border-gray-100">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900">Working Hours & Availability Management</h2>
            <p className="text-sm text-gray-500 mt-1">Configure your online presence, working shift hours, active days, and consultation fee.</p>
          </div>

          <form onSubmit={saveSchedule} className="space-y-6">
            {/* Live Toggle */}
            <div className="flex items-center justify-between p-4 bg-emerald-50/50 rounded-2xl border border-emerald-100">
              <div>
                <h4 className="text-sm font-bold text-gray-900">Online Availability Status</h4>
                <p className="text-xs text-gray-500 mt-0.5">When online, your profile is listed as Available 24/7 on the farmer consultation page.</p>
              </div>
              <button
                type="button"
                onClick={() => setAvailabilityForm(prev => ({ ...prev, is_available: !prev.is_available }))}
                className={`w-14 h-8 rounded-full transition-colors p-1 flex items-center ${
                  availabilityForm.is_available ? 'bg-emerald-600 justify-end' : 'bg-gray-300 justify-start'
                }`}
              >
                <div className="w-6 h-6 rounded-full bg-white shadow-md"></div>
              </button>
            </div>

            {/* Daily Working Shift */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1.5">Shift Start Time</label>
                <input
                  type="time"
                  value={availabilityForm.working_hours?.start || '09:00'}
                  onChange={(e) => setAvailabilityForm({
                    ...availabilityForm,
                    working_hours: { ...availabilityForm.working_hours, start: e.target.value }
                  })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1.5">Shift End Time</label>
                <input
                  type="time"
                  value={availabilityForm.working_hours?.end || '18:00'}
                  onChange={(e) => setAvailabilityForm({
                    ...availabilityForm,
                    working_hours: { ...availabilityForm.working_hours, end: e.target.value }
                  })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Days Available */}
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-2">Available Consultation Days</label>
              <div className="flex flex-wrap gap-2">
                {daysOfWeek.map((day) => {
                  const isChecked = availabilityForm.available_days?.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition border ${
                        isChecked
                          ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fee Per Consultation */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1.5">Consultation Fee (₹ INR / session)</label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={availabilityForm.fee_per_consultation}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, fee_per_consultation: parseFloat(e.target.value) || 0 })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <span className="text-xs text-gray-500 font-medium">Set 0 for free community agronomist sessions</span>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1.5">Professional Title</label>
                <input
                  type="text"
                  value={availabilityForm.title}
                  onChange={(e) => setAvailabilityForm({ ...availabilityForm, title: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="e.g. Senior Plant Pathologist"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-sm font-semibold">Specializations (comma-separated)
                <input value={availabilityForm.specializations.join(',')} onChange={e => setAvailabilityForm(p => ({...p,specializations:e.target.value.split(',')}))} className="w-full border rounded-xl p-2 mt-1" />
              </label>
              <label className="block text-sm font-semibold">Crops (comma-separated)
                <input value={availabilityForm.crops.join(',')} onChange={e => setAvailabilityForm(p => ({...p,crops:e.target.value.split(',')}))} className="w-full border rounded-xl p-2 mt-1" />
              </label>
              <label className="block text-sm font-semibold">Years of experience
                <input type="number" min="0" max="80" value={availabilityForm.experience_years ?? ''} onChange={e => setAvailabilityForm(p => ({...p,experience_years:e.target.value === '' ? null : Number(e.target.value)}))} className="w-full border rounded-xl p-2 mt-1" />
              </label>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1.5">Expert Bio & Advisory Philosophy</label>
              <textarea
                rows={3}
                value={availabilityForm.bio}
                onChange={(e) => setAvailabilityForm({ ...availabilityForm, bio: e.target.value })}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                placeholder="Describe your background, crops of expertise, and how you assist farmers..."
              />
            </div>

            <button
              type="submit"
              disabled={savingAvailability}
              className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-sm transition shadow-lg flex items-center gap-2 disabled:opacity-50"
            >
              <Check size={18} />
              {savingAvailability ? 'Saving Settings...' : 'Save Availability Schedule'}
            </button>
          </form>
        </div>
      )}

      {/* ─── TAB 4: CONSULTATION HISTORY & PRESCRIPTIONS ─── */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-3xl p-6 border border-emerald-100 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900">Historical Consultations & Treatments</h2>
              <p className="text-sm text-gray-500 mt-0.5">Log of completed video sessions, issued prescriptions, and farmer outcomes</p>
            </div>
            <button
              onClick={fetchHistory}
              className="self-start sm:self-auto px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition"
            >
              <RefreshCw size={13} className={loadingHistory ? "animate-spin" : ""} /> Refresh
            </button>
          </div>

          {loadingHistory ? (
            <div className="py-16 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mx-auto mb-3"></div>
              <p className="text-xs text-gray-500 font-semibold">Loading history...</p>
            </div>
          ) : history.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <FileText size={48} className="mx-auto mb-3 text-gray-300" />
              <h4 className="text-base font-bold text-gray-700">No Past Consultations Yet</h4>
              <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                Completed consultations and digital prescription records will automatically appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-emerald-50/50 text-emerald-900 font-bold uppercase tracking-wider border-b border-emerald-100">
                    <th className="p-3.5 rounded-l-xl">Farmer</th>
                    <th className="p-3.5">Diagnosis / Treatment</th>
                    <th className="p-3.5">Mode</th>
                    <th className="p-3.5">Date & Time</th>
                    <th className="p-3.5">Rating</th>
                    <th className="p-3.5 rounded-r-xl">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {history.map((item) => (
                    <tr key={item.id} className="hover:bg-gray-50/80 transition">
                      <td className="p-3.5 font-bold text-gray-900 flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs">
                          {item.farmer_name?.[0] || 'F'}
                        </div>
                        {item.farmer_name}
                      </td>
                      <td className="p-3.5 font-medium text-gray-700">{item.diagnosis}</td>
                      <td className="p-3.5 text-gray-600 capitalize font-medium">{item.call_type}</td>
                      <td className="p-3.5 text-gray-500">{new Date(item.created_at).toLocaleDateString()}</td>
                      <td className="p-3.5">
                        {item.rating ? (
                          <span className="flex items-center gap-1 text-amber-500 font-bold">
                            <Star size={13} className="fill-current" /> {item.rating}
                          </span>
                        ) : (
                          <span className="text-gray-400 italic">Unrated</span>
                        )}
                      </td>
                      <td className="p-3.5">
                        <span className={`text-xs font-semibold uppercase px-2 py-0.5 rounded-full ${
                          item.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'
                        }`}>
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ─── TAB 5: FARMER FEEDBACK & REVIEWS ─── */}
      {activeTab === 'reviews' && (
        <div className="bg-white rounded-3xl p-6 border border-emerald-100 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900">Farmer Reviews & Ratings</h2>
              <p className="text-sm text-gray-500 mt-0.5">Authentic feedback submitted after completed video & voice consultations</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center text-amber-500">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star key={s} size={16} className={s <= Math.round(overview?.average_rating ?? 0) ? "fill-current" : "text-gray-300"} />
                ))}
              </div>
              <span className="font-bold text-sm text-gray-900">{(overview?.average_rating ?? 0).toFixed(1)}</span>
            </div>
          </div>

          {loadingReviews ? (
            <div className="py-16 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mx-auto mb-3"></div>
              <p className="text-xs text-gray-500 font-semibold">Loading reviews...</p>
            </div>
          ) : reviews.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <Star size={48} className="mx-auto mb-3 text-gray-300" />
              <h4 className="text-base font-bold text-gray-700">No Reviews Submitted Yet</h4>
              <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                After each consultation concludes, farmers are invited to submit genuine star ratings and feedback here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {reviews.map((rev) => (
                <div key={rev.id} className="bg-emerald-50/20 rounded-2xl p-5 border border-emerald-100 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center text-yellow-400 gap-0.5">
                        {[1, 2, 3, 4, 5].map((st) => (
                          <Star key={st} size={14} className={st <= rev.rating ? "fill-current" : "text-gray-300"} />
                        ))}
                      </div>
                      <span className="text-xs text-gray-400 font-medium">{new Date(rev.created_at).toLocaleDateString()}</span>
                    </div>
                    <p className="text-sm text-gray-700 italic leading-relaxed mb-4">"{rev.comment}"</p>
                  </div>
                  <div className="pt-3 border-t border-emerald-100/60 flex items-center justify-between text-xs">
                    <span className="font-bold text-gray-900">{rev.farmer_name}</span>
                    <span className="text-xs text-gray-500">{rev.farmer_location}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB 6: EARNINGS & REVENUE ANALYTICS ─── */}
      {activeTab === 'earnings' && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-emerald-100 shadow-sm space-y-6">
          <div className="pb-4 border-b border-gray-100">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900">Earnings & Financial Analytics</h2>
            <p className="text-sm text-gray-500 mt-1">Real-time revenue metrics calculated directly from your completed consultations</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-gradient-to-br from-emerald-800 to-teal-900 text-white rounded-2xl p-6 shadow-md">
              <span className="text-xs font-bold text-emerald-200 uppercase tracking-wider block mb-1">Total Payout Accumulated</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-tight">{overview.total_earnings == null ? "Not tracked" : `₹${overview.total_earnings.toLocaleString()}`}</div>
              <p className="text-sm text-emerald-100 mt-2">Calculated from {overview?.total_consultations ?? 0} completed farmer sessions</p>
            </div>

            <div className="bg-emerald-50 rounded-2xl p-6 border border-emerald-100">
              <span className="text-xs font-bold text-emerald-900 uppercase tracking-wider block mb-1">Standard Session Rate</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">₹{overview?.fee_per_consultation ?? 0}</div>
              <p className="text-sm text-gray-600 mt-2">Adjustable anytime under Availability & Schedule</p>
            </div>

            <div className="bg-emerald-50 rounded-2xl p-6 border border-emerald-100">
              <span className="text-xs font-bold text-emerald-900 uppercase tracking-wider block mb-1">Prescriptions Authored</span>
              <div className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">{overview?.total_prescriptions ?? 0}</div>
              <p className="text-sm text-gray-600 mt-2">Treatment records linked to Dr Agri AI marketplace</p>
            </div>
          </div>
        </div>
      )}

      {/* ─── Crop Diagnostic Image Viewer Modal ─── */}
      {selectedCropImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl overflow-hidden relative animate-in fade-in zoom-in duration-200">
            <button
              onClick={() => setSelectedCropImage(null)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 flex items-center justify-center transition"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-2 mb-4">
              <span className="bg-emerald-100 text-emerald-800 text-xs font-bold px-3 py-1 rounded-full uppercase">
                {selectedCropImage.crop_name} Diagnostic Scan
              </span>
              <span className="text-xs font-semibold text-gray-500">
                {new Date(selectedCropImage.created_at).toLocaleDateString()}
              </span>
            </div>

            <div className="h-72 w-full rounded-2xl overflow-hidden bg-gray-900 mb-4 border border-gray-100 shadow-inner">
              <img
                src={selectedCropImage.image_url}
                alt={selectedCropImage.crop_name}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Identified Pathology:</span>
                <span className="text-base font-bold text-emerald-900">{selectedCropImage.disease_name}</span>
              </div>
              <div className="flex justify-between items-center border-t border-gray-100 pt-2">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Model Confidence:</span>
                <span className="text-sm font-bold text-emerald-600">
                  {typeof selectedCropImage.confidence === 'number' ? `${(selectedCropImage.confidence * 100).toFixed(0)}%` : 'Not available'}
                </span>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-gray-100 flex justify-end gap-3">
              <button
                onClick={() => setSelectedCropImage(null)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs transition"
              >
                Close Viewer
              </button>
              <button
                onClick={() => {
                  setPrescriptionForm(prev => ({ ...prev, diagnosis: selectedCropImage.disease_name }));
                  setSelectedCropImage(null);
                  setActiveTab('live');
                  toast.success(`Diagnosis auto-filled: ${selectedCropImage.disease_name}`);
                }}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs transition shadow"
              >
                Apply to Prescription
              </button>
            </div>
          </div>
        </div>
      )}

    </PageContainer>
  );
};

export default ExpertDashboard;
