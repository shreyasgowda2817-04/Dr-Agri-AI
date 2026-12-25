import React, { useState, useEffect, useCallback } from 'react';
import { MessageSquare, BookOpen, AlertTriangle, Send, PlusCircle, ShieldAlert } from 'lucide-react';
import { toast } from 'react-toastify';
import { PageContainer, PageHeader } from '../components/ui/LayoutPrimitives';
import api from '../services/api';

const evaluateWeatherRisk = (weather) => {
  if (!weather || weather.temp == null || weather.humidity == null) return null;
  const temp = Number(weather.temp);
  const humidity = Number(weather.humidity);
  const alerts = [];
  if (humidity >= 80 && temp >= 18 && temp <= 30) {
    alerts.push({
      level: 'High',
      title: 'Fungal Blight & Downy Mildew Window',
      detail: `Observed ${humidity}% humidity at ${temp}°C favors foliar fungal spread. Inspect lower leaves and avoid evening overhead irrigation.`,
    });
  }
  if (temp >= 34 && humidity <= 40) {
    alerts.push({
      level: 'Medium',
      title: 'Heat & Thrips/Mite Stress Advisory',
      detail: `Warm dry conditions (${temp}°C, ${humidity}% RH) increase moisture stress and sucking pest pressure.`,
    });
  }
  if (alerts.length === 0) {
    alerts.push({
      level: 'Low',
      title: 'Low Environmental Disease Pressure',
      detail: `Current readings (${temp}°C, ${humidity}% RH) are outside peak fungal blight thresholds.`,
    });
  }
  return alerts;
};

