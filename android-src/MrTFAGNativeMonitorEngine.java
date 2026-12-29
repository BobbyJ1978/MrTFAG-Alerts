package com.mrtfag.alerts;

import android.content.Context;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.DecimalFormat;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

public final class MrTFAGNativeMonitorEngine {
    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);
    private static final int CONNECT_TIMEOUT_MS = 8500;
    private static final int READ_TIMEOUT_MS = 8500;
    private static final int MAX_RESPONSE_BYTES = 12 * 1024 * 1024;

    private static final class TickerQuote {
        final double price;
        final Double change24h;
        TickerQuote(double price, Double change24h) {
            this.price = price;
            this.change24h = change24h;
        }
    }

    private MrTFAGNativeMonitorEngine() {}

    public static void runCycle(Context ctx) {
        if (!RUNNING.compareAndSet(false, true)) return;
        try {
            runCycleInternal(ctx.getApplicationContext());
        } catch (Exception e) {
            MrTFAGAlarmStore.setLastCycleInfo(
                ctx,
                System.currentTimeMillis(),
                e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()
            );
        } finally {
            RUNNING.set(false);
        }
    }

    private static void runCycleInternal(Context appCtx) {
        JSONObject cfg = MrTFAGAlarmStore.loadMonitorConfig(appCtx);
        if (cfg == null || !cfg.optBoolean("enabled", true)) return;

        JSONArray alarms = cfg.optJSONArray("alarms");
        JSONArray exchanges = cfg.optJSONArray("exchanges");
        if (alarms == null || alarms.length() == 0 || exchanges == null) return;

        long now = System.currentTimeMillis();
        Map<String, JSONObject> exchangeById = new HashMap<>();
        for (int i = 0; i < exchanges.length(); i++) {
            JSONObject ex = exchanges.optJSONObject(i);
            if (ex != null && !ex.optString("id").isEmpty()) {
                exchangeById.put(ex.optString("id"), ex);
            }
        }

        // Collect exchanges needed by enabled alarms that native engine can evaluate
        Set<String> neededExchangeIds = new HashSet<>();
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (!isNativelyEvaluatable(a, now)) continue;
            neededExchangeIds.add(a.optString("exchangeId"));
        }

        if (neededExchangeIds.isEmpty()) {
            MrTFAGAlarmStore.setLastCycleInfo(appCtx, now, "");
            return;
        }

        Map<String, Map<String, TickerQuote>> quotesByEx = new HashMap<>();
        String firstErr = "";

        for (String exId : neededExchangeIds) {
            JSONObject ex = exchangeById.get(exId);
            if (ex == null) continue;
            try {
                Map<String, TickerQuote> map = fetchTickersForExchange(ex);
                quotesByEx.put(exId, map);
            } catch (Exception e) {
                if (firstErr.isEmpty()) {
                    firstErr = ex.optString("name", exId) + ": "
                        + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                }
            }
        }

        JSONObject lastPrices = MrTFAGAlarmStore.loadLastPrices(appCtx);
        boolean lastPricesDirty = false;
        boolean playSoundSetting = cfg.optBoolean("soundEnabled", true);
        boolean vibrateSetting = cfg.optBoolean("vibrationEnabled", true);
        boolean notifSetting = cfg.optBoolean("notificationsEnabled", true);
        String defaultSoundId = cfg.optString("soundId", "chime");
        JSONObject telegram = cfg.optJSONObject("telegram");
        JSONObject bale = cfg.optJSONObject("bale");
        JSONObject rubika = cfg.optJSONObject("rubika");

        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (!isNativelyEvaluatable(a, now)) continue;

            String alarmId = a.optString("id");
            String exId = a.optString("exchangeId");
            String symbol = a.optString("symbol");
            Map<String, TickerQuote> exMap = quotesByEx.get(exId);
            if (exMap == null) continue;

            TickerQuote quote = findQuote(exMap, symbol);
            if (quote == null || quote.price <= 0) continue;

            Double prevPrice = null;
            if (lastPrices.has(alarmId) && !lastPrices.isNull(alarmId)) {
                double p = lastPrices.optDouble(alarmId, Double.NaN);
                if (!Double.isNaN(p) && p > 0) prevPrice = p;
            } else if (a.has("lastPrice") && !a.isNull("lastPrice")) {
                double p = a.optDouble("lastPrice", Double.NaN);
                if (!Double.isNaN(p) && p > 0) prevPrice = p;
            }

            String triggeredMsg = evaluateAlarm(a, quote, prevPrice, now);

            try {
                lastPrices.put(alarmId, quote.price);
                lastPricesDirty = true;
            } catch (Exception ignored) {
            }

            if (triggeredMsg == null) continue;

            String displaySymbol = a.optString("displaySymbol", symbol);
            String exchangeName = a.optString("exchangeName", "");
            String note = a.optString("note", "");
            String soundId = a.optString("sound", "");
            if (soundId.isEmpty()) soundId = defaultSoundId;

            String fullMsg = triggeredMsg + " — قیمت: " + formatPrice(quote.price);
            String title = "هشدار " + displaySymbol + (exchangeName.isEmpty() ? "" : " — " + exchangeName);
            String body = note.isEmpty() ? fullMsg : (fullMsg + " | " + note);

            MrTFAGAlarmStore.markAlarmTriggered(appCtx, alarmId, quote.price, triggeredMsg, now, true);

            try {
                JSONObject ev = new JSONObject();
                ev.put("kind", "alert");
                ev.put("id", "nat_" + now + "_" + i);
                ev.put("alarmId", alarmId);
                ev.put("exchangeName", exchangeName);
                ev.put("symbol", symbol);
                ev.put("displaySymbol", displaySymbol);
                ev.put("type", a.optString("type", "price"));
                ev.put("price", quote.price);
                ev.put("message", fullMsg);
                if (!note.isEmpty()) ev.put("note", note);
                ev.put("timestamp", now);
                ev.put("source", "server");
                MrTFAGAlarmStore.enqueueEvent(appCtx, ev);
            } catch (Exception ignored) {
            }

            if (notifSetting || playSoundSetting || vibrateSetting) {
                MrTFAGAlarmStore.postAlarmNotificationAndRing(
                    appCtx,
                    alarmId,
                    title,
                    body,
                    exchangeName,
                    displaySymbol,
                    note,
                    "alarm-" + alarmId,
                    soundId,
                    vibrateSetting,
                    playSoundSetting,
                    true,
                    false
                );
            }

            MrTFAGNativePlugin.dispatchNativeAlarmEvent();

            // Send Telegram / Bale / Rubika directly from background service
            String botText = title + "\n" + body;
            sendTelegramIfConfigured(telegram, botText);
            sendBaleIfConfigured(bale, botText);
            sendRubikaIfConfigured(rubika, botText);
        }

        if (lastPricesDirty) {
            MrTFAGAlarmStore.saveLastPrices(appCtx, lastPrices);
        }
        MrTFAGAlarmStore.setLastCycleInfo(appCtx, now, firstErr);
    }

    private static boolean isNativelyEvaluatable(JSONObject a, long now) {
        if (a == null) return false;
        if (!a.optBoolean("enabled", false)) return false;

        String type = a.optString("type", "");
        boolean candleClose = a.optBoolean("candleClose", false);
        if ("price".equals(type) && candleClose) return false;
        if ("trendline".equals(type) && candleClose) return false;
        if (!"price".equals(type) && !"percent".equals(type) && !"trendline".equals(type)) {
            return false;
        }

        long snoozedUntil = a.optLong("snoozedUntil", 0L);
        if (snoozedUntil > now) return false;

        boolean triggered = a.optBoolean("triggered", false);
        boolean repeat = a.optBoolean("repeat", false);
        long triggeredAt = a.optLong("triggeredAt", 0L);
        if (triggered) {
            if (!repeat) return false;
            int cooldownMin = Math.max(1, a.optInt("cooldownMinutes", 5));
            if (triggeredAt > 0 && now - triggeredAt < cooldownMin * 60_000L) {
                return false;
            }
        }
        return true;
    }

    private static String evaluateAlarm(JSONObject a, TickerQuote quote, Double prevPrice, long now) {
        String type = a.optString("type", "");
        String dir = a.optString("direction", "above");
        double live = quote.price;

        if ("price".equals(type)) {
            double target = a.optDouble("targetPrice", 0.0);
            if (!(target > 0)) return null;
            boolean hit = false;
            if ("above".equals(dir)) {
                hit = live >= target && (prevPrice == null || prevPrice < target);
            } else if ("below".equals(dir)) {
                hit = live <= target && (prevPrice == null || prevPrice > target);
            } else {
                hit = prevPrice != null && ((prevPrice < target && live >= target) || (prevPrice > target && live <= target));
            }
            return hit ? ("رسیدن قیمت به هدف " + formatPrice(target)) : null;
        }

        if ("percent".equals(type)) {
            double pct = Math.abs(a.optDouble("percentChange", 0.0));
            if (!(pct > 0)) return null;
            String mode = a.optString("percentMode", "from_reference");
            if ("ticker_24h".equals(mode)) {
                if (quote.change24h == null) return null;
                double c24 = quote.change24h;
                boolean hit = "above".equals(dir)
                    ? c24 >= pct
                    : ("below".equals(dir) ? c24 <= -pct : Math.abs(c24) >= pct);
                return hit ? String.format(Locale.US, "تغییر ۲۴ ساعته به %.2f%% رسید", c24) : null;
            }
            double ref = a.optDouble("referencePrice", 0.0);
            if (!(ref > 0)) return null;
            double upTarget = ref * (1.0 + pct / 100.0);
            double downTarget = ref * (1.0 - pct / 100.0);
            boolean hitUp = live >= upTarget;
            boolean hitDown = live <= downTarget;
            boolean hit = "above".equals(dir) ? hitUp : ("below".equals(dir) ? hitDown : (hitUp || hitDown));
            if (!hit) return null;
            double hitTarget = hitDown ? downTarget : upTarget;
            return "تغییر " + formatCompact(pct) + "% از مبنا محقق شد (هدف " + formatPrice(hitTarget) + ")";
        }

        if ("trendline".equals(type)) {
            JSONObject p1 = a.optJSONObject("p1");
            JSONObject p2 = a.optJSONObject("p2");
            if (p1 == null || p2 == null) return null;
            double t1 = p1.optDouble("time", 0.0);
            double pr1 = p1.optDouble("price", 0.0);
            double t2 = p2.optDouble("time", 0.0);
            double pr2 = p2.optDouble("price", 0.0);
            if (pr1 <= 0 || pr2 <= 0) return null;
            double lineNow = (t2 == t1) ? pr2 : (pr1 + ((pr2 - pr1) / (t2 - t1)) * (now - t1));
            double prevTarget = a.optDouble("lastTargetValue", lineNow);
            if (prevPrice == null) return null;
            boolean wasAbove = prevPrice >= prevTarget;
            boolean isAbove = live >= lineNow;
            boolean wasBelow = prevPrice <= prevTarget;
            boolean isBelow = live <= lineNow;
            boolean hit = "above".equals(dir)
                ? (!wasAbove && isAbove)
                : ("below".equals(dir) ? (!wasBelow && isBelow) : ((!wasAbove && isAbove) || (!wasBelow && isBelow)));
            return hit ? ("برخورد/شکست ترندلاین در " + formatPrice(lineNow)) : null;
        }

        return null;
    }

    private static TickerQuote findQuote(Map<String, TickerQuote> map, String symbol) {
        String upper = symbol.toUpperCase(Locale.US);
        TickerQuote q = map.get(upper);
        if (q != null) return q;
        return map.get(upper.replaceAll("[-_/]", ""));
    }

    private static void putQuote(Map<String, TickerQuote> map, String symbol, double price, Double chg) {
        if (symbol == null || symbol.isEmpty() || !(price > 0) || Double.isNaN(price) || Double.isInfinite(price)) {
            return;
        }
        String up = symbol.trim().toUpperCase(Locale.US);
        TickerQuote q = new TickerQuote(price, chg);
        map.put(up, q);
        map.put(up.replaceAll("[-_/]", ""), q);
    }

    private static Map<String, TickerQuote> fetchTickersForExchange(JSONObject ex) throws Exception {
        String kind = ex.optString("kind", "custom");
        String baseUrl = trimSlash(ex.optString("baseUrl", ""));
        String marketType = ex.optString("marketType", "spot");
        String hdrName = ex.optString("apiHeaderName", "");
        String hdrVal = ex.optString("apiHeaderValue", "");
        Map<String, TickerQuote> out = new HashMap<>();

        if ("toobit".equals(kind)) {
            String base = baseUrl.isEmpty() ? "https://api.toobit.com" : baseUrl;
            String url = "futures".equals(marketType)
                ? base + "/quote/v1/contract/ticker/24hr"
                : base + "/quote/v1/ticker/24hr";
            Object json = httpGetJson(url, hdrName, hdrVal);
            if (!(json instanceof JSONArray)) throw new IllegalStateException("Invalid Toobit JSON");
            JSONArray arr = (JSONArray) json;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                String sym = firstStr(item, "s", "symbol");
                Double price = firstDouble(item, "c", "lastPrice", "p");
                Double chg = firstDouble(item, "pcp", "priceChangePercent");
                Double open = firstDouble(item, "o", "openPrice");
                if (price == null) continue;
                if (chg != null && Math.abs(chg) < 1.0 && open != null && open > 0 && Math.abs((price - open) / open) > 0.0001) {
                    chg = chg * 100.0;
                } else if (chg == null && open != null && open > 0) {
                    chg = ((price - open) / open) * 100.0;
                }
                putQuote(out, sym, price, chg);
            }
            return out;
        }

        if ("bitunix".equals(kind)) {
            String base = baseUrl.isEmpty() ? "https://fapi.bitunix.com" : baseUrl;
            Object json = httpGetJson(base + "/api/v1/futures/market/tickers", hdrName, hdrVal);
            JSONArray arr = (json instanceof JSONObject) ? ((JSONObject) json).optJSONArray("data") : (json instanceof JSONArray ? (JSONArray) json : null);
            if (arr == null) throw new IllegalStateException("Invalid Bitunix JSON");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                String sym = item.optString("symbol", "");
                Double price = firstDouble(item, "lastPrice", "markPrice", "last");
                Double open = firstDouble(item, "open");
                Double chg = firstDouble(item, "priceChangePercent");
                if (price == null) continue;
                if (chg == null && open != null && open > 0) {
                    chg = ((price - open) / open) * 100.0;
                }
                putQuote(out, sym, price, chg);
            }
            return out;
        }

        if ("lbank".equals(kind)) {
            String base = baseUrl.isEmpty() ? "https://api.lbank.info" : baseUrl;
            Object json = httpGetJson(base + "/v2/ticker/24hr.do?symbol=all", hdrName, hdrVal);
            JSONArray arr = (json instanceof JSONObject) ? ((JSONObject) json).optJSONArray("data") : null;
            if (arr == null) throw new IllegalStateException("Invalid LBank JSON");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item == null) continue;
                String sym = item.optString("symbol", "");
                JSONObject ticker = item.optJSONObject("ticker");
                if (ticker == null) continue;
                Double price = toDouble(ticker.opt("latest"));
                Double chg = toDouble(ticker.opt("change"));
                if (price == null) continue;
                putQuote(out, sym, price, chg);
            }
            return out;
        }

        if ("nobitex".equals(kind)) {
            String base = baseUrl.isEmpty() ? "https://apiv2.nobitex.ir" : baseUrl;
            Object json = httpGetJson(base + "/market/stats", hdrName, hdrVal);
            JSONObject stats = (json instanceof JSONObject) ? ((JSONObject) json).optJSONObject("stats") : null;
            if (stats == null) throw new IllegalStateException("Invalid Nobitex JSON");
            Iterator<String> keys = stats.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                JSONObject item = stats.optJSONObject(k);
                if (item == null || item.optBoolean("isClosed", false)) continue;
                Double price = toDouble(item.opt("latest"));
                if (price == null || price <= 0) continue;
                String[] parts = k.split("-");
                String b = parts[0].toUpperCase(Locale.US);
                String q = parts.length > 1 ? parts[1].toUpperCase(Locale.US) : "";
                double normPrice = "RLS".equals(q) ? (price / 10.0) : price;
                Double chg = toDouble(item.opt("dayChange"));
                putQuote(out, b + q, normPrice, chg);
                if ("RLS".equals(q)) {
                    putQuote(out, b + "IRT", normPrice, chg);
                }
            }
            return out;
        }

        if ("tabdeal".equals(kind)) {
            String base = baseUrl.isEmpty() ? "https://api1.tabdeal.org" : baseUrl;
            String[] urls = new String[]{
                base + "/r/plots/currency_prices/",
                "https://api-web.tabdeal.org/r/plots/currency_prices/",
                base + "/api/v1/ticker/24hr"
            };
            Exception lastErr = null;
            for (String url : urls) {
                try {
                    Object json = httpGetJson(url, hdrName, hdrVal);
                    if (!(json instanceof JSONArray)) continue;
                    JSONArray arr = (JSONArray) json;
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject item = arr.optJSONObject(i);
                        if (item == null) continue;
                        if (item.has("markets") && item.optJSONArray("markets") != null) {
                            String b = item.optString("symbol", "").toUpperCase(Locale.US);
                            JSONArray markets = item.optJSONArray("markets");
                            for (int j = 0; j < markets.length(); j++) {
                                JSONObject m = markets.optJSONObject(j);
                                if (m == null) continue;
                                JSONObject sc = m.optJSONObject("second_currency");
                                String q = sc != null ? sc.optString("symbol", "") : m.optString("second_currency_symbol", "");
                                q = q.toUpperCase(Locale.US);
                                Double price = firstDouble(m, "price", "last_trade_price", "market_last_trade_price");
                                if (q.isEmpty() || price == null || price <= 0) continue;
                                String sym = m.optString("symbol", b + "_" + q).toUpperCase(Locale.US);
                                putQuote(out, sym, price, toDouble(m.opt("change_percent")));
                            }
                        } else {
                            String sym = item.optString("symbol", "");
                            Double price = firstDouble(item, "lastPrice", "price");
                            if (price == null) continue;
                            putQuote(out, sym, price, toDouble(item.opt("priceChangePercent")));
                        }
                    }
                    if (!out.isEmpty()) return out;
                } catch (Exception e) {
                    lastErr = e;
                }
            }
            if (lastErr != null) throw lastErr;
            throw new IllegalStateException("Tabdeal unavailable");
        }

        if ("bit24".equals(kind)) {
            String base = baseUrl.isEmpty() ? "https://api.bit24.cash" : baseUrl;
            String[] urls = new String[]{
                base + "/api/v3/coins?page=1&per_page=250",
                "https://api.bit24.cash/api/v3/coins?page=1&per_page=250"
            };
            Exception lastErr = null;
            for (String url : urls) {
                try {
                    Object json = httpGetJson(url, hdrName, hdrVal);
                    Object rawList = getByPath(json, "data.list");
                    if (!(rawList instanceof JSONArray)) rawList = getByPath(json, "data.results");
                    if (!(rawList instanceof JSONArray)) rawList = getByPath(json, "data.data");
                    if (!(rawList instanceof JSONArray)) rawList = getByPath(json, "data");
                    if (!(rawList instanceof JSONArray)) continue;
                    JSONArray arr = (JSONArray) rawList;
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject item = arr.optJSONObject(i);
                        if (item == null) continue;
                        String b = item.optString("symbol", "").toUpperCase(Locale.US);
                        Double chg = firstDouble(item, "change", "change_in_period");
                        Double usd = toDouble(item.opt("usd_price"));
                        Double irt = toDouble(item.opt("irt_price"));
                        if (usd != null && usd > 0) putQuote(out, b + "USDT", usd, chg);
                        if (irt != null && irt > 0) putQuote(out, b + "IRT", irt, chg);
                    }
                    if (!out.isEmpty()) return out;
                } catch (Exception e) {
                    lastErr = e;
                }
            }
            if (lastErr != null) throw lastErr;
            throw new IllegalStateException("Bit24 unavailable");
        }

        // Custom JSON ticker endpoint
        JSONObject custom = ex.optJSONObject("custom");
        if (custom == null || custom.optString("tickerUrl").isEmpty()) {
            throw new IllegalStateException("Missing custom tickerUrl");
        }
        String tickerUrl = custom.optString("tickerUrl");
        Object json = httpGetJson(tickerUrl, hdrName, hdrVal);
        Object rawList = getByPath(json, custom.optString("listPath", ""));
        String symKey = custom.optString("symbolKey", "symbol");
        String priceKey = custom.optString("priceKey", "lastPrice");
        String changeKey = custom.optString("changeKey", "priceChangePercent");

        if (rawList instanceof JSONArray) {
            JSONArray arr = (JSONArray) rawList;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.optJSONObject(i);
                if (item != null) extractCustomItem(out, item, null, symKey, priceKey, changeKey);
            }
        } else if (rawList instanceof JSONObject) {
            JSONObject obj = (JSONObject) rawList;
            if (getByPath(obj, priceKey) != null) {
                extractCustomItem(out, obj, null, symKey, priceKey, changeKey);
            } else {
                Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    JSONObject item = obj.optJSONObject(k);
                    if (item != null) extractCustomItem(out, item, k, symKey, priceKey, changeKey);
                }
            }
        }
        return out;
    }

    private static void extractCustomItem(
        Map<String, TickerQuote> out,
        JSONObject item,
        String fallbackSym,
        String symKey,
        String priceKey,
        String changeKey
    ) {
        Object symObj = getByPath(item, symKey);
        String sym = symObj != null ? String.valueOf(symObj).trim() : (fallbackSym != null ? fallbackSym : "");
        Double price = toDouble(getByPath(item, priceKey));
        if (price == null) price = firstDouble(item, "lastPrice", "price", "last", "close");
        if (sym.isEmpty() || price == null || price <= 0) return;
        Double chg = toDouble(getByPath(item, changeKey));
        if (chg == null) chg = firstDouble(item, "priceChangePercent", "change24h", "change");
        putQuote(out, sym, price, chg);
    }

    private static Object getByPath(Object obj, String path) {
        if (path == null || path.trim().isEmpty()) return obj;
        String[] parts = path.split("\\.");
        Object cur = obj;
        for (String raw : parts) {
            String p = raw.trim();
            if (p.isEmpty()) continue;
            if (cur instanceof JSONObject) {
                cur = ((JSONObject) cur).opt(p);
            } else {
                return null;
            }
        }
        return cur;
    }

    private static Object httpGetJson(String rawUrl, String hdrName, String hdrVal) throws Exception {
        URL parsed = new URL(rawUrl);
        String proto = parsed.getProtocol();
        if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) {
            throw new SecurityException("Blocked protocol");
        }
        String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase(Locale.US);
        if (host.isEmpty() || "localhost".equals(host) || "127.0.0.1".equals(host) || host.startsWith("10.")
                || host.startsWith("192.168.") || host.startsWith("169.254.") || host.endsWith(".local")) {
            throw new SecurityException("Blocked private host");
        }

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) parsed.openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "MrTFAG-Alerts-Android/1.0");
            if (hdrName != null && hdrVal != null && !hdrName.trim().isEmpty() && !hdrVal.trim().isEmpty()
                    && hdrName.trim().matches("^[a-zA-Z0-9-]+$")) {
                conn.setRequestProperty(hdrName.trim(), hdrVal.trim());
            }
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("HTTP " + code);
            }
            String body = readStreamLimited(conn.getInputStream());
            return new JSONTokener(body).nextValue();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readStreamLimited(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            char[] buf = new char[8192];
            int total = 0;
            int read;
            while ((read = br.read(buf)) != -1) {
                total += read;
                if (total > MAX_RESPONSE_BYTES) {
                    throw new IllegalStateException("Response too large");
                }
                sb.append(buf, 0, read);
            }
        }
        return sb.toString();
    }

    private static void sendTelegramIfConfigured(JSONObject cfg, String text) {
        if (cfg == null || !cfg.optBoolean("enabled", false)) return;
        String token = cfg.optString("botToken", "").trim();
        String chatId = cfg.optString("chatId", "").trim();
        if (!token.matches("^\\d{6,14}:[A-Za-z0-9_-]{25,60}$") || chatId.isEmpty()) return;
        try {
            JSONObject payload = new JSONObject();
            payload.put("chat_id", chatId);
            payload.put("text", text);
            payload.put("disable_web_page_preview", true);
            httpPostJson("https://api.telegram.org/bot" + token + "/sendMessage", payload.toString());
        } catch (Exception ignored) {
        }
    }

    private static void sendBaleIfConfigured(JSONObject cfg, String text) {
        if (cfg == null || !cfg.optBoolean("enabled", false)) return;
        String token = cfg.optString("botToken", "").trim();
        String chatId = cfg.optString("chatId", "").trim();
        if (!token.matches("^\\d{5,16}:[A-Za-z0-9_-]{20,90}$") || chatId.isEmpty()) return;
        try {
            JSONObject payload = new JSONObject();
            payload.put("chat_id", chatId);
            payload.put("text", text);
            httpPostJson("https://tapi.bale.ai/bot" + token + "/sendMessage", payload.toString());
        } catch (Exception ignored) {
        }
    }

    private static void sendRubikaIfConfigured(JSONObject cfg, String text) {
        if (cfg == null || !cfg.optBoolean("enabled", false)) return;
        String token = cfg.optString("botToken", "").trim();
        String chatId = cfg.optString("chatId", "").trim();
        if (!token.matches("^[A-Za-z0-9_:-]{12,120}$") || chatId.isEmpty()) return;
        try {
            JSONObject payload = new JSONObject();
            payload.put("chat_id", chatId);
            payload.put("text", text);
            httpPostJson("https://botapi.rubika.ir/v3/" + token + "/sendMessage", payload.toString());
        } catch (Exception ignored) {
        }
    }

    private static void httpPostJson(String rawUrl, String jsonBody) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(rawUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            byte[] bytes = jsonBody.getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(bytes);
                out.flush();
            }
            conn.getResponseCode();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String trimSlash(String s) {
        return s == null ? "" : s.replaceAll("/+$", "");
    }

    private static String firstStr(JSONObject o, String... keys) {
        for (String k : keys) {
            if (o.has(k) && !o.isNull(k)) {
                String v = String.valueOf(o.opt(k)).trim();
                if (!v.isEmpty()) return v;
            }
        }
        return "";
    }

    private static Double firstDouble(JSONObject o, String... keys) {
        for (String k : keys) {
            if (o.has(k) && !o.isNull(k)) {
                Double d = toDouble(o.opt(k));
                if (d != null) return d;
            }
        }
        return null;
    }

    private static Double toDouble(Object v) {
        if (v == null || v == JSONObject.NULL) return null;
        if (v instanceof Number) {
            double d = ((Number) v).doubleValue();
            return Double.isFinite(d) ? d : null;
        }
        String s = String.valueOf(v).replace(",", "").trim();
        if (s.isEmpty()) return null;
        try {
            double d = Double.parseDouble(s);
            return Double.isFinite(d) ? d : null;
        } catch (Exception e) {
            return null;
        }
    }

    private static String formatCompact(double val) {
        if (!Double.isFinite(val)) return "—";
        DecimalFormat df = new DecimalFormat("0.####");
        return df.format(val);
    }

    private static String formatPrice(double val) {
        if (!Double.isFinite(val)) return "—";
        double abs = Math.abs(val);
        DecimalFormat df;
        if (abs >= 1000) df = new DecimalFormat("#,##0.##");
        else if (abs >= 1) df = new DecimalFormat("#,##0.####");
        else df = new DecimalFormat("0.########");
        return df.format(val);
    }
}
