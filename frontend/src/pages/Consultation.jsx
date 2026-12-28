import {PlanActions} from '../components/consultation/Recovery';
import {Expertise, rankDirectory, SlotCalendar} from '../components/consultation/ConsultationGuide';
import CallCheck from '../components/consultation/CallCheck';
import ExpertMessages, { useInbox } from '../components/consultation/ExpertMessages';
import { MessageCircle } from 'lucide-react';
import RetryPanel from '../components/ui/RetryPanel';
import { useTranslation } from "react-i18next";
import { useState, useEffect, useRef } from 'react';
import WebRTCVideoCall from '../components/consultation/WebRTCVideoCall';
import { motion } from 'framer-motion';
import { Video, Calendar, Clock, Star, PhoneCall, FileText, ShoppingCart, CheckCircle, Package, ShieldCheck, Globe, X } from 'lucide-react';
import { useSelector, useDispatch } from 'react-redux';
import { addItem, openCart } from '../store/slices/cartSlice';
import api from '../services/api';
import { toast } from 'react-toastify';
import useQueryTab from '../hooks/useQueryTab';
import PageTabBar from '../components/ui/PageTabBar';
import { PageContainer, PageHeader, CompactBanner } from '../components/ui/LayoutPrimitives';

// Remount the farmer workspace when the signed-in identity or role changes so
// consultations, consent and private records never carry over to another account.
const Consultation = () => {
  const user = useSelector(state => state.auth.user);
  const role = String(user?.role || '').trim().toUpperCase();
  const key = JSON.stringify([user?.id, role, Boolean(user?.is_guest), user?.is_active === false]);
  return <ConsultationWorkspace key={key} user={user} role={role} />;
};

// Mirrors the backend consultation requester allowlist and existing Seller/Farmer workspace access.
const REQUESTER_ROLES = new Set(['FARMER', 'SELLER', 'NURSERY_MANAGER']);

const ACCESS_COPY = {
  en: {
    title: 'Farmer or seller account required to request a consultation',
    guest: 'Sign in with a registered Farmer or seller account to request a consultation.',
    expert: 'You are signed in as an expert. Receive and manage consultations in your Expert Dashboard. To request one yourself, use a separate Farmer account.',
    admin: 'You are signed in as an administrator. Manage consultations in the admin area. To request one, sign out and use a Farmer account.',
    other: 'Your current account cannot request a consultation. Sign in with a Farmer or seller account.',
    session: 'Your server session does not allow consultations. Sign out and sign in again. Contact support if the problem continues.',
    disabled: 'This account is inactive. Contact support before requesting a consultation.',
    expertLink: 'Open Expert Dashboard', adminLink: 'Open Admin Dashboard', loginLink: 'Sign in',
  },
  kn: {
    title: 'ಸಮಾಲೋಚನೆಗಾಗಿ ರೈತರ ಅಥವಾ ಮಾರಾಟಗಾರರ ಖಾತೆ ಅಗತ್ಯ',
    guest: 'ಸಮಾಲೋಚನೆ ಪಡೆಯಲು ನೋಂದಾಯಿತ ರೈತರ ಅಥವಾ ಮಾರಾಟಗಾರರ ಖಾತೆಗೆ ಲಾಗಿನ್ ಮಾಡಿ.',
    expert: 'ನೀವು ತಜ್ಞರಾಗಿ ಲಾಗಿನ್ ಆಗಿದ್ದೀರಿ. ಸಮಾಲೋಚನೆಗಳನ್ನು ನಿರ್ವಹಿಸಲು ತಜ್ಞರ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಿರಿ. ನಿಮಗಾಗಿ ಸಮಾಲೋಚನೆ ಪಡೆಯಲು ಪ್ರತ್ಯೇಕ ರೈತರ ಖಾತೆ ಬಳಸಿ.',
    admin: 'ನೀವು ನಿರ್ವಾಹಕರಾಗಿ ಲಾಗಿನ್ ಆಗಿದ್ದೀರಿ. ಸಮಾಲೋಚನೆಗಳನ್ನು ನಿರ್ವಾಹಕರ ವಿಭಾಗದಲ್ಲಿ ನಿರ್ವಹಿಸಿ. ಸಲಹೆ ಪಡೆಯಲು ರೈತರ ಖಾತೆಗೆ ಲಾಗಿನ್ ಮಾಡಿ.',
    other: 'ಈ ಖಾತೆಯಿಂದ ಸಮಾಲೋಚನೆ ಪಡೆಯಲು ಸಾಧ್ಯವಿಲ್ಲ. ರೈತರ ಅಥವಾ ಮಾರಾಟಗಾರರ ಖಾತೆಗೆ ಲಾಗಿನ್ ಮಾಡಿ.',
    session: 'ಈ ಸೆಷನ್‌ನಲ್ಲಿ ಸಮಾಲೋಚನೆಗೆ ಅನುಮತಿ ಇಲ್ಲ. ಲಾಗ್ ಔಟ್ ಮಾಡಿ ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ. ಸಮಸ್ಯೆ ಮುಂದುವರಿದರೆ ಸಹಾಯ ವಿಭಾಗವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    disabled: 'ಈ ಖಾತೆ ಸಕ್ರಿಯವಾಗಿಲ್ಲ. ಸಮಾಲೋಚನೆಗೆ ಮೊದಲು ಸಹಾಯ ವಿಭಾಗವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    expertLink: 'ತಜ್ಞರ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', adminLink: 'ನಿರ್ವಾಹಕರ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', loginLink: 'ಲಾಗಿನ್ ಮಾಡಿ',
  },
  hi: {
    title: 'परामर्श के लिए किसान या विक्रेता खाता आवश्यक है',
    guest: 'परामर्श लेने के लिए पंजीकृत किसान या विक्रेता खाते में साइन इन करें।',
    expert: 'आप विशेषज्ञ के रूप में साइन इन हैं। परामर्श प्राप्त करने और प्रबंधित करने के लिए विशेषज्ञ डैशबोर्ड खोलें। स्वयं परामर्श लेने के लिए अलग किसान खाता इस्तेमाल करें।',
    admin: 'आप व्यवस्थापक के रूप में साइन इन हैं। परामर्श का प्रबंधन व्यवस्थापक क्षेत्र में करें। सलाह लेने के लिए किसान खाते में साइन इन करें।',
    other: 'इस खाते से परामर्श नहीं लिया जा सकता। किसान या विक्रेता खाते में साइन इन करें।',
    session: 'इस सत्र में परामर्श की अनुमति नहीं है। साइन आउट करके दोबारा साइन इन करें। समस्या जारी रहने पर सहायता से संपर्क करें।',
    disabled: 'यह खाता सक्रिय नहीं है। परामर्श से पहले सहायता से संपर्क करें।',
    expertLink: 'विशेषज्ञ डैशबोर्ड', adminLink: 'व्यवस्थापक डैशबोर्ड', loginLink: 'साइन इन करें',
  },
};

