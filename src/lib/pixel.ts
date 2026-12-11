declare global {
  interface Window {
    fbq: ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; };
    _fbq: unknown;
    ttq?: { track?: (...args: unknown[]) => void; page?: () => void; instance?: (pixelCode: string) => { track?: (...args: unknown[]) => void } };
    gtag?: (...args: unknown[]) => void;
    dataLayer: unknown[];
    __googleAdsConfigs?: { conversionId: string; conversionLabel?: string | null }[];
  }
}

import { BASE } from "@/lib/api";

export interface PixelUserData {
  customerId?: number;
  name?: string;
  phone?: string;
  email?: string;
}

export interface PixelProductData {
  content_ids: (string | number)[];
  content_name: string;
  content_type: string;
  value: number;
  currency: string;
  num_items?: number;
  order_id?: string | number;
}

// Meta standard events — everything else goes through trackCustom
const STANDARD_EVENTS = new Set([
  "PageView", "ViewContent", "Search", "AddToCart", "AddToWishlist",
  "InitiateCheckout", "AddPaymentInfo", "Purchase", "Lead", "Contact", "CompleteRegistration",
]);

const TIKTOK_EVENT_NAMES: Record<string, string> = {
  PageView: "Pageview",
  ViewContent: "ViewContent",
  Search: "Search",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  Lead: "SubmitForm",
  Contact: "Contact",
  // TikTok's standard purchase event (CompletePayment is no longer listed).
  Purchase: "Purchase",
};

// TikTok's recommended parameters: content_ids, content_type, quantity, description,
// value and currency (plus contents[] for catalog matching).
function tiktokProperties(data: Partial<PixelProductData>, id: string) {
  const ids = (data.content_ids || []).map(String);
  return {
    ...(ids.length
      ? {
          content_ids: ids,
          content_type: data.content_type || "product",
          contents: ids.map((contentId) => ({ content_id: contentId, content_name: data.content_name })),
        }
      : {}),
    ...(data.num_items ? { quantity: data.num_items } : {}),
    ...(data.content_name ? { description: data.content_name } : {}),
    ...(data.value !== undefined ? { value: data.value, currency: data.currency || "BDT" } : {}),
    ...(data.order_id !== undefined ? { order_id: String(data.order_id) } : {}),
    event_id: id,
  };
}

const GOOGLE_EVENT_NAMES: Record<string, string> = {
  ViewContent: "view_item",
  Search: "search",
  AddToCart: "add_to_cart",
  InitiateCheckout: "begin_checkout",
  AddPaymentInfo: "add_payment_info",
  Lead: "generate_lead",
  Contact: "contact",
  Purchase: "purchase",
};

function eventId(eventName: string, orderId?: string | number) {
  // Order-based id lets Meta/TikTok dedupe repeated Purchase hits for the same order
  if (orderId !== undefined && orderId !== "") return `${eventName}.${orderId}`;
  return `${eventName}.${Date.now()}.${Math.random().toString(16).slice(2)}`;
}

// Every value of a cookie: the same name can exist twice (host-only from an older pixel
// and on the shared domain), and the first one is not always the current one.
function cookies(name: string) {
  if (typeof document === "undefined") return [];
  return document.cookie
    .split("; ")
    .filter((entry) => entry.startsWith(`${name}=`))
    // Everything after the first "=", so a value is never cut short.
    .map((row) => row.slice(name.length + 1));
}

function cookie(name: string) {
  return cookies(name)[0] || "";
}

