import { isCapacitorNative, previewNativeAlarmSound } from './nativeBridge.ts';
import type { AlertSoundId } from '../types.ts';

export const ALERT_SOUNDS: Array<{ id: AlertSoundId; label: string; desc: string }> = [
  { id: 'chime', label: 'زنگ شفاف', desc: 'مناسب برای هشدارهای مهم روزانه' },
  { id: 'digital', label: 'بوق دیجیتال', desc: 'تکرار سریع شبیه آلارم تریدینگ' },
  { id: 'ascending', label: 'ملودی صعودی', desc: 'سه‌نت ملایم و واضح' },
  { id: 'pulse', label: 'پالس فوری', desc: 'هشدار کوتاه و متمرکز' },
];

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

export function unlockAudio(): void {
  getAudioContext();
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playAlertSound(soundId: AlertSoundId = 'chime'): void {
  if (isCapacitorNative()) {
    previewNativeAlarmSound(soundId)
      .then((ok) => {
        if (!ok) playWebAudioTone(soundId);
      })
      .catch(() => playWebAudioTone(soundId));
    return;
  }
  playWebAudioTone(soundId);
}

function playWebAudioTone(soundId: AlertSoundId = 'chime'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (soundId) {
    case 'chime':
      playTone(ctx, 880, 0, 0.28, 'sine', 0.25);
      playTone(ctx, 1318.5, 0.14, 0.42, 'sine', 0.22);
      playTone(ctx, 1760, 0.28, 0.55, 'triangle', 0.12);
      break;
    case 'digital':
      playTone(ctx, 1046, 0, 0.1, 'square', 0.12);
      playTone(ctx, 1046, 0.15, 0.1, 'square', 0.12);
      playTone(ctx, 1396, 0.3, 0.22, 'square', 0.14);
      break;
    case 'ascending':
      playTone(ctx, 523.25, 0, 0.2, 'triangle', 0.22);
      playTone(ctx, 659.25, 0.16, 0.2, 'triangle', 0.22);
      playTone(ctx, 783.99, 0.32, 0.22, 'triangle', 0.22);
      playTone(ctx, 1046.5, 0.48, 0.45, 'sine', 0.22);
      break;
    case 'pulse':
      playTone(ctx, 740, 0, 0.16, 'sine', 0.26);
      playTone(ctx, 987.77, 0.22, 0.18, 'sine', 0.26);
      playTone(ctx, 740, 0.46, 0.16, 'sine', 0.26);
      playTone(ctx, 987.77, 0.68, 0.28, 'sine', 0.26);
      break;
  }
}

export function triggerVibration(enabled: boolean): void {
  if (!enabled || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([220, 100, 220, 100, 320]);
  }
}
