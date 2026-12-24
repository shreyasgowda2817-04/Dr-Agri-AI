import { useEffect, useState } from 'react';
import { getCategoryFallbackSvgUrl, isValidImageUrl } from '../../utils/productUtils';

const SafeProductImage = ({
  src,
  alt = 'Agricultural product',
  category = 'Product',
  className = '',
  loading = 'lazy',
}) => {
  const validInitial = isValidImageUrl(src) ? src.trim() : null;
  const fallbackSrc = getCategoryFallbackSvgUrl(category, alt);
  const [imgSrc, setImgSrc] = useState(validInitial || fallbackSrc);
  const [usedFallback, setUsedFallback] = useState(!validInitial);

  useEffect(() => {
    const nextValid = isValidImageUrl(src) ? src.trim() : null;
    setImgSrc(nextValid || fallbackSrc);
    setUsedFallback(!nextValid);
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (!usedFallback) {
      setUsedFallback(true);
      setImgSrc(fallbackSrc);
    }
  };

  return (
    <img
      src={imgSrc}
      alt={alt}
      loading={loading}
      onError={handleError}
      className={className}
      data-fallback={usedFallback ? 'true' : 'false'}
    />
  );
};

export default SafeProductImage;