// Shared by www and the bare domain, like the Meta pixel's own cookies.
function cookieDomain() {
  const host = window.location.hostname;
  if (host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":")) return "";
  return `; domain=.${host.replace(/^www\./, "")}`;
}

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=${90 * 24 * 60 * 60}; SameSite=Lax${cookieDomain()}`;
}

// _fbp, created like the Meta pixel does when it doesn't exist yet (the pixel then reuses
// it), so the first server events of a visit carry it too.
const FB_COOKIE = /^fb\.\d+\.(\d{10,13})\.\S+$/;
const newestFirst = (a: string, b: string) =>
  Number(FB_COOKIE.exec(b)?.[1] || 0) - Number(FB_COOKIE.exec(a)?.[1] || 0);

function getFbp() {
  const existing = cookies("_fbp").filter((value) => FB_COOKIE.test(value)).sort(newestFirst)[0];
  if (existing) return existing;
  const value = `fb.1.${Date.now()}.${Math.floor(Math.random() * 1e10)}`;
  setCookie("_fbp", value);
  return value;
}

// fb.<n>.<time>.<fbclid>[.<appendix>] — Meta's own cookie can carry an appendix.
const fbclidOf = (fbc: string) => fbc.split(".")[3] || "";

// _fbc must carry the newest ad click's fbclid exactly as it appeared in the URL. A
// returning visitor's cookie still holds the previous click until the pixel loads, and
// Meta flags that as a modified fbclid, so a different fbclid replaces it right away.
// The cookie value itself is never changed (no decoding, lowercasing or trimming).
function getFbc() {
  const existing = cookies("_fbc").filter((value) => FB_COOKIE.test(value)).sort(newestFirst);
  const fbclid = param("fbclid");
  if (!fbclid) return existing[0] || undefined;
  const match = existing.find((value) => fbclidOf(value) === fbclid);
  if (match) return match;
  const value = `fb.1.${Date.now()}.${fbclid}`;
  setCookie("_fbc", value);
  return value;
}

// fbclid as it appears in the address bar. URLSearchParams decodes values ("+" becomes
// a space, %xx is unescaped), which would change the click id Meta compares against.
function rawFbclid() {
  const match = /[?&]fbclid=([^&#]+)/.exec(window.location.search);
  return match && /^[A-Za-z0-9_-]+$/.test(match[1]) ? match[1] : "";
}

const DEVICE_ID_KEY = "kafela_device_id";

// Same id the checkout stores; sent (hashed) as external_id so a visitor's events match.
function getDeviceId() {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const generated =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return undefined;
  }
}

// Ad click ids and UTM tags only exist on the landing URL, so they are kept for the session
// and still reach the order after the visitor browses to checkout.
const CAMPAIGN_PARAMS = [
  "fbclid",
  "ttclid",
  "gclid",
  "gbraid",
  "wbraid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "utm_id",
  "campaign_id",
];
const CAMPAIGN_STORAGE_KEY = "campaignParams";

function storedCampaignParams(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(CAMPAIGN_STORAGE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

export function rememberCampaignParams() {
  if (typeof window === "undefined") return;
  const search = new URLSearchParams(window.location.search);
  const found = Object.fromEntries(
    CAMPAIGN_PARAMS.map((name) => [name, name === "fbclid" ? rawFbclid() : search.get(name) || ""])
      .filter(([, value]) => value)
  );
  if (!Object.keys(found).length) return;
  try {
    // A new ad click replaces the previous campaign rather than mixing the two.
    sessionStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(found));
  } catch {
    // storage blocked: the current URL is still read directly below
  }
}

function param(name: string) {
  if (typeof window === "undefined") return "";
  const current = name === "fbclid" ? rawFbclid() : new URLSearchParams(window.location.search).get(name);
  return current || storedCampaignParams()[name] || "";
}

// Event match quality: once a visitor has given their name/phone (checkout, login,
// landing order), every later server event carries it too — not only the Purchase.
// It stays in this visitor's own browser and is hashed on the server before reaching Meta.
const PIXEL_USER_KEY = "pixel_user";

function rememberPixelUser(userData?: PixelUserData) {
  if (!userData?.phone && !userData?.email) return;
  try {
    const previous = JSON.parse(localStorage.getItem(PIXEL_USER_KEY) || "{}") || {};
    localStorage.setItem(PIXEL_USER_KEY, JSON.stringify({ ...previous, ...userData }));
  } catch {
    // storage blocked
  }
}

export function knownPixelUser(): PixelUserData {
  if (typeof window === "undefined") return {};
  try {
    const remembered = JSON.parse(localStorage.getItem(PIXEL_USER_KEY) || "{}") || {};
    const customer = JSON.parse(localStorage.getItem("customer_info") || "{}") || {};
    const fromLogin: PixelUserData = customer.phone
      ? { customerId: customer.Id, name: customer.name, phone: customer.phone }
      : {};
    // A logged-in account is the most reliable identity.
    return Object.fromEntries(
      Object.entries({ ...remembered, ...fromLogin }).filter(([, value]) => value !== undefined && value !== "")
    ) as PixelUserData;
  } catch {
    return {};
  }
}

export function getPixelClickData() {
  if (typeof window === "undefined") return {};
  return {
    fbp: getFbp(),
    fbc: getFbc(),
    ttp: cookie("_ttp") || undefined,
    ttclid: param("ttclid") || undefined,
    gclid: param("gclid") || undefined,
    gbraid: param("gbraid") || undefined,
    wbraid: param("wbraid") || undefined,
    utm_source: param("utm_source") || undefined,
    utm_medium: param("utm_medium") || undefined,
    utm_campaign: param("utm_campaign") || undefined,
    utm_content: param("utm_content") || undefined,
    utm_term: param("utm_term") || undefined,
    utm_id: param("utm_id") || undefined,
    campaign_id: param("campaign_id") || undefined,
  };
}

// Pixels are initialised only after /tracking/config loads (MetaPixel.tsx). Events fired
// earlier — e.g. ViewContent on mount — are held here so the browser side isn't lost.
let pixelsReady = false;
const pendingBrowserEvents: (() => void)[] = [];

function runWhenPixelsReady(send: () => void) {
  if (pixelsReady) send();
  else pendingBrowserEvents.push(send);
}

export function markPixelsReady() {
  pixelsReady = true;
  pendingBrowserEvents.splice(0).forEach((send) => send());
}

function currentUrl() {
  if (typeof window === "undefined") return "";
  return window.location.href;
}

function sendServerEvent(
  eventName: string,
  id: string,
  data: Partial<PixelProductData>,
  userData?: PixelUserData,
) {
  fetch(`${BASE}/tracking/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      eventName,
      eventId: id,
      eventSourceUrl: currentUrl(),
      referrerUrl: typeof document === "undefined" ? undefined : document.referrer || undefined,
      customData: data,
      userData: {
        ...knownPixelUser(),
        ...userData,
        ...getPixelClickData(),
        deviceId: getDeviceId(),
      },
    }),
    keepalive: true,
  }).catch(() => {});
}

