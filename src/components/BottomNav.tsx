import React from 'react';
import { Bell, CandlestickChart, ArrowLeftRight, Settings } from 'lucide-react';
import type { NavTab } from './Header.tsx';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  triggeredCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  triggeredCount,
}) => {
  const items: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'alarms', label: 'آلارم‌ها', icon: Bell },
    { id: 'chart', label: 'نمودار', icon: CandlestickChart },
    { id: 'exchanges', label: 'صرافی‌ها', icon: ArrowLeftRight },
    { id: 'settings', label: 'تنظیمات', icon: Settings },
  ];

  return (
    <nav
      aria-label="ناوبری موبایل"
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden border-t border-slate-200 dark:border-slate-800 bg-white/92 dark:bg-[#0B0E14]/92 backdrop-blur-md pb-safe"
    >
      <div className="grid grid-cols-4 h-16 items-center">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <div className="relative">
                <Icon className="h-[22px] w-[22px]" />
                {item.id === 'alarms' && triggeredCount > 0 && (
                  <span className="absolute -top-1 -left-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                    {triggeredCount > 9 ? '9+' : triggeredCount}
                  </span>
                )}
              </div>
              <span className="mt-1 text-[11px] font-medium whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
