import { useTranslation } from "react-i18next";
import { motion } from 'framer-motion';
import { ShoppingBag, ChevronRight, ShoppingCart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { toast } from 'react-toastify';
import { addItem, openCart } from '../../store/slices/cartSlice';

const RecommendedProducts = ({ result }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const confidenceVal = Number(result?.confidence_score ?? result?.diagnosis?.confidence ?? 0);
  const statusLower = String(result?.diagnostic_status || '').toLowerCase();
  const isUncertain = Boolean(
    result?.is_uncertain ||
    result?.is_validated_severity === false ||
    statusLower === 'needs_retake' ||
    statusLower === 'unavailable' ||
    confidenceVal < 55
  );

  const products = result?.recommended_products || [];

  // Strict uncertainty guardrail (Section 05A): withhold product purchase prompts when diagnosis is uncertain
  if (isUncertain || products.length === 0) return null;

  const handleAddToCart = (product) => {
    const cartPayload = {
      id: product.id || product._id || `prod_${product.name}`,
      name: product.name,
      price: Number(product.price || 0),
      image_url: product.image_url,
      dosage_per_acre: product.dosage_per_acre,
      quantity: 1,
    };
    dispatch(addItem(cartPayload));
    dispatch(openCart());
    toast.success(`${product.name} added to cart`);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.4 }}
      className="bg-white dark:bg-[#13261F] rounded-3xl p-6 shadow-sm border border-gray-200/70 dark:border-[#1E3B2F] mt-6"
    >
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-xl font-black text-gray-900 dark:text-white tracking-tight flex items-center gap-2">
          <ShoppingBag className="text-[#096B50] dark:text-[#D3F881]" size={24} />
          {t("recommended_products") || "Recommended Products"}
        </h3>
        <button
          type="button"
          onClick={() => navigate('/marketplace')}
          className="text-sm font-bold text-[#096B50] dark:text-[#D3F881] hover:underline flex items-center gap-1"
        >
          {t("view_all") || "View All"} <ChevronRight size={16} />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {products.map((product, idx) => (
          <div
            key={product.id || product._id || idx}
            className="border border-gray-200/70 dark:border-[#1E3B2F] rounded-2xl p-4 hover:border-[#096B50] hover:shadow-md transition bg-[#F7F9F4] dark:bg-[#0D1A15] flex flex-col justify-between"
          >
            <div>
              {product.image_url ? (
                <img src={product.image_url} alt={product.name} className="w-full h-32 object-contain mb-3 rounded-lg bg-white" />
              ) : (
                <div className="w-full h-32 bg-white dark:bg-[#13261F] rounded-lg mb-3 flex items-center justify-center">
                  <ShoppingBag className="text-gray-300" size={32} />
                </div>
              )}
              <h4 className="font-bold text-gray-900 dark:text-white text-sm mb-1 line-clamp-2">{product.name}</h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                Dosage: {product.dosage_per_acre || "Follow label instructions"}
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 mt-3">
              <span className="font-black text-[#096B50] dark:text-[#D3F881]">₹{product.price}</span>
              <button
                type="button"
                onClick={() => handleAddToCart(product)}
                className="inline-flex items-center gap-1.5 bg-[#096B50] text-white text-xs font-bold px-3 py-2 rounded-xl hover:bg-[#103D32] transition"
              >
                <ShoppingCart size={13} />
                Add to Cart
              </button>
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
};

export default RecommendedProducts;