const CommunityHub = () => {
  const [articles, setArticles] = useState([]);
  const [posts, setPosts] = useState([]);
  const [outbreaks, setOutbreaks] = useState([]);
  const [weatherAlerts, setWeatherAlerts] = useState(null);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [cropTag, setCropTag] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [artRes, postRes, outRes, wRes] = await Promise.all([
        api.get('/cms/articles').catch(() => ({ data: [] })),
        api.get('/cms/community').catch(() => ({ data: [] })),
        api.get('/reports/regional-outbreaks').catch(() => ({ data: { regions: [] } })),
        api.get('/weather').catch(() => ({ data: null })),
      ]);
      setArticles(Array.isArray(artRes.data) ? artRes.data : []);
      setPosts(Array.isArray(postRes.data) ? postRes.data : []);
      setOutbreaks(Array.isArray(outRes.data?.regions) ? outRes.data.regions : []);
      setWeatherAlerts(evaluateWeatherRisk(wRes?.data));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setPosting(true);
    try {
      const res = await api.post('/cms/community', {
        title: title.trim(),
        content: content.trim(),
        crop_tag: cropTag.trim() || undefined,
      });
      setPosts((prev) => [res.data, ...prev]);
      setTitle('');
      setContent('');
      setCropTag('');
      toast.success('Discussion published to community!');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to publish post.');
    } finally {
      setPosting(false);
    }
  };

  const handleReply = async (postId) => {
    const msg = (replyDrafts[postId] || '').trim();
    if (!msg) return;
    try {
      const res = await api.post(`/cms/community/${postId}/replies`, { message: msg });
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, replies: [...(p.replies || []), res.data] } : p))
      );
      setReplyDrafts((prev) => ({ ...prev, [postId]: '' }));
      toast.success('Reply added.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to add reply.');
    }
  };

  return (
    <PageContainer maxWidth="max-w-6xl">
      <PageHeader
        title="Farmer Community & Disease Alerts"
        subtitle="Share field observations with growers and agronomists, view weather-linked disease risks, and track regional reports."
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881] border border-emerald-200 dark:border-emerald-800">
            <MessageSquare size={12} /> Community
          </span>
        }
      />

      {/* Weather-Linked Disease Risk Rules & Anonymized Regional Outbreaks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl p-5 space-y-3">
          <h2 className="text-base font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
            <AlertTriangle size={18} className="text-amber-600" /> Weather-Linked Disease Risk Advisories
          </h2>
          {!weatherAlerts ? (
            <p className="text-xs text-gray-500">Live weather unavailable right now — predictive advisories activate when location forecast data loads.</p>
          ) : (
            weatherAlerts.map((al, i) => (
              <div key={i} className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900 text-xs space-y-1">
                <div className="font-bold text-amber-900 dark:text-amber-200">[{al.level} Risk] {al.title}</div>
                <p className="text-gray-700 dark:text-gray-300">{al.detail}</p>
              </div>
            ))
          )}
        </div>

        <div className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl p-5 space-y-3">
          <h2 className="text-base font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
            <ShieldAlert size={18} className="text-[#096B50]" /> Regional Disease Activity (Privacy Masked)
          </h2>
          {outbreaks.length === 0 ? (
            <p className="text-xs text-gray-500">No anonymized regional clusters exceed privacy reporting thresholds yet.</p>
          ) : (
            <div className="space-y-2">
              {outbreaks.map((reg) => (
                <div key={reg.region} className="p-3 rounded-2xl bg-[#F7F9F4] dark:bg-[#0D1E18] border border-gray-200 dark:border-[#1E3B2F] text-xs flex justify-between items-center">
                  <div>
                    <div className="font-bold text-gray-900 dark:text-white">{reg.region}</div>
                    <div className="text-gray-500">{(reg.top_diseases || []).map((d) => `${d.disease} (${d.count})`).join(', ')}</div>
                  </div>
                  <span className="font-black text-[#096B50] dark:text-[#D3F881]">{reg.total_detections} scans</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Published Agronomy Guides */}
      {articles.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
            <BookOpen size={18} className="text-[#096B50]" /> Published Agronomy Guides
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {articles.map((art) => (
              <div key={art.id} className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-2xl p-4 space-y-1.5">
                <span className="text-xs font-bold uppercase px-2 py-0.5 rounded bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881]">
                  {art.article_type || 'Guide'}
                </span>
                <h3 className="font-bold text-gray-900 dark:text-white">{art.title}</h3>
                <p className="text-xs text-gray-600 dark:text-gray-300 line-clamp-3">{art.content}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Create Community Post + Discussions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleCreatePost} className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl p-5 space-y-3 h-fit">
          <h2 className="text-base font-extrabold text-gray-900 dark:text-white flex items-center gap-2">
            <PlusCircle size={18} className="text-[#096B50]" /> Ask the Community
          </h2>
          <input
            type="text"
            required
            placeholder="Discussion title (e.g. Early blight spray interval?)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-sm"
          />
          <input
            type="text"
            placeholder="Crop tag (optional, e.g. Tomato)"
            value={cropTag}
            onChange={(e) => setCropTag(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-sm"
          />
          <textarea
            rows={4}
            required
            placeholder="Describe field symptoms, growth stage, or local advice..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-sm resize-none"
          />
          <button
            type="submit"
            disabled={posting}
            className="w-full py-2.5 rounded-xl bg-[#096B50] text-white font-bold text-sm hover:bg-[#103D32] transition disabled:opacity-60"
          >
            {posting ? 'Publishing...' : 'Post Discussion'}
          </button>
        </form>

        <div className="lg:col-span-2 space-y-4">
          {loading ? (
            <div className="text-sm text-gray-500 p-6">Loading community discussions...</div>
          ) : posts.length === 0 ? (
            <div className="bg-white dark:bg-[#13261F] border border-dashed border-gray-300 dark:border-[#1E3B2F] rounded-3xl p-8 text-center text-sm text-gray-500">
              No community discussions posted yet. Start a thread using the form to share field observations or ask agronomists.
            </div>
          ) : (
            posts.map((post) => (
              <div key={post.id} className="bg-white dark:bg-[#13261F] border border-gray-200 dark:border-[#1E3B2F] rounded-3xl p-5 space-y-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <h3 className="font-extrabold text-gray-900 dark:text-white">{post.title}</h3>
                    <p className="text-xs text-gray-500">
                      {post.author_name} ({post.author_role}) {post.crop_tag ? `• ${post.crop_tag}` : ''}
                    </p>
                  </div>
                </div>
                <p className="text-sm text-gray-700 dark:text-gray-300">{post.content}</p>

                {(post.replies || []).length > 0 && (
                  <div className="space-y-2 pl-3 border-l-2 border-[#096B50]/30">
                    {post.replies.map((rep) => (
                      <div key={rep.id} className="text-xs bg-gray-50 dark:bg-[#0D1E18] p-2.5 rounded-xl">
                        <span className="font-bold text-gray-900 dark:text-white">{rep.author_name} ({rep.author_role}): </span>
                        <span className="text-gray-700 dark:text-gray-300">{rep.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <input
                    type="text"
                    value={replyDrafts[post.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                    placeholder="Write a helpful reply..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-[#1E3B2F] bg-gray-50 dark:bg-[#0D1E18] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleReply(post.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#096B50] text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Send size={12} /> Reply
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </PageContainer>
  );
};

export default CommunityHub;
