import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

/**
 * Accessible HTML5 breadcrumb trail paired visually with Schema.org BreadcrumbList data.
 */
const Breadcrumbs = ({ items = [], className = '' }) => {
  if (!Array.isArray(items) || items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className={`flex flex-wrap items-center gap-1.5 text-xs sm:text-sm text-[#4A6B5D] dark:text-[#A7F3D0]/80 ${className}`}>
      <ol className="flex flex-wrap items-center gap-1.5 list-none p-0 m-0">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.url || item.name}-${idx}`} className="inline-flex items-center gap-1.5">
              {idx > 0 && <ChevronRight size={14} className="text-[#096B50]/60 dark:text-[#D3F881]/50 shrink-0" aria-hidden="true" />}
              {isLast || !item.url ? (
                <span aria-current="page" className="font-bold text-[#103D32] dark:text-[#D3F881]">
                  {item.name}
                </span>
              ) : (
                <Link
                  to={item.url}
                  className="hover:text-[#096B50] dark:hover:text-[#D3F881] hover:underline font-medium transition-colors"
                >
                  {item.name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export default Breadcrumbs;
