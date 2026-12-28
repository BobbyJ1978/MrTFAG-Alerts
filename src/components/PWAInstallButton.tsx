import React, { useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'full' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'full') {
      return (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          اپلیکیشن هم‌اکنون روی دستگاه شما نصب شده است و به‌صورت مستقل اجرا می‌شود.
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          نصب اپ
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-500 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
        >
          <Download className="h-4 w-4" />
          {isInstallable
            ? 'نصب مستقیم روی گوشی اندروید'
            : isIOS
              ? 'راهنمای نصب روی آیفون'
              : 'نصب اپلیکیشن روی صفحه اصلی گوشی'}
        </button>
      )}

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-6 shadow-2xl animate-sheet-up">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                نصب MrTFAG Alerts روی گوشی
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="بستن راهنما"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li className="flex items-start gap-2.5">
                  <Share2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                  <span>در مرورگر Safari دکمه اشتراک‌گذاری (Share) را لمس کنید.</span>
                </li>
                <li>۲. گزینه Add to Home Screen را انتخاب کنید.</li>
                <li>۳. در بالا سمت راست دکمه Add را بزنید تا آیکون اپلیکیشن روی صفحه اصلی قرار گیرد.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li>۱. این صفحه را با مرورگر Chrome در اندروید باز کنید.</li>
                <li>۲. منوی سه‌نقطه بالا سمت راست/چپ مرورگر را لمس کنید.</li>
                <li>۳. گزینه Add to Home screen یا Install app را انتخاب کنید.</li>
                <li className="pt-2 text-xs text-slate-500 dark:text-slate-400">
                  پس از نصب، MrTFAG Alerts بدون نوار مرورگر به‌صورت تمام‌صفحه اجرا می‌شود و می‌توانید اعلان‌ها را مستقیماً دریافت کنید.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-100 text-sm font-medium text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
};