export function trackPixelEvent(
  eventName: string,
  data: PixelProductData,
  userData?: PixelUserData
) {
  if (typeof window === "undefined") return;

  rememberPixelUser(userData);
  const id = eventId(eventName, eventName === "Purchase" ? data.order_id : undefined);
  // Name/phone go only to the server (hashed there) — Meta flags raw PII in browser custom data.
  const payload: Record<string, unknown> = { ...data };
  if (userData?.customerId) payload.customer_id = userData.customerId;

  runWhenPixelsReady(() => sendBrowserEvent(eventName, id, data, payload));
  sendServerEvent(eventName, id, data, userData);
}

function sendBrowserEvent(
  eventName: string,
  id: string,
  data: PixelProductData,
  payload: Record<string, unknown>,
) {
  if (typeof window.fbq === "function") {
    const method = STANDARD_EVENTS.has(eventName) ? "track" : "trackCustom";
    window.fbq(method, eventName, payload, { eventID: id });
  }

  window.ttq?.track?.(TIKTOK_EVENT_NAMES[eventName] || eventName, tiktokProperties(data, id), { event_id: id });

  if (typeof window.gtag === "function") {
    const googleEventName = GOOGLE_EVENT_NAMES[eventName];
    if (googleEventName) {
      window.gtag("event", googleEventName, {
        value: data.value,
        currency: data.currency,
        ...(data.order_id !== undefined ? { transaction_id: String(data.order_id) } : {}),
        items: data.content_ids.map((item) => ({
          item_id: String(item),
          item_name: data.content_name,
          quantity: data.num_items || 1,
        })),
      });
    }
  }

  if (typeof window.gtag === "function" && eventName === "Purchase") {
    window.__googleAdsConfigs
      ?.filter((item) => item.conversionId && item.conversionLabel)
      .forEach((googleConfig) => window.gtag?.("event", "conversion", {
      send_to: `${googleConfig.conversionId}/${googleConfig.conversionLabel}`,
      value: data.value,
      currency: data.currency,
      transaction_id: String(data.order_id ?? id),
      }));
  }
}

// Meta-only custom events (scroll_50, 30_sec_onpage, ...): browser + Conversions API
// with the same event id, so Meta keeps one of the two.
export function trackCustomEvent(eventName: string, params: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  const id = eventId(eventName);
  runWhenPixelsReady(() => {
    if (typeof window.fbq === "function") window.fbq("trackCustom", eventName, params, { eventID: id });
  });
  sendServerEvent(eventName, id, params as Partial<PixelProductData>);
}

export function trackPageView() {
  if (typeof window === "undefined") return;

  const id = eventId("PageView");
  const pageLocation = currentUrl();

  runWhenPixelsReady(() => {
    if (typeof window.fbq === "function") {
      window.fbq("track", "PageView", {}, { eventID: id });
    }

    window.ttq?.page?.();

    if (typeof window.gtag === "function") {
      window.gtag("event", "page_view", {
        page_location: pageLocation,
        page_referrer: document.referrer || undefined,
      });
    }
  });

  sendServerEvent("PageView", id, {});
}