const ConsultationWorkspace = ({ user, role }) => {
  const { t, i18n } = useTranslation();
  const copy = ACCESS_COPY[i18n?.language?.split('-')[0]] || ACCESS_COPY.en;
  const [serverDenied, setServerDenied] = useState(false);
  const deniedRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const canConsult = Boolean(user && REQUESTER_ROLES.has(role) && !user.is_guest && user.is_active !== false && !serverDenied);
  const [requestedTab, setActiveTab] = useQueryTab(['experts', 'messages', 'appointments', 'history', 'plans'], 'experts');
  const activeTab = canConsult ? requestedTab : 'experts';
  const accessReason = serverDenied ? 'session' : !user || user.is_guest ? 'guest' : user.is_active === false ? 'disabled'
    : role === 'AGRONOMY_EXPERT' ? 'expert' : ['ADMIN', 'SUPER_ADMIN', 'WAREHOUSE_MANAGER'].includes(role) ? 'admin' : 'other';
  const allowedNow = () => mountedRef.current && canConsult && !deniedRef.current;
  const handleAccessDenied = (err) => {
    const detail = err?.response?.data?.detail;
    if (err?.response?.status !== 403 || typeof detail !== 'string' ||
      (!['Farmer account required', 'Farmer or seller account required'].includes(detail) && !detail.startsWith('Guest demo accounts cannot '))) return false;
    deniedRef.current = true;
    if (mountedRef.current) setServerDenied(true);
    return true;
  };
  const showActionError = (err, fallback) => {
    if (!handleAccessDenied(err) && allowedNow()) toast.error(errorText(err, fallback));
  };

  const [activeCall, setActiveCall] = useState(false);
  const inbox = useInbox(canConsult && (user.id || user._id), activeTab === 'messages');
  const [callType, setCallType] = useState('video');
  const [roomName, setRoomName] = useState('');
  const [selectedExpertName, setSelectedExpertName] = useState('');
  const [callConnectedAt, setCallConnectedAt] = useState(null);
  const [resumableCall, setResumableCall] = useState(null);
  const [experts, setExperts] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);
  const [supplies, setSupplies] = useState([]);
  const [consultationHistory, setConsultationHistory] = useState({ calls: [], appointments: [] });
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  // Filters, Consent & Scheduling
  const [langFilter, setLangFilter] = useState('all');
  const [topic, setTopic] = useState('');
  const [slots, setSlots] = useState([]);
  const slotGeneration = useRef(0);
  const [slotError,setSlotError] = useState('');
  const [initialInvite,setInitialInvite] = useState(null);
  const [slotLoading, setSlotLoading] = useState(false);
  const [rescheduleId, setRescheduleId] = useState(null);
  const callRequest = useRef(null);
  const bookRequest = useRef(null);
  const busyRef = useRef(false);
  const errorText = (err, fallback) => typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback;
  const requestId = () => globalThis.crypto?.randomUUID?.();
  const [consentShareReports, setConsentShareReports] = useState(false);
  const [showBookModal, setShowBookModal] = useState(false);
  const [bookExpert, setBookExpert] = useState(null);
  const [bookForm, setBookForm] = useState({
    scheduled_time: '',
    topic: 'Leaf Spot / Disease Review',
    call_type: 'video',
    notes: '',
  });
  const [bookingLoading, setBookingLoading] = useState(false);

  // Review State
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewCallId, setReviewCallId] = useState('');
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const dispatch = useDispatch();

  const fetchExperts = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await api.get('/consultations/experts');
      setExperts(res.data);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const fetchPrescriptions = async () => {
    if (!allowedNow()) return;
    try { const res = await api.get('/consultations/prescriptions'); if (allowedNow()) setPrescriptions(res.data || []); } catch (err) { handleAccessDenied(err); }
  };
  const fetchHistory = async () => {
    if (!allowedNow()) return;
    try { const res = await api.get('/consultations/my-history'); if (allowedNow() && res.data?.calls) setConsultationHistory(res.data); } catch (err) { handleAccessDenied(err); }
  };
  const checkActiveSession = async () => {
    if (!allowedNow()) return;
    try {
      sessionStorage.removeItem('dragri_active_call');
      const res = await api.get('/consultations/my-active-call');
      if (allowedNow()) setResumableCall(res.data?.has_active_call ? res.data.call : null);
    } catch (err) { handleAccessDenied(err); /* no unverified local session restoration */ }
  };
  useEffect(() => { fetchExperts(); }, []);
  useEffect(() => {
    if (allowedNow()) {
      fetchPrescriptions();
      api.get('/marketplace/supplies').then(res => { if (allowedNow()) setSupplies(res.data || []); }).catch(() => {});
      fetchHistory();
      checkActiveSession();
    } else {
      setPrescriptions([]); setSupplies([]);
      setConsultationHistory({calls: [], appointments: []}); setResumableCall(null);
      setActiveCall(false); setShowBookModal(false); setShowReviewModal(false);
      setConsentShareReports(false);
    }
  }, [canConsult]);
  useEffect(() => {
    if (!canConsult || activeTab !== 'appointments') return;
    fetchHistory();
    const timer = setInterval(fetchHistory, 30000);
    return () => clearInterval(timer);
  }, [canConsult, activeTab]);

  const fulfillPrescription = (prescription) => {
    if (!allowedNow()) return;
    let addedCount = 0;
    if (prescription.prescribed_products && prescription.prescribed_products.length > 0) {
      prescription.prescribed_products.forEach(prodId => {
        const prod = supplies.find(s => s.id === prodId || String(s._id) === String(prodId));
        if (prod && prod.stock_quantity > 0) {
          dispatch(addItem({ ...prod, quantity: 1 }));
          addedCount++;
        }
      });
    }

    if (addedCount > 0) {
      dispatch(openCart());
      toast.success(`${addedCount} prescribed items added to your cart!`);
    } else {
      toast.error('No prescribed products are available. No items were added.');
    }
  };

  const [callingState, setCallingState] = useState({ expertId: null, type: null });

  const startCall = async (expertId, type = 'video', expertName = '', fromChat = false) => {
    if (activeCall || !allowedNow()) return;

    if (busyRef.current) return;
    busyRef.current = true;
    setCallingState({ expertId, type });
    setSelectedExpertName(expertName || 'Matched specialist');
    try {
      const payload = { expert_id: expertId, call_type: type, crop_issue: fromChat ? '' : topic,
        max_fee: expertId === 'auto' ? 0 : Number(experts.find(e => e.id === expertId)?.price || 0),
        dispatch_queue: expertId === 'auto', consent_share_reports: !fromChat && consentShareReports };
      if (!fromChat && langFilter !== 'all') payload.preferred_language = langFilter;
      if (type === 'text' && payload.max_fee === 0) {
        const { data } = await api.post('/consultations/conversations', {
          expert_id: expertId, preferred_language: payload.preferred_language, crop_issue: topic,
        });
        if (!allowedNow()) return;
        if (!data?.id || !data.name) throw new Error('Chat unavailable');
        inbox.open({ ...data, draft: topic });
        setActiveTab('messages');
        return;
      }
      const signature = JSON.stringify(payload);
      if (callRequest.current?.signature !== signature) callRequest.current = { signature, id: requestId() };
      const res = await api.post('/consultations/call', { ...payload, request_id: callRequest.current.id });
      if (!allowedNow()) return;
      if (!res.data?.room_name || !res.data?.call_id) throw new Error('No consultation confirmed');
      if (fromChat) inbox.open(null);
      setInitialInvite({
        call_id:res.data.call_id, status:res.data.status, invited_expert_id:res.data.invited_expert_id,
        queue_position:res.data.queue_position, queue_total:res.data.queue_total,
        invitation_expires_at:res.data.invitation_expires_at, server_time:res.data.server_time,
        invite_seconds:res.data.invite_seconds, receivedAt:Date.now(),
      });
      setRoomName(res.data.room_name);
      setReviewCallId(res.data.call_id);
      setCallType(res.data.call_type || type);
      setCallConnectedAt(res.data.connected_at || null);
      setActiveCall(true);
      setResumableCall(null);
      callRequest.current = null;
      toast.info('Request sent. Waiting for a verified expert to accept.');
    } catch (err) {
      if (type === 'text' && !Number(experts.find(e => e.id === expertId)?.price)) {
        showActionError(err, 'Could not open messages. Try again or select a different expert.');
        return;
      }
      showActionError(err, 'Could not confirm the request. Retry or check your active consultation.');
      checkActiveSession();
    } finally {
      busyRef.current = false;
      setCallingState({ expertId: null, type: null });
    }
  };

  const closeBooking = () => {
    if (busyRef.current) return;
    slotGeneration.current++;
    setShowBookModal(false);
  };
  const loadTimes = async expert => {
    const generation = ++slotGeneration.current;
    setSlotError(''); setSlots([]); setSlotLoading(true);
    setBookForm(prev=>({...prev,scheduled_time:''}));
    try {
      const res = await api.get(`/consultations/experts/${expert.id}/slots`);
      if (!allowedNow() || generation!==slotGeneration.current) return;
      if (!Array.isArray(res.data?.slots)) throw new Error('Invalid slots');
      setSlots([...new Set(res.data.slots.filter(x=>typeof x==='string' && Number.isFinite(Date.parse(x))))].sort((a,b)=>Date.parse(a)-Date.parse(b)));
      if (Number.isFinite(res.data.fee)) setBookExpert({...expert,price:res.data.fee});
    } catch (err) {
      if (generation===slotGeneration.current && allowedNow() && !handleAccessDenied(err)) setSlotError('Could not load available times.');
    } finally { if (generation===slotGeneration.current) setSlotLoading(false); }
  };
  const openBooking = async (expert, appointment = null) => {
    if (!allowedNow()) return;
    setBookExpert(expert); setRescheduleId(appointment?.id || null);
    setBookForm({ scheduled_time: '', topic: appointment?.topic || topic || 'Crop advisory', notes: appointment?.notes || '', call_type: appointment?.call_type || 'video' });
    setShowBookModal(true); bookRequest.current = null;
    await loadTimes(expert);
  };

  const handleBookAppointment = async (e) => {
    e.preventDefault();
    if (!allowedNow() || !bookExpert || !slots.includes(bookForm.scheduled_time) || busyRef.current) return;
    busyRef.current = true; setBookingLoading(true);
    try {
      const payload = { expert_id: bookExpert.id, scheduled_time: bookForm.scheduled_time,
        crop_issue: bookForm.topic, notes: bookForm.notes, call_type: bookForm.call_type,
        max_fee: Number(bookExpert.price || 0), consent_share_reports: consentShareReports };
      const signature = JSON.stringify(payload);
      if (bookRequest.current?.signature !== signature) bookRequest.current = { signature, id: requestId() };
      const res = rescheduleId
        ? await api.patch(`/consultations/appointments/${rescheduleId}/reschedule`, {scheduled_time: payload.scheduled_time})
        : await api.post('/consultations/book', {...payload, request_id: bookRequest.current.id});
      if (!allowedNow()) return;
      if (!res.data?.scheduled_time) throw new Error('Booking unconfirmed');
      toast.success(rescheduleId ? 'Appointment rescheduled.' : 'Appointment booked. No payment collected.');
      setShowBookModal(false); bookRequest.current = null; fetchHistory();
    } catch (err) {
      if (allowedNow() && err.response?.status===409) {
        toast.info('Booking not confirmed. Check the refreshed times and fee before retrying.');
        await loadTimes(bookExpert);
      } else showActionError(err, 'Booking not confirmed. Please retry.');
    }
    finally { busyRef.current = false; setBookingLoading(false); }
  };

  const cancelAppointment = async (id) => {
    if (!allowedNow() || !window.confirm('Cancel this appointment?')) return;
    try { await api.post(`/consultations/call/${id}/cancel`); fetchHistory(); }
    catch (err) { showActionError(err, 'Cancellation not confirmed.'); }
  };

  const resumeCall = () => {
    if (!allowedNow() || !resumableCall) return;
    setRoomName(resumableCall.room_name);
    setCallType(resumableCall.call_type || 'video');
    setReviewCallId(resumableCall.id);
    setSelectedExpertName(resumableCall.peer_name || 'Dr. Agri AI Specialist');
    setCallConnectedAt(resumableCall.connected_at || null);
    setActiveCall(true);
    setResumableCall(null);
    toast.info(`Reconnecting to consultation with ${resumableCall.peer_name || 'Specialist'}...`);
  };

  const dismissAndEndResumableCall = async () => {
    if (!allowedNow() || !resumableCall?.id) return;
    try {
      await api.post(`/consultations/call/${resumableCall.id}/cancel`);
      setResumableCall(null); fetchHistory();
    } catch (err) { showActionError(err, 'Could not confirm that the session ended.'); }
  };

  const reviewAction = call => call.rating ? <p className="font-bold text-emerald-800">Your rating · {call.rating}/5</p> :
    call.can_review && <button disabled={activeCall || submittingReview} className="bg-emerald-800 text-white p-3 rounded-xl font-semibold"
      onClick={()=>{setReviewCallId(call.id); setReviewRating(0); setReviewComment(''); setShowReviewModal(true);}}>Rate consultation</button>;

  const submitReview = async () => {
    if (!reviewRating || submittingReview) return;
    if (!allowedNow()) return;
    if (!reviewCallId) {
      setShowReviewModal(false);
      return;
    }
    setSubmittingReview(true);
    try {
      const {data} = await api.post(`/consultations/call/${reviewCallId}/review`, {
        rating: reviewRating,
        comment: reviewComment
      });
      if (!allowedNow()) return;
      if (data?.message==='Review already submitted') toast.info('This consultation has already been rated.');
      else if (data?.message==='Review submitted successfully') toast.success('Your review was saved.');
      else throw Error('Review unconfirmed');
      fetchHistory();
      setShowReviewModal(false);
      setReviewComment('');
      setReviewRating(0);
      fetchExperts(); // Refresh ratings
      fetchPrescriptions(); // Refresh prescriptions
    } catch (err) {
      showActionError(err, "Failed to submit review");
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleEndCall = async (serverStatus) => {
    if (serverStatus==='detached') {
      setActiveCall(false); setReviewCallId(null); setCallConnectedAt(null); setResumableCall(null);
      return;
    }
    if (!allowedNow()) return;
    try {
      const status = typeof serverStatus === 'string' ? serverStatus : (await api.post(`/consultations/call/${reviewCallId}/cancel`)).data?.status;
      if (!allowedNow()) return;
      if (!['completed', 'cancelled', 'missed', 'declined', 'expired'].includes(status)) throw new Error('End not confirmed');
      if (['declined','expired','missed'].includes(status)) toast.info('No expert answered. Please try later or schedule an appointment.');
      setActiveCall(false);
      setCallConnectedAt(null);
      setReviewRating(0); setReviewComment('');
      setShowReviewModal(status === 'completed');
      fetchPrescriptions(); fetchHistory(); fetchExperts();
    } catch (err) { showActionError(err, 'End not confirmed. Retry when connected.'); }
  };

  const directory = rankDirectory(experts,langFilter,topic);
  return (
    <PageContainer maxWidth="max-w-6xl">
      {canConsult && activeCall && (
        <WebRTCVideoCall
          roomName={roomName}
          callId={reviewCallId}
          callType={callType}
          currentUser={{
            id: user?.id,
            name: user?.name || 'Farmer',
            role: 'farmer'
          }}
          initialInvite={initialInvite?.call_id===reviewCallId ? initialInvite : null}
          directory={experts}
          peerName={selectedExpertName || "Dr. Agri AI Specialist"}
          onEndCall={handleEndCall}
          isExpert={false}
          initialConnectedAt={callConnectedAt}
        />
      )}
      {/* ─── Active Call Reconnection & Grace Period Banner ─── */}
      {canConsult && !activeCall && resumableCall && (
        <CompactBanner
          icon={PhoneCall}
          tone="emerald"
          title="Ongoing Consultation in Progress"
          description={
            <>
              Active session with <span className="font-semibold">{resumableCall.peer_name}</span> ({['accepted','in_progress'].includes(resumableCall.status) ? 'Accepted — reconnect' : 'Calling'}).
            </>
          }
          action={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={dismissAndEndResumableCall}
                className="px-3.5 min-h-[44px] py-2 rounded-xl text-xs font-bold bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 transition cursor-pointer"
              >
                End Call
              </button>
              <button
                type="button"
                onClick={resumeCall}
                className="px-4 min-h-[44px] py-2 rounded-xl text-xs font-bold bg-[#047857] hover:bg-[#065f46] text-white transition flex items-center gap-1.5 cursor-pointer"
              >
                <Video size={14} /> Resume Call
              </button>
            </div>
          }
        />
      )}

      <PageHeader
        title={t("live_expert_consulta")}
        subtitle={t("don_t_guess__speak_f")}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-full text-xs font-semibold">
              <Clock size={12} /> {loading || loadFailed ? '—' : experts.filter(e => e.is_available).length} {t('online', 'Online')}
            </span>
            {canConsult && <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/50 text-[#047857] dark:text-[#D3F881] border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-full text-xs font-semibold">
              <Calendar size={12} /> {t("book_instantly")}
            </span>}
          </div>
        }
      />

      {!canConsult && (
        <section role="status" className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 mb-5 text-amber-950 dark:text-amber-100">
          <h2 className="font-bold">{copy.title}</h2>
          <p className="text-sm mt-1">{copy[accessReason]}</p>
          {accessReason === 'expert' && <a href="/expert-dashboard" className="inline-block mt-3 px-4 py-2 min-h-[44px] rounded-xl font-semibold text-white bg-[#096B50]">{copy.expertLink}</a>}
          {accessReason === 'admin' && <a href="/admin" className="inline-block mt-3 px-4 py-2 min-h-[44px] rounded-xl font-semibold text-white bg-[#096B50]">{copy.adminLink}</a>}
          {!user && <a href="/login" className="inline-block mt-3 px-4 py-2 min-h-[44px] rounded-xl font-semibold text-white bg-[#096B50]">{copy.loginLink}</a>}
        </section>
      )}

      <PageTabBar
        tabs={[
          { id: 'experts', label: 'Available Experts', icon: Video, count: loading || loadFailed ? undefined : experts.length },
          { id: 'messages', label: 'Messages', icon: MessageCircle, count: inbox.count },
          { id: 'appointments', label: 'Appointments', icon: Calendar, count: consultationHistory.appointments?.length || 0 },
          { id: 'plans', label: 'Treatment plans', icon: FileText, count: prescriptions.length },
          { id: 'history', label: 'Consultation History', icon: Clock, count: consultationHistory.calls?.length || 0 },
        ].filter(tab => canConsult || tab.id === 'experts')}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {canConsult && activeTab === 'messages' && <ExpertMessages inbox={inbox} role="farmer"
        onCall={activeCall ? undefined : (thread,type) => {
          const expert = experts.find(item => String(item.id) === thread.expert_id);
          if (!expert?.is_available || Number(expert.price) !== 0) {
            toast.info('Check current availability and fees in Available Experts.');
            return;
          }
          return startCall(expert.id, type, expert.name, true);
        }} />}
      {activeTab === 'experts' && (
      <>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{t("available_experts_no")}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-bold">
            <Globe size={14} className="text-[#096B50]" />
            <select
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              aria-label="Filter experts by language"
              className="bg-transparent outline-none cursor-pointer text-gray-700"
            >
              <option value="all">All Languages</option>
              <option value="kannada">Kannada</option>
              <option value="hindi">Hindi</option>
              <option value="english">English</option>
              <option value="telugu">Telugu</option>
            </select>
          </div>
          {canConsult && <label className="inline-flex items-center gap-2 bg-[#F7F9F4] border border-[#096B50]/20 rounded-xl px-3 py-1.5 text-xs font-bold text-[#103D32] cursor-pointer">
            <input
              type="checkbox"
              checked={consentShareReports}
              onChange={(e) => setConsentShareReports(e.target.checked)}
              className="accent-[#096B50]"
            />
            <ShieldCheck size={14} className="text-[#096B50]" />
            <span>Share recent crop reports with expert</span>
          </label>}
        </div>
      </div>

      {canConsult && !activeCall && !callingState.expertId && <CallCheck/>}
      {canConsult && <section className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4 mb-5 space-y-3">
        <label htmlFor="consult-topic" className="block font-bold text-emerald-950">What do you need help with?</label>
        <input id="consult-topic" aria-label="Crop or topic" value={topic} onChange={e=>setTopic(e.target.value)}
          maxLength={500} placeholder="Crop or problem (e.g. Ragi blast)" className="w-full border bg-white rounded-xl px-3 py-3"/>
        <p className="text-sm text-emerald-900">Available experts appear first. A free call invites up to four experts in turn. Your topic goes to the invited experts.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <button disabled={activeCall || !!callingState.expertId} onClick={()=>startCall('auto','text','Matched expert')}
            className="bg-[#096B50] text-white px-3 py-3 rounded-xl font-semibold disabled:opacity-50">Find a free expert (chat)</button>
          {['audio','video'].map(type=><button key={type} disabled={activeCall || !!callingState.expertId}
            onClick={()=>startCall('auto',type,'Finding a free expert')}
            className="bg-white border border-emerald-300 rounded-xl text-emerald-900 font-semibold py-3 disabled:opacity-50">
            {type==='audio'?'Free voice call':'Free video call'}
          </button>)}
        </div>
      </section>}
      {!loading && !loadFailed && !!experts.length && !directory.length && <p role="status">No experts listed for this language. Try another language.</p>}
      {!loading && !loadFailed && !!directory.length && topic.trim() && !directory.some(row=>row.matches.length>0) &&
        <p className="text-sm mb-4">No listed specialty matches that topic. Showing other experts.</p>}
      {!loading && !loadFailed && !experts.length && <p className="p-4 text-gray-600">No verified experts are listed yet.</p>}
      {loadFailed ? <RetryPanel retry={fetchExperts}/> : loading ? (
        <div className="flex justify-center p-10"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#096B50]"></div></div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {directory.map(({expert,matches}) => {
            const isThisCalling = callingState.expertId === expert.id;
            const isAudioCalling = isThisCalling && callingState.type === 'audio';
            const isVideoCalling = isThisCalling && callingState.type === 'video';
            const isAnyCalling = activeCall || Boolean(callingState.expertId);
            const actionsDisabled = !canConsult || isAnyCalling || !expert.is_available;

            return (
              <motion.div
                key={expert.id}
                whileHover={{ y: -5 }}
                className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col"
              >
                <div className="flex items-start gap-4 mb-4">
                  <div className="relative">
                    <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-800 grid place-items-center text-xl font-bold">{expert.name?.slice(0,1)}</div>
                    <span
                      className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-white ${
                        expert.is_available ? 'bg-emerald-500' : 'bg-gray-400'
                      }`}
                      title={expert.is_available ? 'Online' : 'Offline'}
                    />
                  </div>
                  <div>
                    <div className="flex items-center flex-wrap gap-2">
                      <h3 className="font-bold text-lg text-gray-900 break-words">{expert.name}</h3>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        expert.is_available ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'
                      }`}>
                        {expert.is_available ? 'Online' : 'Offline'}
                      </span>
                    </div>
                    <p className="text-sm text-green-600 font-medium">{expert.title}</p>
                    <div className="flex items-center gap-1 mt-1 text-yellow-500">
                      <Star size={14} className={Number(expert.rating || 0) > 0 ? 'fill-current' : ''} />
                      <span className="text-xs font-bold text-gray-600 ml-1">
                        {Number(expert.rating || 0) > 0 ? `${expert.rating.toFixed(1)} / 5.0` : 'Unrated'}
                      </span>
                    </div>
                  </div>
                </div>
                
                <div className="text-sm text-gray-500 mb-6 space-y-2">
                  <p><strong>{t("speaks_")}</strong> {expert.lang || "Not specified"}</p>
                  <Expertise expert={expert} matches={matches}/>
                  <p>
                    <strong>{t("consultation_fee_")}</strong>{' '}
                    <span className="text-[#096B50] font-bold bg-[#096B50]/10 px-2 py-0.5 rounded">
                      {Number(expert.price || 0) > 0 ? `₹${expert.price}/session` : t("free")}
                    </span>
                  </p>
                </div>

                <div className="mt-auto space-y-2.5">
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      disabled={actionsDisabled}
                      onClick={() => startCall(expert.id, 'audio', expert.name)}
                      className={`disabled:opacity-50 disabled:cursor-not-allowed w-full py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition shadow-sm hover:shadow-md ${
                        isAudioCalling
                          ? 'bg-emerald-600 text-white animate-pulse'
                          : isAnyCalling
                          ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      <PhoneCall size={18} /> {isAudioCalling ? 'Connecting...' : 'Voice'}
                    </button>
                    <button
                      disabled={actionsDisabled}
                      onClick={() => startCall(expert.id, 'video', expert.name)}
                      className={`disabled:opacity-50 disabled:cursor-not-allowed w-full py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition shadow-md hover:shadow-lg ${
                        isVideoCalling
                          ? 'bg-blue-600 text-white animate-pulse'
                          : isAnyCalling
                          ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      <Video size={18} /> {isVideoCalling ? 'Connecting...' : 'Video'}
                    </button>
                  </div>
                  <button disabled={Number(expert.price) > 0 ? actionsDisabled : !canConsult || isAnyCalling} onClick={() => startCall(expert.id, 'text', expert.name)} className="disabled:opacity-50 disabled:cursor-not-allowed w-full py-2 rounded-xl border font-semibold text-emerald-800">{Number(expert.price) > 0 ? 'Live text consultation' : 'Message expert'}</button>
                  <button
                    type="button"
                    disabled={!canConsult || isAnyCalling}
                    onClick={() => openBooking(expert)}
                    className="disabled:opacity-50 disabled:cursor-not-allowed w-full py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:border-[#096B50] hover:text-[#096B50] transition flex items-center justify-center gap-1.5"
                  >
                    <Calendar size={14} /> Schedule Appointment
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      </>
      )}

      {canConsult && activeTab==='plans' && <div className="flex items-center justify-between gap-3 py-3">
        <p>{prescriptions.length?'Check your plans and share recovery updates.':'No plans loaded yet.'}</p>
        <button className="min-h-11 text-emerald-800 font-semibold" onClick={fetchPrescriptions}>Refresh plans</button>
      </div>}
      {canConsult && ['experts','plans'].includes(activeTab) && prescriptions.length > 0 && (
        <div className={activeTab==='plans'?'mt-4':'mt-16'}>
          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 bg-green-100 rounded-2xl flex items-center justify-center text-green-600 shadow-sm">
              <FileText size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-gray-900 leading-tight">{t("my_e_prescriptions")}</h2>
              <p className="text-gray-500 text-sm">{t("treatment_plans_and_")}</p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {prescriptions.map((prescription) => (
              <div key={prescription._id} className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm hover:shadow-md transition flex flex-col">
                <div className="flex justify-between items-start mb-4">
                  <span className="bg-blue-50 text-blue-700 font-bold text-xs px-3 py-1 rounded-full uppercase tracking-wide">{t("diagnosis")}</span>
                  <span className="text-xs font-bold text-gray-400">{new Date(prescription.created_at).toLocaleDateString()}</span>
                </div>
                
                <h3 className="text-xl font-black text-gray-900 mb-2 leading-snug">{prescription.diagnosis}</h3>
                
                <div className="bg-gray-50 rounded-2xl p-4 mb-4 border border-gray-100">
                  <p className="text-sm text-gray-700 italic">"{prescription.notes}"</p>
                </div>

                {prescription.precautions && <p className="text-sm mb-2"><strong>Precautions:</strong> {prescription.precautions}</p>}
                <PlanActions plan={prescription} supplies={supplies} refresh={fetchPrescriptions}/>
                <div className="mb-6 flex-1">
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-2"><Package size={14}/>{t("recommended_products")}</p>
                  <div className="space-y-2">
                    {(prescription.prescribed_products || []).length > 0 ? (
                      prescription.prescribed_products.map((prodId, idx) => {
                        const product = supplies.find(s => s.id === prodId);
                        if (!product) return null;
                        return (
                          <div key={idx} className="flex items-center gap-3 bg-white border border-gray-100 p-2 rounded-xl shadow-sm">
                            <div className="w-10 h-10 bg-gray-50 rounded-lg flex items-center justify-center text-lg overflow-hidden">
                              {product.image_url ? <img src={product.image_url} className="w-full h-full object-cover"/> : '📦'}
                            </div>
                            <div className="flex-1 overflow-hidden">
                              <p className="text-sm font-bold text-gray-900 truncate">{product.name}</p>
                              <p className="text-xs font-semibold text-gray-500">₹{product.price.toFixed(2)}</p>
                            </div>
                            {product.stock_quantity > 0 ? (
                              <CheckCircle size={16} className="text-green-500 mr-2" />
                            ) : (
                              <span className="text-xs font-bold text-red-500 bg-red-50 px-2 py-1 rounded mr-1">{t("out")}</span>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-sm text-gray-400">{t("no_products_prescrib")}</p>
                    )}
                  </div>
                </div>

                <button 
                  onClick={() => fulfillPrescription(prescription)}
                  disabled={!prescription.prescribed_products?.length}
                  className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3.5 rounded-2xl transition shadow-md hover:shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <ShoppingCart size={18} />{t("fulfill_prescription")}</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Appointments Tab */}
      {canConsult && activeTab === 'appointments' && (
        <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-gray-900">Scheduled Appointments</h2>
              <p className="text-xs text-gray-500 mt-1">Manage upcoming booked agronomy video/audio slots.</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('experts')}
              className="px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32]"
            >
              Book New Slot
            </button>
          </div>
          {!consultationHistory.appointments?.length ? (
            <div className="text-center py-12 border border-dashed border-gray-200 rounded-2xl text-sm text-gray-500">
              No scheduled appointments yet. Choose an available expert to schedule a consultation.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {consultationHistory.appointments.map((appt) => (
                <div key={appt.id || appt._id} className="p-4 rounded-2xl bg-[#F7F9F4] border border-gray-200/70 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-900">{appt.topic || 'Crop Advisory'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold capitalize">
                      {appt.status || 'scheduled'}
                    </span>
                  </div>
                  <div className="text-gray-600">{appt.scheduled_time ? new Date(appt.scheduled_time).toLocaleString() : ''}</div>
                  {reviewAction(appt)}
                  {appt.notes && <div className="text-gray-500 line-clamp-2">{appt.notes}</div>}
                  <div className="flex flex-wrap gap-2">
                    {appt.room_name && (appt.joinable || ['accepted','in_progress'].includes(appt.status)) && <button className="px-3 py-2 rounded-lg bg-emerald-700 text-white" onClick={() => {if (activeCall || !allowedNow()) return; setRoomName(appt.room_name); setReviewCallId(appt.id); setCallType(appt.call_type || 'video'); setSelectedExpertName('Scheduled specialist'); setCallConnectedAt(appt.connected_at || null); setActiveCall(true);}}>Join</button>}
                    {appt.status === 'scheduled' && !appt.legacy && <><button className="px-3 py-2 border rounded-lg" onClick={() => {const expert = experts.find(e => e.id === appt.expert_id); if (expert) openBooking(expert, appt); else toast.error('Expert no longer available.');}}>Reschedule</button><button className="px-3 py-2 border rounded-lg text-red-700" onClick={() => cancelAppointment(appt.id)}>Cancel</button></>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Consultation History Tab */}
      {canConsult && activeTab === 'history' && (
        <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-gray-900">Consultation History</h2>
              <p className="text-xs text-gray-500 mt-1">Review past expert calls and issued e-prescriptions.</p>
            </div>
          </div>
          {!consultationHistory.calls?.length ? (
            <div className="text-center py-12 border border-dashed border-gray-200 rounded-2xl text-sm text-gray-500">
              No past consultation calls recorded yet.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {consultationHistory.calls.map((c) => (
                <div key={c.id} className="p-3.5 rounded-2xl bg-[#F7F9F4] border border-gray-200/70 text-xs flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-gray-900 uppercase">{c.call_type || 'video'} Call</span>
                    <span className={`px-2 py-0.5 rounded-full font-bold capitalize ${
                      c.status === 'missed' ? 'bg-rose-100 text-rose-700' :
                      c.status === 'completed' || c.status === 'accepted' ? 'bg-emerald-100 text-emerald-700' :
                      'bg-gray-200 text-gray-700'
                    }`}>
                      {c.status}
                    </span>
                  </div>
                  {reviewAction(c)}
                  {c.status === 'missed' && (() => {
                    const expert = experts.find(item => String(item.id) === String(c.expert_id));
                    if (!expert) return <span>Expert unavailable</span>;
                    return <button disabled={activeCall || !!callingState.expertId} className="rounded-xl bg-emerald-700 text-white p-3"
                      onClick={() => expert.is_available && Number(expert.price) === 0
                        ? startCall(expert.id, c.call_type || 'audio', expert.name) : openBooking(expert)}>
                      {expert.is_available && Number(expert.price) === 0 ? 'Try again with ' : 'Book with '}{expert.name}
                    </button>;
                  })()}
                  <div className="text-gray-500">{c.created_at ? new Date(c.created_at).toLocaleString() : ''}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Schedule Appointment Modal */}
      {canConsult && showBookModal && bookExpert && (
        <div className="fixed inset-0 z-[100010] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-label="Schedule consultation" className="bg-white rounded-3xl max-w-md w-full p-4 sm:p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-gray-900">Schedule with {bookExpert.name}</h3>
              <button type="button" disabled={bookingLoading} onClick={closeBooking} aria-label="Close calendar" className="p-1.5 rounded-lg hover:bg-gray-100">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleBookAppointment} className="space-y-3">
              <SlotCalendar slots={slots} value={bookForm.scheduled_time} loading={slotLoading}
                error={slotError} retry={()=>loadTimes(bookExpert)}
                select={scheduled_time=>setBookForm(prev=>({...prev,scheduled_time}))}/>
              <div>
                <label htmlFor="appointment-topic" className="block text-xs font-bold text-gray-600 mb-1">Topic</label>
                <input
                  type="text"
                  required
                  id="appointment-topic"
                  maxLength={500}
                  value={bookForm.topic}
                  onChange={(e) => setBookForm((p) => ({ ...p, topic: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                />
              </div>
              {!rescheduleId && <label className="block text-sm">Consultation type <select value={bookForm.call_type} onChange={e => setBookForm(p => ({...p, call_type:e.target.value}))} className="border rounded p-2 ml-2"><option value="video">Video</option><option value="audio">Audio</option><option value="text">Text</option></select></label>}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Fee Summary</label>
                <div className="text-xs font-bold text-[#096B50] bg-[#096B50]/10 px-3 py-2 rounded-xl">
                  Consultation Fee: {Number(bookExpert.price || 0) > 0 ? `₹${bookExpert.price}` : 'Free'}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={bookingLoading} onClick={closeBooking} className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bookingLoading || slotLoading || !bookForm.scheduled_time}
                  className="px-4 py-2 rounded-xl bg-[#096B50] text-white text-xs font-bold hover:bg-[#103D32]"
                >
                  {bookingLoading ? 'Booking...' : 'Confirm Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── Review Modal ─── */}
      {canConsult && showReviewModal && (
        <div className="fixed inset-0 z-[100020] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowReviewModal(false)} />
          <div role="dialog" aria-label="Rate consultation" className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md p-4 sm:p-8 max-h-[90dvh] overflow-auto text-center animate-in fade-in zoom-in duration-300">
            <h3 className="text-2xl font-black text-gray-900 mb-2">{t("rate_your_expert")}</h3>
            <p className="text-gray-500 mb-6">{t("how_was_your_consult")}</p>
            
            <p className="mb-2 text-xs">Your expert can see your name and comment. Your rating contributes to their public average.</p>
            <div className="flex justify-center gap-2 mb-6">
              {[1, 2, 3, 4, 5].map((star) => (
                <button 
                  key={star}
                  aria-label={star+' stars'} aria-pressed={star===reviewRating}
                  onClick={() => setReviewRating(star)}
                  className="focus:outline-none transition-transform hover:scale-110"
                >
                  <Star size={40} className={`${star <= reviewRating ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'} transition-colors`} />
                </button>
              ))}
            </div>

            <textarea 
              aria-label="Feedback for expert" maxLength={1000}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Leave an optional comment..."
              className="w-full bg-gray-50 border border-gray-200 rounded-2xl p-4 outline-none focus:ring-2 focus:ring-blue-500 mb-6 resize-none h-24"
            />
            
            <div className="flex gap-3">
              <button 
                onClick={() => {
                  setShowReviewModal(false);
                  fetchPrescriptions();
                }}
                className="flex-1 py-3.5 bg-gray-100 text-gray-700 font-bold rounded-2xl hover:bg-gray-200 transition"
              >{t("skip")}</button>
              <button 
                onClick={submitReview}
                disabled={submittingReview || !reviewRating}
                className="flex-1 py-3.5 bg-blue-600 text-white font-bold rounded-2xl hover:bg-blue-700 transition shadow-lg shadow-blue-200 disabled:opacity-50"
              >
                {submittingReview ? 'Submitting...' : 'Submit Review'}
              </button>
            </div>
          </div>
        </div>
      )}

    </PageContainer>
  );
};

export default Consultation;
