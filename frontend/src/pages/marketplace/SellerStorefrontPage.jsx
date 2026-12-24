import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { ArrowLeft, MapPin, ShieldCheck, Star, Store } from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { addItem, openCart } from '../../store/slices/cartSlice';
import ProductCard from '../../components/marketplace/ProductCard';

const SellerStorefrontPage = () => {
  const { sellerId } = useParams();
  const dispatch = useDispatch();
  const [storefront, setStorefront] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStorefront = useCallback(async () => {
    if (!sellerId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/marketplace/sellers/${sellerId}`);
      setStorefront(res.data);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Seller storefront not found.');
    } finally {
      setLoading(false);
    }
  }, [sellerId]);

  useEffect(() => {
    loadStorefront();
  }, [loadStorefront]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8 space-y-4 animate-pulse">
        <div className="h-32 bg-slate-200 dark:bg-slate-800 rounded-3xl" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-64 bg-slate-200 dark:bg-slate-800 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !storefront) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-lg font-bold text-slate-800 dark:text-white">{error}</p>
        <Link to="/marketplace" className="text-[#047857] font-bold inline-flex items-center gap-1">
          <ArrowLeft size={16} /> Back to Marketplace
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      <Link to="/marketplace" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-[#047857]">
        <ArrowLeft size={15} /> Back to Marketplace
      </Link>

      <div className="bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] p-6 sm:p-8 flex flex-col sm:flex-row justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#047857] dark:text-[#D3F881]">
              <Store size={24} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {storefront.business_name}
                {storefront.is_verified && <ShieldCheck size={20} className="text-[#047857]" />}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">{storefront.description}</p>
            </div>
          </div>
          {(storefront.district || storefront.state) && (
            <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
              <MapPin size={13} /> {[storefront.district, storefront.state].filter(Boolean).join(', ')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-6 shrink-0">
          <div className="text-center">
            <div className="flex items-center justify-center gap-1 font-extrabold text-xl text-slate-900 dark:text-white">
              <Star size={18} className="text-amber-400 fill-amber-400" />
              <span>{storefront.average_rating > 0 ? storefront.average_rating.toFixed(1) : 'New'}</span>
            </div>
            <span className="text-xs text-slate-500">Catalog Rating</span>
          </div>
          <div className="text-center">
            <div className="font-extrabold text-xl text-slate-900 dark:text-white">{storefront.product_count}</div>
            <span className="text-xs text-slate-500">Approved Products</span>
          </div>
        </div>
      </div>

      {storefront.products.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#11261E] rounded-3xl border border-slate-200 dark:border-[#1E3B2F] text-slate-500">
          No active catalog listings published by this seller yet.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
          {storefront.products.map((prod) => (
            <ProductCard
              key={prod.id}
              item={prod}
              onAddToCart={(it) => {
                dispatch(addItem({ ...it, quantity: 1 }));
                dispatch(openCart());
                toast.success(`${it.name} added to cart`);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default SellerStorefrontPage;
