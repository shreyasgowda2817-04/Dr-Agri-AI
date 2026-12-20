import React from 'react';
import { motion } from 'framer-motion';
import { HeartPulse, Clock, Calendar, Flame, Sprout } from 'lucide-react';

const RecoveryPlan = ({ result }) => {
  const recoveryPlan = result?.recovery_plan;
  if (!recoveryPlan || result?.is_uncertain) return null;

  const stages = [
    { id: 'immediate', label: 'Today (0–48 hrs)', icon: Flame, color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300', items: recoveryPlan.immediate_actions || [] },
    { id: 'next3', label: 'Next 3 Days', icon: Clock, color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300', items: recoveryPlan.next_3_days || [] },
    { id: 'next7', label: 'Next 7 Days', icon: Calendar, color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/40 dark:text-blue-300', items: recoveryPlan.next_7_days || [] },
    { id: 'monitoring', label: 'Check Again (Day 7–14)', icon: Sprout, color: 'text-[#047857] bg-emerald-50 dark:bg-emerald-950/40 dark:text-[#D3F881]', items: recoveryPlan.follow_up_monitoring || [] },
  ].filter((s) => s.items.length > 0);

  if (stages.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white dark:bg-[#13261F] rounded-2xl p-5 sm:p-6 shadow-xs border border-gray-200/80 dark:border-[#1E3B2F]"
    >
      <div className="flex items-center gap-2.5 mb-4">
        <div className="w-9 h-9 rounded-xl bg-[#047857]/10 text-[#047857] dark:text-[#D3F881] flex items-center justify-center">
          <HeartPulse size={18} />
        </div>
        <div>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">Step-by-Step Care Plan</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">Practical steps to help your crop recover.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {stages.map((stage) => {
          const Icon = stage.icon;
          return (
            <div key={stage.id} className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0D1A15] border border-gray-200/70 dark:border-[#1E3B2F]">
              <div className="flex items-center gap-2 mb-2.5">
                <span className={`p-1.5 rounded-lg ${stage.color}`}>
                  <Icon size={14} />
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-800 dark:text-gray-200">
                  {stage.label}
                </h4>
              </div>
              <ul className="space-y-1.5 text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
                {stage.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="font-bold text-[#047857] dark:text-[#D3F881]">{idx + 1}.</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
};

export default RecoveryPlan;
