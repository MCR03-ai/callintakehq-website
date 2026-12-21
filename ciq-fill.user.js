// ==UserScript==
// @name         CallIntakeHQ Formular-Ausfüller
// @namespace    callintakehq
// @version      1.4.1
// @description  Füllt Kontaktformulare aus, die über die Posten-Seite geöffnet werden. Ohne Captcha wird gleich abgeschickt, mit Captcha sobald es gelöst ist.
// @match        *://*/*
// @run-at       document-start
// @grant        GM.getValue
// @grant        GM.setValue
// @updateURL    https://callintakehq.com/ciq-fill.user.js
// @downloadURL  https://callintakehq.com/ciq-fill.user.js
// ==/UserScript==
(function () {
  "use strict";
  // Nur aktiv, wenn die Seite über die Posten-Seite geöffnet wurde (#ciqfill=...). Sonst passiert nichts.
  const P = {
    first: "Moritz", last: "Rauch", full: "Moritz Rauch (CallIntakeHQ)", company: "CallIntakeHQ",
    email: "moritz@callintakehq.com", website: "https://callintakehq.com", phone: "832-400-5810",
    street: "3733 Westheimer Rd, Ste 1 Unit 4596", city: "Houston", state: "TX", zip: "77027",
    country: "United States", heard: "Your website"
  };
  const KEY = "ciqfill";
  const top = window.top === window;
  let job = null, pending = null;

  function decode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  if (top) {
    const m = location.hash.match(/[#&]ciqfill=([A-Za-z0-9_-]+)/);
    if (m) {
      try {
        job = decode(m[1]); job.t = Date.now();
        sessionStorage.setItem(KEY, JSON.stringify(job));
        history.replaceState(null, "", location.href.replace(/#.*$/, ""));
      } catch (e) { job = null; }
    } else {
      try {
        const s = JSON.parse(sessionStorage.getItem(KEY) || "null");
        if (s && Date.now() - s.t < 30 * 60 * 1000 && !s.sent) job = s;
        else if (s && s.sent && !s.result && Date.now() - (s.sentAt || 0) < 120000) pending = s;
      } catch (e) { /* kein Speicher */ }
    }
  }

  // ---------------------------------------------------------------- Felder erkennen (wie die Engine)
  const vis = (el) => {
    if (el.type === "hidden") return false;
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (el.tabIndex === -1 && !el.required) return false;   // Honeypot
    return true;
  };
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  const FIELD_SEL = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select';
  // Nur die Beschriftung, die wirklich zu DIESEM Feld gehört (nicht die Nachbarfelder).
  const labelOf = (el) => {
    let t = "";
    if (el.id) for (const l of document.querySelectorAll('label[for="' + CSS.escape(el.id) + '"]')) t += " " + l.innerText;
    const p = el.closest("label"); if (p) t += " " + p.innerText;
    const lb = el.getAttribute("aria-labelledby");
    if (lb) for (const id of lb.split(/\s+/)) { const x = document.getElementById(id); if (x) t += " " + x.innerText; }
    if (el.getAttribute("aria-label")) t += " " + el.getAttribute("aria-label");
    if (el.title) t += " " + el.title;
    if (!clean(t)) {
      let w = el.parentElement;
      for (let k = 0; w && k < 4; k++, w = w.parentElement) {
        if (w.tagName === "FORM") break;
        if (w.querySelectorAll(FIELD_SEL).length > 1) break;
        const txt = clean(w.innerText);
        if (txt) { t = txt; break; }
      }
    }
    if (!clean(t)) {
      let sib = el.previousElementSibling;
      const holds = (x) => x.matches(FIELD_SEL) || x.querySelector(FIELD_SEL);
      while (sib && !clean(sib.innerText) && !holds(sib)) sib = sib.previousElementSibling;
      if (sib && !holds(sib)) t = sib.innerText;
    }
    return clean(t).slice(0, 120);
  };
  const desc = (el) => [labelOf(el), el.placeholder, el.name, el.id].join(" ").toLowerCase();
  const opt = (sel, re) => [...sel.options].find((o) => o.text.trim() && re.test(o.text.trim()));
  const ADDR_FULL = P.street + ", " + P.city + ", " + P.state + " " + P.zip;

  function setVal(el, v) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype :
      el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  }
  function check(el) { if (!el.checked) el.click(); }

  function pickForm() {
    let best = null, score = -1;
    const cands = [...document.querySelectorAll("form")];
    if (!cands.length && document.querySelector("textarea")) cands.push(document.body);   // Formulare ohne <form>
    for (const f of cands) {
      const els = [...f.querySelectorAll("input, textarea, select")].filter(vis);
      if (!els.length) continue;
      let s = els.length;
      if (els.some((e) => e.tagName === "TEXTAREA")) s += 10;
      if (els.some((e) => e.type === "email" || /e-?mail/i.test(desc(e)))) s += 5;
      if (/search/i.test(f.getAttribute("role") || "") || f.querySelector('input[type="search"]')) s -= 20;
      if (els.length <= 2 && !els.some((e) => e.tagName === "TEXTAREA")) s -= 10;   // Newsletter-Kästchen
      if (s > score) { score = s; best = f; }
    }
    return best;
  }

  const AC = { "given-name": "first", "family-name": "last", "name": "name", "email": "email", "tel": "phone",
    "tel-national": "phone", "organization": "company", "street-address": "address", "address-line1": "addr1",
    "address-line2": "addr2", "address-level2": "city", "address-level1": "state", "postal-code": "zip",
    "country": "country", "country-name": "country", "url": "website" };

  // Welche Art Feld ist das? Reihenfolge: autocomplete-Angabe, Feldtyp, dann die eigene Beschriftung.
  function kind(el, type, d) {
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/).filter((x) => AC[x]).pop();
    if (ac && ac !== "name") return AC[ac];   // "name" setzen manche Seiten auf jedes Feld – da zählt die Beschriftung
    if (type === "email") return "email";
    if (type === "tel") return "phone";
    if (type === "url") return "website";
    if (/e-?mail/.test(d)) return "email";
    if (/first|fname|given/.test(d)) return "first";
    if (/last|lname|surname|family/.test(d)) return "last";
    if (/phone|\btel\b|mobile|cell|telephone/.test(d)) return "phone";
    if (/company|business name|organi[sz]ation|\bfirm\b/.test(d)) return "company";
    if (/subject|topic|regarding/.test(d)) return "subject";
    if (/website|\burl\b|web site/.test(d)) return "website";
    if (/address.?(line)?.?2|\bapt\b|apartment|suite|\bunit\b/.test(d)) return "addr2";
    if (/\bzip|postal|post code|postcode/.test(d)) return "zip";
    if (/\bcity\b|\btown\b/.test(d)) return "city";
    if (/\bstate\b|province|region/.test(d)) return "state";
    if (/country/.test(d)) return "country";
    if (/address|street/.test(d)) return "address";
    if (/hear about|referr|how did you find|find us/.test(d)) return "heard";
    if (/\bname\b|your-name|full.?name|contact.?name|^name/.test(d) || ac === "name") return "name";
    if (/message|comment|how can we help|details|question|inquiry|enquiry|describe|tell us|additional/.test(d)) return "message";
    return "";
  }

  function fillForm(form, subject, message) {
    const missing = [];
    let msgDone = false, n = 0;
    const radiosDone = new Set();
    const all = [...form.querySelectorAll("input, textarea, select")].filter((el) => {
      const type = (el.type || "").toLowerCase();
      return vis(el) && !["submit", "button", "image", "reset", "search", "hidden", "file", "password"].includes(type) &&
        !(el.name && /g-recaptcha|h-captcha|cf-turnstile/.test(el.name));
    });
    const kinds = new Map(all.map((el) => [el, el.tagName === "SELECT" || ["checkbox", "radio"].includes(el.type) ? "" :
      kind(el, (el.type || "").toLowerCase(), desc(el))]));
    const has = (k) => [...kinds.values()].includes(k);
    const splitAddr = has("city") || has("zip");
    // Nachricht: zuerst ein Textfeld, das nach Nachricht aussieht, sonst das erste große Textfeld.
    const tas = all.filter((el) => el.tagName === "TEXTAREA");
    const msgEl = tas.find((el) => kinds.get(el) === "message") || tas.find((el) => !kinds.get(el)) ||
      (!tas.length ? all.find((el) => kinds.get(el) === "message") : null);
    if (msgEl) { if (!msgEl.value) { setVal(msgEl, message); n++; } msgDone = true; }
    const VAL = { first: P.first, last: P.last, name: "Moritz Rauch", email: P.email, phone: P.phone, company: P.company,
      subject: subject, website: P.website, addr1: P.street.split(",")[0], addr2: P.street.split(",").slice(1).join(",").trim(),
      address: has("addr2") ? P.street.split(",")[0] : splitAddr ? P.street : ADDR_FULL, city: P.city, state: P.state, zip: P.zip, country: P.country, heard: P.heard };
    for (const el of all) {
      if (el === msgEl) continue;
      const type = (el.type || "").toLowerCase(), tag = el.tagName.toLowerCase();
      const d = desc(el);
      const req = el.required || el.getAttribute("aria-required") === "true" || /\*/.test(labelOf(el));
      if (tag === "select") {
        let o = null, force = false;
        if (/\bstate\b|province/.test(d)) { o = opt(el, /^(texas|tx)$/i); force = true; }
        else if (/country/.test(d)) { o = opt(el, /^(united states|usa|us|united states of america)$/i); force = true; }
        else if (/region|area/.test(d)) o = opt(el, /texas|south ?west|south ?central|^south$|central/i);
        else if (/new (customer|client)|first time/.test(d)) o = opt(el, /^(yes|new)/i);
        else if (/existing|current (customer|client)|returning/.test(d)) o = opt(el, /^no/i);
        else if (/hear|referr|source|find us/.test(d)) o = opt(el, /website|internet|online|google|search|other/i);
        else if (/contact (method|preference)|prefer/.test(d)) o = opt(el, /e-?mail/i);
        if (!o) o = opt(el, /^(other|general|general (question|inquiry)|question|inquiry|something else|business|partnership|vendor|other inquiry)/i);
        if (o && (el.selectedIndex <= 0 || force)) { setVal(el, o.value); n++; } else if (!o && req && el.selectedIndex <= 0) missing.push(labelOf(el) || el.name);
      } else if (type === "checkbox") {
        const marketing = /\bsms\b|text messages?|marketing|newsletter|promotion|special offers|mailing list/.test(d);
        if (req || (!marketing && /consent|agree|privacy|terms|policy|accept|contact me|permission|acknowledge|human|i understand/.test(d))) { check(el); n++; }
        else if (marketing && el.checked) el.click();   // vorab angehakte SMS-/Werbe-Zustimmung wieder raus
        else if (req) missing.push(labelOf(el) || el.name);
      } else if (type === "radio") {
        const key = el.name || labelOf(el);
        if (radiosDone.has(key)) continue;
        const group = [...form.querySelectorAll('input[type="radio"][name="' + CSS.escape(el.name) + '"]')];
        const gq = (el.closest("fieldset") ? el.closest("fieldset").innerText : "") + " " + d;
        const pickR = (re) => group.find((r) => re.test((r.value || "") + " " + labelOf(r)));
        let rr = null;
        if (/new (customer|client)|first time/i.test(gq)) rr = pickR(/\b(yes|new)\b/i);
        else if (/existing|current (customer|client)|returning/i.test(gq)) rr = pickR(/\bno\b/i);
        else rr = pickR(/e-?mail/i);
        if (rr) { check(rr); radiosDone.add(key); n++; }
        else if (req && !form.querySelector('input[type="radio"][name="' + CSS.escape(el.name) + '"]:checked')) {
          missing.push(labelOf(el) || el.name); radiosDone.add(key);
        }
      } else if (/number of (business )?locations|how many locations|employees|team size|staff size/.test(d) && !el.value) {
        setVal(el, "1"); n++;
      } else if (["date", "datetime-local", "time", "month", "week", "number"].includes(type)) {
        if (req && !el.value) missing.push(labelOf(el) || el.name);
      } else {
        const k = kinds.get(el);
        const v = k === "message" ? (msgDone ? "" : message) : VAL[k];
        if (k === "message" && !msgDone) msgDone = true;
        if (v && !el.value) {
          const max = +el.getAttribute("maxlength");
          setVal(el, max > 0 && k !== "message" ? v.slice(0, max) : v); n++;
        } else if (!v && req && !el.value) missing.push(labelOf(el) || el.name);
      }
    }
    return { n, msgDone, missing };
  }

  // ---------------------------------------------------------------- Captcha beobachten, danach absenden
  const TOKEN_SEL = 'textarea[name="g-recaptcha-response"], textarea[name="h-captcha-response"], input[name="cf-turnstile-response"], input[name="g-recaptcha-response"]';
  function submitButton(form) {
    const cands = [...form.querySelectorAll('button, input[type="submit"], input[type="image"], [role="button"]')].filter(vis);
    return cands.find((b) => (b.type || "").toLowerCase() === "submit" && !/search/i.test(b.value || b.innerText || "")) ||
      cands.find((b) => /send|submit|contact|get in touch|request|absenden/i.test(b.value || b.innerText || "")) || null;
  }

  let banner = null;
  function say(text, color) {
    if (!document.body) return;
    if (!banner) {
      banner = document.createElement("div");
      banner.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;padding:12px 14px;border-radius:12px;" +
        "font:600 15px/1.35 -apple-system,system-ui,sans-serif;color:#fff;box-shadow:0 4px 18px rgba(0,0,0,.3)";
      document.body.appendChild(banner);
    }
    banner.style.background = color || "#0b6e4f";
    banner.textContent = text;
  }

  const SUCCESS_RE = /thank you|thanks for|message (has been )?sent|we('| wi)ll (be in touch|get back|contact you)|received your|submission (was )?(successful|received)|successfully submitted|form submitted/i;
  const ERROR_RE = /(is|are) required|please (fill|enter|complete|correct)|invalid|there was (an|a) (error|problem)|failed to send|try again/i;

  // ---------------------------------------------------------------- Ergebnis merken (für die Posten-Seite)
  async function recordDone(id, ok) {
    if (!id || typeof GM === "undefined" || !GM.getValue) return false;
    try {
      const list = JSON.parse((await GM.getValue("ciq_done", "[]")) || "[]").filter((x) => Date.now() - x.at < 3 * 86400000);
      if (!list.some((x) => x.id === id)) list.push({ id, ok, at: Date.now() });
      await GM.setValue("ciq_done", JSON.stringify(list));
      return true;
    } catch (e) { return false; }
  }
  function patchJob(fn) {
    try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s) { fn(s); sessionStorage.setItem(KEY, JSON.stringify(s)); } } catch (e) {}
  }

  // Nach dem Absenden: Erfolg oder Fehler erkennen (auch wenn die Seite dafür neu lädt).
  function watchResult(id, startText, reloaded) {
    let k = 0;
    const old = new Set((startText || "").split("\n").map((x) => x.trim()));
    const iv = setInterval(async () => {
      k++;
      const txt = document.body ? document.body.innerText : "";
      // nur Text, der nach dem Absenden NEU erschienen ist
      const fresh = txt.split("\n").map((x) => x.trim()).filter((x) => x && !old.has(x)).join("\n");
      const stillFilled = [...document.querySelectorAll("textarea")].some((t) => t.value && t.value.length > 40);
      const okNow = /thank|success|confirm/i.test(location.pathname) ||
        (SUCCESS_RE.test(fresh) && !(reloaded && stillFilled));
      if (okNow) {
        clearInterval(iv);
        patchJob((s) => { s.result = "ok"; });
        const saved = await recordDone(id, true);
        say(saved ? "Gesendet ✓ – auf der Posten-Seite schon abgehakt. Nächstes Formular!" :
          "Gesendet ✓ – auf der Posten-Seite noch „Gepostet“ tippen.", "#0b6e4f");
      } else if (k > 6 && ERROR_RE.test(fresh)) {
        clearInterval(iv);
        patchJob((s) => { s.result = "error"; s.sent = false; });
        say("Das Formular meldet einen Fehler – bitte kurz prüfen und selbst absenden.", "#b3261e");
      } else if (k > 30) {
        clearInterval(iv);
        say("Abgeschickt, aber keine Bestätigung gesehen – bitte kurz prüfen, dann „Gepostet“ tippen.", "#9a5b00");
      }
    }, 500);
  }

  function submitNow(form, btn, id) {
    patchJob((s) => { s.sent = true; s.sentAt = Date.now(); });
    sentByUs = true;
    if (dryRun) { say("TEST: würde jetzt absenden (nicht gesendet)."); return; }
    const before = document.body ? document.body.innerText : "";
    if (btn) btn.click(); else if (form.requestSubmit) form.requestSubmit(); else form.submit();
    say("Wird gesendet …", "#0b6e4f");
    watchResult(id, before);
  }

  // Kurzer Countdown mit Abbrechen, dann absenden.
  function countdown(form, btn, id, why) {
    let s = 3, cancel = false;
    const show = () => say(why + " Sende in " + s + " s – hier tippen zum Abbrechen", "#0b6e4f");
    show();
    banner.onclick = () => { cancel = true; banner.onclick = null; say("Abgebrochen. Selbst auf Absenden tippen.", "#9a5b00"); };
    const t = setInterval(() => {
      if (cancel) return clearInterval(t);
      if (--s > 0) return show();
      clearInterval(t); banner.onclick = null;
      submitNow(form, btn, id);
    }, 1000);
  }

  // Sichtbares Captcha: warten, bis es gelöst ist (von dir, oder es hakt sich von selbst ab), dann senden.
  function watchCaptcha(form, btn, id) {
    const tokens = () => [...document.querySelectorAll(TOKEN_SEL)];
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (Date.now() - t0 > 1000 && hasCaptcha() && tokens().some((t) => t.value && t.value.length > 20)) {
        clearInterval(iv);
        countdown(form, btn, id, "Captcha gelöst ✓.");
      }
    }, 400);
  }

  // Schickst du selbst ab, merken wir es uns trotzdem.
  function hookManualSubmit(form, id) {
    const mark = () => {
      if (sentByUs) return;
      sentByUs = true;
      patchJob((s) => { s.sent = true; s.sentAt = Date.now(); });
      watchResult(id, document.body ? document.body.innerText : "");
    };
    form.addEventListener("submit", mark, true);
    const b = submitButton(form);
    if (b) b.addEventListener("click", () => setTimeout(mark, 50), true);
  }
  let sentByUs = false;

  // Nur ein sichtbares Captcha zählt, das ein Mensch anklicken muss (reCAPTCHA v2, hCaptcha, Turnstile).
  // Unsichtbare Prüfungen (reCAPTCHA v3) füllen ihr Feld von selbst – die lösen nie ein Absenden aus.
  function hasCaptcha() {
    for (const f of document.querySelectorAll("iframe")) {
      const src = (f.src || "").toLowerCase(), w = f.getBoundingClientRect().width;
      if (w < 100 || !vis(f)) continue;
      if (src.includes("recaptcha") && src.includes("anchor") && !src.includes("size=invisible")) return f;
      if (src.includes("hcaptcha") && !src.includes("invisible")) return f;
      if (src.includes("challenges.cloudflare.com")) return f;
    }
    for (const d of document.querySelectorAll(".g-recaptcha, .h-captcha, .cf-turnstile")) {
      if ((d.getAttribute("data-size") || "").toLowerCase() === "invisible") continue;
      if (d.getBoundingClientRect().width >= 100) return d;
    }
    return null;
  }

  // ---------------------------------------------------------------- Ablauf
  let dryRun = false;
  function run(data, inFrame) {
    dryRun = !!data.dry;
    let tries = 0;
    const attempt = () => {
      if (frameDone) return;
      const form = pickForm();
      if (!form) {
        tries++;
        if (!inFrame && tries % 6 === 0) {
          // Formular steckt evtl. in einem eingebetteten Rahmen (HubSpot, Jotform …)
          for (const f of document.querySelectorAll("iframe")) { try { f.contentWindow.postMessage({ ciqfill: data }, "*"); } catch (e) {} }
        }
        if (tries < 30) return setTimeout(attempt, 500);
        if (!inFrame) say("Kein Formular gefunden. Nachricht ist in der Zwischenablage – bitte selbst einfügen.", "#9a5b00");
        return;
      }
      const r = fillForm(form, data.s || "", data.m || "");
      if (!r.msgDone && ++tries < 30) return setTimeout(attempt, 500);
      if (inFrame) { try { window.parent.postMessage({ ciqframe: true }, "*"); } catch (e) {} }
      const btn = submitButton(form);
      hookManualSubmit(form, data.id);
      form.scrollIntoView({ block: "center" });
      if (r.missing.length) {
        say("Ausgefüllt. Bitte noch selbst: " + r.missing.slice(0, 3).join(", ") + ". Dann absenden.", "#9a5b00");
        return;
      }
      // kurz warten: manche Seiten laden ihr Captcha erst nach ein paar Sekunden
      let k = 0;
      const decide = () => {
        const cap = hasCaptcha();
        if (cap) {
          cap.scrollIntoView({ block: "center" });
          say("Ausgefüllt. Nur noch das Captcha antippen – danach geht's automatisch raus.", "#0b6e4f");
          watchCaptcha(form, btn, data.id);
        } else if (++k < 6) {
          say("Ausgefüllt. Prüfe kurz die Seite …", "#0b6e4f");
          setTimeout(decide, 500);
        } else {
          countdown(form, btn, data.id, "Ausgefüllt, kein Captcha nötig.");
        }
      };
      decide();
    };
    attempt();
  }

  const start = (fn) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", fn) : fn());
  let frameDone = false, frameStarted = false;
  if (top && job) {
    window.addEventListener("message", (e) => { if (e.data && e.data.ciqframe) frameDone = true; });
    start(() => setTimeout(() => run(job, false), 300));
  }
  // Seite nach dem Absenden neu geladen (Danke-Seite): Ergebnis hier erkennen
  if (top && !job && pending) start(() => watchResult(pending.id, "", true));
  if (!top) {
    window.addEventListener("message", (e) => {
      if (frameStarted || e.source !== window.parent) return;
      if (e.data && e.data.ciqfill && typeof e.data.ciqfill.m === "string") { frameStarted = true; start(() => run(e.data.ciqfill, true)); }
    });
  }

  // ---------------------------------------------------------------- Brücke zur Posten-Seite
  // Auf der Posten-Seite: erledigte Formulare melden, die Seite hakt sie dann selbst ab.
  start(() => {
    if (!document.querySelector('meta[name="ciq-posten"]') || typeof GM === "undefined" || !GM.getValue) return;
    const push = async () => {
      try {
        const list = JSON.parse((await GM.getValue("ciq_done", "[]")) || "[]");
        window.postMessage({ ciqDoneList: list, ciqScript: "1.4" }, "*");
      } catch (e) {}
    };
    push();
    setInterval(push, 3000);
    document.addEventListener("visibilitychange", push);
  });
})();
