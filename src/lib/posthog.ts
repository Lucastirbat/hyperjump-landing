import posthog from "posthog-js";
import { APP_URL } from "@/lib/config";
import { getConsent, onConsentChange } from "@/lib/consent";

/*
 * PostHog: product analytics and session recordings for the landing page, only with consent.
 *
 * Nothing loads, nothing is sent and nothing is stored until the visitor accepts the cookie banner
 * (lib/consent.ts). After that PostHog runs with its usual cookie and localStorage, so returning visits
 * are recognised, and records sessions (switched on in the PostHog project). Declining later, from
 * "cookie settings", stops it, deletes what it stored in the browser and reloads the page.
 *
 * Events (besides PostHog's own $pageview, $pageleave, $autocapture and $exception):
 *   section_viewed           a section reaches the middle of the screen, once per visit   { section }
 *   application_cta_clicked  any "apply" link into the platform                         { section, label, path }
 *   external_link_clicked    a link to another site (exponential, linkedin, startups)   { section, label, url, domain }
 *   in_page_link_clicked     nav, side nav, footer and other jumps within the page      { section, label, target }
 *   placeholder_link_clicked a link that has no destination yet (href="#")             { section, label }
 *   tour_rsvp_clicked        "save a spot in <city>"                                     { city, country, has_link }
 *   tour_stop_selected       a stop picked on the map or in the list                     { city, country, source }
 *   tour_country_selected    a country clicked on the map                                { country, has_scheduled_stop }
 *   faq_opened               a question opened                                           { question, position }
 *   vesting_ruler_moved      the equity ruler left at a new month                        { month, vested_pct, input }
 *   mobile_menu_opened       the phone menu opened
 */

const posthogKey = import.meta.env.VITE_POSTHOG_KEY;
const posthogHost = import.meta.env.VITE_POSTHOG_HOST;
const isPosthogConfigured = Boolean(posthogKey && posthogHost);

let started = false;

/** Dedicated PostHog Logs emitter; existing application logging remains local. */
export const posthogLogger = {
  info(message: string, attributes?: Parameters<typeof posthog.logger.info>[1]) {
    if (started) posthog.logger.info(message, attributes);
  },
};

/** Sends an event; does nothing until the visitor has accepted (or when PostHog isn't configured). */
export function track(event: string, properties?: Record<string, unknown>) {
  if (started) posthog.capture(event, properties);
}

// ── where on the page something happened ──────────────────────────────────────────────────────────────
// (the scouting tour counts as part of the timeline: its "tour" anchor doesn't wrap the map)
const SECTIONS = new Set(["top", "who", "get", "crew", "past", "timeline", "conditions", "faq"]);

/** The page section an element sits in: a section id, or nav / side_nav / menu / footer / intro. */
export function sectionOf(el: Element | null): string {
  if (!el) return "unknown";
  if (el.closest('nav[aria-label="Sections"]')) return "side_nav";
  if (el.closest('nav[aria-label="Menu"]')) return "menu";
  if (el.closest("header")) return "nav";
  if (el.closest("footer")) return "footer";
  // innermost section wins
  for (let n: Element | null = el; n; n = n.parentElement) if (n.id && SECTIONS.has(n.id)) return n.id;
  return "intro";
}

// the side nav's "03" counters are dropped: "03pit crew" → "pit crew"
const labelOf = (a: HTMLAnchorElement) => (a.getAttribute("aria-label") || a.textContent || "").replace(/\s+/g, " ").trim().replace(/^0\d\s*/, "").slice(0, 80);

/** Every link click, sorted by where it goes. Links with their own event set data-track and are skipped. */
function onLinkClick(e: MouseEvent) {
  if (!started) return;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.dataset.track) return;
  const href = a.getAttribute("href") ?? "";
  const base = { section: sectionOf(a), label: labelOf(a) };
  if (href === "#" || href === "") return track("placeholder_link_clicked", base);
  if (href.startsWith("#")) return track("in_page_link_clicked", { ...base, target: href.slice(1) });
  const url = new URL(a.href, location.href);
  // The landing and the platform share an origin (hyperjump.dev), so only the apply path counts as the CTA.
  if (url.origin === new URL(APP_URL).origin && url.pathname === "/application") return track("application_cta_clicked", { ...base, path: url.pathname });
  if (url.origin !== location.origin) track("external_link_clicked", { ...base, url: url.href, domain: url.hostname.replace(/^www\./, "") });
}

/**
 * section_viewed, once per section per visit: whichever section is in the middle of the screen. Checked on
 * scroll (at most every 150ms) rather than with observers, so sections that mount late are still counted.
 * Sections passed before the visitor accepted are counted when they're next reached.
 */
export function watchSections() {
  if (!isPosthogConfigured) return () => {};
  const seen = new Set<string>();
  let timer = 0;
  const check = () => {
    timer = 0;
    if (!started) return;
    const id = sectionOf(document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2));
    if (SECTIONS.has(id) && !seen.has(id)) { seen.add(id); track("section_viewed", { section: id }); }
  };
  const onScroll = () => { if (!timer) timer = window.setTimeout(check, 150); };
  window.addEventListener("scroll", onScroll, { passive: true });
  const t = window.setTimeout(check, 1000);
  return () => { window.removeEventListener("scroll", onScroll); window.clearTimeout(timer); window.clearTimeout(t); };
}

// ── starting and stopping with consent ────────────────────────────────────────────────────────────────
function start() {
  if (started || !isPosthogConfigured) return;
  started = true;
  posthog.init(posthogKey!, {
    api_host: posthogHost!,
    person_profiles: "identified_only",
    cross_subdomain_cookie: false, // the cookie stays on this site, not on every exponential.vc subdomain
    logs: {
      serviceName: "hyperjump-landing",
      environment: import.meta.env.MODE,
    },
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
  });
  if (import.meta.env.DEV) (window as unknown as { posthog: typeof posthog }).posthog = posthog; // for checking events locally
  posthogLogger.info("landing_page_initialized", { runtime: "browser" });
}

/** Deletes PostHog's cookie and browser storage. */
function purge() {
  try {
    for (const store of [localStorage, sessionStorage]) {
      for (const k of Object.keys(store)) if (k.startsWith("ph_") || k.startsWith("__ph")) store.removeItem(k);
    }
  } catch { /* storage blocked */ }
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0]!.trim();
    if (name.startsWith("ph_") || name.startsWith("__ph")) document.cookie = `${name}=; Max-Age=0; path=/`;
  }
}

/**
 * Consent withdrawn: stop capturing and reload, so the recorder stops too. PostHog writes its storage
 * again as the page unloads, so the clean-up happens on the next load (below), where nothing is running.
 */
function stop() {
  if (!started) return;
  posthog.opt_out_capturing();
  location.reload();
}

if (typeof window !== "undefined") {
  document.addEventListener("click", onLinkClick, { capture: true });
  if (getConsent() === "granted") start();
  else purge(); // no consent (or withdrawn): nothing of PostHog's stays in the browser
  onConsentChange(() => {
    const c = getConsent();
    if (c === "granted") start();
    else if (c === "denied") stop();
  });
  if (!isPosthogConfigured && import.meta.env.DEV) {
    const missingVariable = posthogKey ? "VITE_POSTHOG_HOST" : "VITE_POSTHOG_KEY";
    console.warn(`PostHog is off: ${missingVariable} isn't set, so no events are sent. See .env.example.`);
  }
}

export default posthog;
