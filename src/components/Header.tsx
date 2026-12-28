import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { getInstalledAppVersion } from '../lib/appUpdater.ts';

export type NavTab = 'alarms' | 'chart' | 'exchanges' | 'settings';

interface HeaderProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onCreateAlarm: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'alarms', label: 'آلارم‌ها' },
  { id: 'chart', label: 'نمودار' },
  { id: 'exchanges', label: 'صرافی‌ها' },
  { id: 'settings', label: 'تنظیمات' },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  onCreateAlarm,
}) => {
  const [appVersion, setAppVersion] = useState('1.1.0');

  useEffect(() => {
    getInstalledAppVersion()
      .then((info) => {
        if (info?.versionName) setAppVersion(info.versionName);
      })
      .catch(() => undefined);
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-[#F6F7F9]/90 dark:bg-[#0B0E14]/90 backdrop-blur-md pt-safe">
      <div className="mx-auto flex h-14 md:h-16 max-w-7xl items-center justify-between gap-4 md:gap-8 px-4 md:px-6">
        {/* Zone 1: Brand Emblem + Wordmark + Version */}
        <button
          type="button"
          onClick={() => onSelectTab('alarms')}
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src="/logo-mrtfg.png"
            alt="MrTFAG Alerts"
            className="h-9 w-9 md:h-10 md:w-10 shrink-0 rounded-full object-contain"
          />
          <span className="flex flex-col items-start text-left leading-tight" dir="ltr">
            <span className="text-base md:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
              MrTFAG Alerts
            </span>
            <span className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400">
              v{appVersion}
            </span>
          </span>
        </button>

        {/* Zone 2: Desktop single-line nav links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="ناوبری اصلی">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-slate-900 dark:text-slate-50'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[1px] h-[2px] rounded-full bg-blue-600 dark:bg-blue-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onCreateAlarm}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs md:text-sm font-medium text-white hover:bg-blue-500 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" />
            آلارم جدید
          </button>
        </div>
      </div>
    </header>
  );
};
