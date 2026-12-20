import { useState, useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Navigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileText, Plus, Edit3, Trash2, X, Image as ImageIcon,
  CheckCircle, Clock, Eye
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import ConfirmModal from '../components/ui/ConfirmModal';
import { AdminDataToolbar, AdminModuleError, AdminPagination, AdminSkeletonRows } from '../components/admin/AdminSharedUI';
import { parseAdminApiError, exportRowsToCsv } from '../utils/adminHelpers';

const ARTICLE_TYPES = ['News', 'Scheme', 'Guide', 'Blog'];
const REVIEW_STATUSES = [
  'Draft',
  'Agricultural verification',
  'Editorial review',
  'Approved',
  'Published',
  'Updated',
  'Archived',
];

const DEFAULT_FORM = {
  title: '',
  content: '',
  article_type: 'News',
  is_published: false,
  image_url: '',
  tags: '',
  slug: '',
  language: 'en',
  meta_title: '',
  meta_description: '',
  crop_name: '',
  alt_text: '',
  reviewer_name: '',
  reference_urls: '',
  review_status: 'Draft',
  indexing_status: 'noindex',
};

const CMS = () => {
  const { user } = useSelector((state) => state.auth);
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorInfo, setErrorInfo] = useState(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [pubFilter, setPubFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editingArticle, setEditingArticle] = useState(null);
  const [previewArticle, setPreviewArticle] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, id: null });

  const [form, setForm] = useState(DEFAULT_FORM);

  useEffect(() => {
    fetchArticles();
  }, []);

  const fetchArticles = async () => {
    setLoading(true);
    setErrorInfo(null);
    try {
      const res = await api.get('/cms/articles/all');
      setArticles(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setErrorInfo(parseAdminApiError(err, 'CMS articles'));
    } finally {
      setLoading(false);
    }
  };

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (typeFilter !== 'all' && a.article_type !== typeFilter) return false;
      if (pubFilter === 'published' && !a.is_published) return false;
      if (pubFilter === 'draft' && a.is_published) return false;
      if (!q) return true;
      return (
        String(a.title || '').toLowerCase().includes(q) ||
        String(a.article_type || '').toLowerCase().includes(q) ||
        (Array.isArray(a.tags) && a.tags.some((t) => String(t).toLowerCase().includes(q)))
      );
    });
  }, [articles, search, typeFilter, pubFilter]);

  const pagedArticles = useMemo(() => filteredArticles.slice((page - 1) * pageSize, page * pageSize), [filteredArticles, page, pageSize]);

  const openAddModal = () => {
    setEditingArticle(null);
    setForm(DEFAULT_FORM);
    setShowModal(true);
  };

  const openEditModal = (article) => {
    setEditingArticle(article);
    setForm({
      title: article.title || '',
      content: article.content || '',
      article_type: article.article_type || 'News',
      is_published: Boolean(article.is_published),
      image_url: article.image_url || '',
      tags: Array.isArray(article.tags) ? article.tags.join(', ') : '',
      slug: article.slug || '',
      language: article.language || 'en',
      meta_title: article.meta_title || '',
      meta_description: article.meta_description || '',
      crop_name: article.crop_name || '',
      alt_text: article.alt_text || '',
      reviewer_name: article.reviewer_name || '',
      reference_urls: Array.isArray(article.reference_urls) ? article.reference_urls.join(', ') : '',
      review_status: article.review_status || (article.is_published ? 'Published' : 'Draft'),
      indexing_status: article.indexing_status || (article.is_published ? 'index' : 'noindex'),
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
        reference_urls: String(form.reference_urls || '').split(',').map((u) => u.trim()).filter(Boolean),
      };

      if (editingArticle) {
        await api.put(`/cms/articles/${editingArticle.id}`, payload);
        toast.success('Article updated successfully');
      } else {
        await api.post('/cms/articles', payload);
        toast.success('Article saved successfully');
      }
      setShowModal(false);
      fetchArticles();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save article');
    } finally {
      setSaving(false);
    }
  };

  const performDelete = async () => {
    try {
      await api.delete(`/cms/articles/${confirmModal.id}`);
      toast.success('Article deleted');
      fetchArticles();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete article');
    }
  };

  const roleUpper = String(user?.role || '').toUpperCase();
  if (roleUpper !== 'ADMIN' && roleUpper !== 'SUPER_ADMIN') {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="space-y-4">
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal({ isOpen: false, id: null })}
        onConfirm={performDelete}
        title="Delete Article"
        message="Are you sure you want to permanently delete this article? This action cannot be undone."
        confirmText="Delete"
        isDanger={true}
      />

      {errorInfo && <AdminModuleError errorInfo={errorInfo} onRetry={fetchArticles} />}

      {/* Articles Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50 dark:bg-slate-900/50">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileText size={20} className="text-indigo-600" /> Content Management System ({filteredArticles.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Publish farming advisories, crop guides, news, and government policy bulletins.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus size={16} /> Write Article
          </button>
        </div>

        <AdminDataToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search articles by title or tag..."
          filters={[
            {
              key: 'type',
              label: 'Article category',
              value: typeFilter,
              onChange: (val) => {
                setTypeFilter(val);
                setPage(1);
              },
              options: [{ value: 'all', label: 'All Types' }, ...ARTICLE_TYPES.map((t) => ({ value: t, label: t }))],
            },
            {
              key: 'pub',
              label: 'Publication status',
              value: pubFilter,
              onChange: (val) => {
                setPubFilter(val);
                setPage(1);
              },
              options: [
                { value: 'all', label: 'All Statuses' },
                { value: 'published', label: 'Published' },
                { value: 'draft', label: 'Drafts' },
              ],
            },
          ]}
          onRefresh={fetchArticles}
          onExport={() => exportRowsToCsv('cms-articles', filteredArticles)}
          exportDisabled={filteredArticles.length === 0}
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 font-bold">
                <th className="px-6 py-4">Title</th>
                <th className="px-6 py-4">Type</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan="5" className="p-0">
                    <AdminSkeletonRows rows={4} />
                  </td>
                </tr>
              ) : errorInfo ? null : pagedArticles.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-14 text-center">
                    <FileText size={40} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
                    <p className="text-slate-500 dark:text-slate-400 font-medium text-sm">
                      No articles match your current filter.
                    </p>
                  </td>
                </tr>
              ) : (
                pagedArticles.map((article) => (
                  <tr key={article.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        {article.image_url ? (
                          <img src={article.image_url} alt={article.title} className="w-11 h-11 rounded-lg object-cover bg-slate-100 shrink-0" />
                        ) : (
                          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                            <ImageIcon size={18} />
                          </div>
                        )}
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white line-clamp-1">{article.title}</p>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {article.tags?.slice(0, 3).map((tag) => (
                              <span key={tag} className="text-xs uppercase font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2.5 py-1 rounded-md text-xs font-bold border border-indigo-100 dark:border-indigo-800">
                        {article.article_type}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {article.is_published ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 rounded-md text-xs font-bold border border-emerald-100 dark:border-emerald-800">
                          <CheckCircle size={13} /> Published
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2.5 py-1 rounded-md text-xs font-bold border border-amber-100 dark:border-amber-800">
                          <Clock size={13} /> Draft
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-xs font-medium text-slate-600 dark:text-slate-400">
                      {article.created_at ? new Date(article.created_at).toLocaleDateString() : ''}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewArticle(article)}
                          className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg transition cursor-pointer"
                          title="Preview Article"
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(article)}
                          className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg transition cursor-pointer"
                          title="Edit Article"
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmModal({ isOpen: true, id: article.id })}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                          title="Delete Article"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <AdminPagination
          page={page}
          pageSize={pageSize}
          totalItems={filteredArticles.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Article Preview Modal */}
      {previewArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase text-indigo-600">{previewArticle.article_type}</span>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{previewArticle.title}</h3>
              </div>
              <button type="button" onClick={() => setPreviewArticle(null)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
                <X size={18} />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
              {previewArticle.image_url && (
                <img src={previewArticle.image_url} alt={previewArticle.title} className="w-full max-h-60 object-cover rounded-2xl" />
              )}
              <p>{previewArticle.content}</p>
            </div>
          </div>
        </div>
      )}

      {/* Editor Modal */}
      <AnimatePresence>
        {showModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setShowModal(false)} />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="text-indigo-600" /> {editingArticle ? 'Edit Article' : 'Write New Article'}
                </h3>
                <button type="button" onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-5 overflow-y-auto space-y-4">
                <div>
                  <label className="block text-xs font-bold mb-1">Headline Title</label>
                  <input
                    required
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="e.g., New Solar Pump Subsidy Available"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold mb-1">Article Type</label>
                    <select
                      required
                      value={form.article_type}
                      onChange={(e) => setForm({ ...form, article_type: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
                    >
                      {ARTICLE_TYPES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Cover Image URL (Optional)</label>
                    <input
                      type="url"
                      value={form.image_url}
                      onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                      placeholder="https://..."
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">Content (Markdown Supported)</label>
                  <textarea
                    required
                    rows={8}
                    value={form.content}
                    onChange={(e) => setForm({ ...form, content: e.target.value })}
                    placeholder="Write article content..."
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-xs leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                  <div>
                    <label className="block text-xs font-bold mb-1">Tags (comma separated)</label>
                    <input
                      type="text"
                      value={form.tags}
                      onChange={(e) => setForm({ ...form, tags: e.target.value })}
                      placeholder="e.g. subsidy, solar, 2026"
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-3 cursor-pointer p-3.5 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 mt-4 md:mt-0">
                    <input
                      type="checkbox"
                      checked={form.is_published}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          is_published: e.target.checked,
                          review_status: e.target.checked && form.review_status === 'Draft' ? 'Published' : form.review_status,
                          indexing_status: e.target.checked ? 'index' : 'noindex',
                        })
                      }
                      className="w-4 h-4 rounded text-emerald-600"
                    />
                    <div>
                      <span className="block text-xs font-bold text-slate-900 dark:text-white">Publish Immediately</span>
                      <span className="block text-xs text-slate-500">Unchecked saves as a private draft (noindex)</span>
                    </div>
                  </label>
                </div>

                {/* SEO & Agricultural Editorial Metadata */}
                <details className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
                  <summary className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-300 cursor-pointer">
                    SEO Metadata &amp; Editorial Review Status
                  </summary>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                    <div>
                      <label className="block text-xs font-bold mb-1">URL Slug</label>
                      <input
                        type="text"
                        value={form.slug}
                        onChange={(e) => setForm({ ...form, slug: e.target.value })}
                        placeholder="tomato-early-blight"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Language</label>
                      <select
                        value={form.language}
                        onChange={(e) => setForm({ ...form, language: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      >
                        <option value="en">English (en)</option>
                        <option value="kn">Kannada (kn)</option>
                        <option value="hi">Hindi (hi)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Review Workflow Stage</label>
                      <select
                        value={form.review_status}
                        onChange={(e) => setForm({ ...form, review_status: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      >
                        {REVIEW_STATUSES.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">SEO Meta Title</label>
                      <input
                        type="text"
                        value={form.meta_title}
                        onChange={(e) => setForm({ ...form, meta_title: e.target.value })}
                        placeholder="Optional custom search title"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Crop / Topic Focus</label>
                      <input
                        type="text"
                        value={form.crop_name}
                        onChange={(e) => setForm({ ...form, crop_name: e.target.value })}
                        placeholder="e.g., Tomato, Ragi, Arecanut"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">SEO Meta Description</label>
                    <textarea
                      rows={2}
                      value={form.meta_description}
                      onChange={(e) => setForm({ ...form, meta_description: e.target.value })}
                      placeholder="140–160 char farmer-friendly search summary"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">Reviewer Name (if reviewed)</label>
                      <input
                        type="text"
                        value={form.reviewer_name}
                        onChange={(e) => setForm({ ...form, reviewer_name: e.target.value })}
                        placeholder="Agronomist name or KVK"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Image Alt Text</label>
                      <input
                        type="text"
                        value={form.alt_text}
                        onChange={(e) => setForm({ ...form, alt_text: e.target.value })}
                        placeholder="Descriptive leaf symptom alt"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Search Indexing</label>
                      <select
                        value={form.indexing_status}
                        onChange={(e) => setForm({ ...form, indexing_status: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                      >
                        <option value="noindex">Noindex (Draft / Unverified)</option>
                        <option value="index">Index (Verified Public)</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Authoritative Reference URLs (comma separated)</label>
                    <input
                      type="text"
                      value={form.reference_urls}
                      onChange={(e) => setForm({ ...form, reference_urls: e.target.value })}
                      placeholder="https://www.iihr.res.in, https://uasbangalore.edu.in"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                    />
                  </div>
                </details>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex gap-3">
                  <button type="button" onClick={() => setShowModal(false)} className="px-5 py-2.5 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 disabled:opacity-60">
                    {saving ? 'Saving...' : editingArticle ? 'Update Article' : 'Save Article'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default CMS;
