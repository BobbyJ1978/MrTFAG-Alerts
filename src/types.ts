export type BuiltInExchangeId =
  | 'toobit'
  | 'bitunix'
  | 'lbank'
  | 'tabdeal'
  | 'nobitex'
  | 'bit24';

export type ExchangeKind = BuiltInExchangeId | 'custom';

export interface CustomExchangeMapping {
  tickerUrl: string;
  klineUrl?: string;
  listPath?: string; // e.g. "data" or "result.items" or "" for root array
  symbolKey?: string; // e.g. "symbol"
  priceKey?: string; // e.g. "lastPrice" or "ticker.latest"
  changeKey?: string; // e.g. "priceChangePercent"
  baseAssetKey?: string;
  quoteAssetKey?: string;
}

export interface ExchangeConfig {
  id: string;
  name: string;
  englishName: string;
  kind: ExchangeKind;
  isBuiltIn: boolean;
  enabled: boolean;
  baseUrl: string;
  apiHeaderName?: string;
  apiHeaderValue?: string;
  marketType?: 'spot' | 'futures';
  custom?: CustomExchangeMapping;
  lastTestedAt?: number;
  lastLatencyMs?: number;
  lastStatus?: 'ok' | 'error';
  lastError?: string;
  lastMarketCount?: number;
}

export interface MarketTicker {
  exchangeId: string;
  symbol: string;
  displaySymbol: string;
  baseAsset: string;
  quoteAsset: string;
  price: number;
  change24h: number | null;
  high24h?: number | null;
  low24h?: number | null;
  volume24h?: number | null;
  updatedAt: number;
}

export interface Candle {
  time: number; // unix ms (candle open time)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';

export type AlarmType =
  | 'price'
  | 'percent'
  | 'trendline'
  | 'indicator'
  | 'volume'
  | 'combo';

export type AlarmDirection = 'above' | 'below' | 'cross';

export type IndicatorKind =
  | 'ema'
  | 'sma'
  | 'ma_cross'
  | 'rsi'
  | 'macd'
  | 'bbands';

export interface TrendlinePoint {
  time: number; // unix ms
  price: number;
}

export interface IndicatorParams {
  period?: number; // for EMA, SMA, RSI, BBands
  fastPeriod?: number; // for MA Cross, MACD
  slowPeriod?: number; // for MA Cross, MACD
  signalPeriod?: number; // for MACD
  stdDev?: number; // for BBands
  level?: number; // for RSI threshold (e.g. 30, 70)
  band?: 'upper' | 'lower' | 'middle'; // for BBands
  maType?: 'ema' | 'sma'; // for MA Cross
}

export type VolumeCandleFilter = 'any' | 'bullish' | 'bearish';

export interface VolumeSpikeParams {
  lookback: number; // e.g. 20 candles average
  multiplier: number; // e.g. 2.5x average volume
  candleFilter: VolumeCandleFilter;
}

export type ComboLogic = 'AND' | 'OR';

export interface SubCondition {
  id: string;
  type: 'price' | 'percent' | 'trendline' | 'indicator' | 'volume';
  direction: AlarmDirection;
  candleClose: boolean;
  targetPrice?: number;
  percentMode?: 'from_reference' | 'ticker_24h';
  referencePrice?: number;
  percentChange?: number;
  p1?: TrendlinePoint;
  p2?: TrendlinePoint;
  indicator?: IndicatorKind;
  indicatorParams?: IndicatorParams;
  volumeParams?: VolumeSpikeParams;
}

export interface Alarm {
  id: string;
  exchangeId: string;
  exchangeName: string;
  symbol: string;
  displaySymbol: string;
  quoteAsset: string;
  type: AlarmType;
  direction: AlarmDirection;
  candleClose: boolean;
  timeframe: Timeframe;

  // Price alarm
  targetPrice?: number;

  // Percent alarm
  percentMode?: 'from_reference' | 'ticker_24h';
  referencePrice?: number;
  percentChange?: number; // positive number, direction sets up/down/both

  // Trendline alarm
  p1?: TrendlinePoint;
  p2?: TrendlinePoint;

  // Indicator alarm
  indicator?: IndicatorKind;
  indicatorParams?: IndicatorParams;

  // Volume spike alarm
  volumeParams?: VolumeSpikeParams;

  // Multi-condition combo alarm
  comboLogic?: ComboLogic;
  conditions?: SubCondition[];

  // Behavior & metadata
  enabled: boolean;
  triggered: boolean;
  triggeredAt?: number;
  triggeredPrice?: number;
  triggeredMessage?: string;
  repeat: boolean;
  cooldownMinutes: number;
  note?: string;
  sound?: AlertSoundId;
  snoozedUntil?: number;
  createdAt: number;
  updatedAt: number;

  // Live snapshot
  lastPrice?: number;
  lastCheckedAt?: number;
  lastTargetValue?: number;
  lastIndicatorValue?: number;
  lastError?: string;
}

export interface AlertEvent {
  id: string;
  alarmId: string;
  exchangeName: string;
  symbol: string;
  displaySymbol: string;
  type: AlarmType;
  price: number;
  message: string;
  note?: string;
  timestamp: number;
  source?: 'client' | 'server';
}

export type AlertSoundId = 'chime' | 'digital' | 'ascending' | 'pulse';

export interface TelegramSettings {
  enabled: boolean;
  botToken: string;
  chatId: string;
}

export interface MessengerBotSettings {
  enabled: boolean;
  botToken: string;
  chatId: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  soundEnabled: boolean;
  soundId: AlertSoundId;
  vibrationEnabled: boolean;
  notificationsEnabled: boolean;
  pollIntervalSec: number;
  persianDigits: boolean;
  serverMonitorEnabled: boolean;
  nativeForegroundEnabled: boolean;
  webPushEnabled: boolean;
  termuxNativeEnabled: boolean;
  telegram: TelegramSettings;
  bale: MessengerBotSettings;
  rubika: MessengerBotSettings;
}

export interface AlarmEvaluationResult {
  alarmId: string;
  price: number | null;
  change24h: number | null;
  targetValue: number | null;
  indicatorValue: number | null;
  triggered: boolean;
  message: string;
  error?: string;
  checkedAt: number;
}

export interface ServerMonitorStatus {
  running: boolean;
  syncedAlarmCount: number;
  lastCycleAt: number | null;
  pushSubscriberCount: number;
  telegramConfigured: boolean;
  baleConfigured: boolean;
  rubikaConfigured: boolean;
  pendingEventCount: number;
  termuxAvailable: boolean;
  persistedAt: number | null;
}
