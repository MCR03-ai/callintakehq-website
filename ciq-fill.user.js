// ==UserScript==
// @name         CallIntakeHQ Formular-Ausfüller
// @namespace    callintakehq
// @version      1.0
// @description  Füllt Kontaktformulare aus, die über die Posten-Seite geöffnet werden. Captcha löst Moritz selbst; danach wird automatisch abgeschickt.
// @match        *://*/*
// @run-at       document-start
// @grant        none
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
  let job = null;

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
  const labelOf = (el) => {
    let t = "";
    if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) t += l.innerText; }
    const p = el.closest("label"); if (p) t += " " + p.innerText;
    if (el.getAttribute("aria-label")) t += " " + el.getAttribute("aria-label");
    const w = el.closest(".gfield, .wpforms-field, .form-group, .elementor-field-group, .field, .hs-form-field, p, div");
    if (!t.trim() && w) t = w.innerText.slice(0, 120);
    return (t || "").replace(/\s+/g, " ").trim().slice(0, 120);
  };
  const desc = (el) => [el.name, el.id, el.placeholder, labelOf(el)].join(" ").toLowerCase();
  const opt = (sel, re) => [...sel.options].find((o) => o.text.trim() && re.test(o.text.trim()));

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
    for (const f of document.querySelectorAll("form")) {
      const els = [...f.querySelectorAll("input, textarea, select")].filter(vis);
      if (!els.length) continue;
      let s = els.length;
      if (f.querySelector("textarea")) s += 10;
      if (els.some((e) => e.type === "email" || /e-?mail/i.test(desc(e)))) s += 5;
      if (/search/i.test(f.getAttribute("role") || "") || f.querySelector('input[type="search"]')) s -= 20;
      if (s > score) { score = s; best = f; }
    }
    return best;
  }

  function fillForm(form, subject, message) {
    const missing = [];
    let msgDone = false, n = 0;
    const radiosDone = new Set();
    for (const el of form.querySelectorAll("input, textarea, select")) {
      const type = (el.type || "").toLowerCase(), tag = el.tagName.toLowerCase();
      if (!vis(el) || ["submit", "button", "image", "reset", "search", "hidden", "file", "password"].includes(type)) continue;
      if (el.name && /g-recaptcha|h-captcha|cf-turnstile/.test(el.name)) continue;
      const d = desc(el);
      const req = el.required || el.getAttribute("aria-required") === "true" || /\*/.test(labelOf(el));
      const fillTxt = (v) => { if (!el.value) { setVal(el, v); n++; } };
      if (tag === "textarea" || (["text", ""].includes(type) && !msgDone && /message|comment|how can we help|details|question|inquiry|describe/.test(d))) {
        if (!msgDone) { fillTxt(message); msgDone = true; }
      } else if (tag === "select") {
        let o = null;
        if (/\bstate\b|province/.test(d)) o = opt(el, /^(texas|tx)$/i);
        else if (/country/.test(d)) o = opt(el, /^(united states|usa|us|united states of america)$/i);
        else if (/hear|referr|source|find us/.test(d)) o = opt(el, /website|internet|online|google|search|other/i);
        else if (/contact (method|preference)|prefer/.test(d)) o = opt(el, /e-?mail/i);
        if (!o) o = opt(el, /^(other|general|general (question|inquiry)|question|inquiry|something else|business|partnership|vendor|other inquiry)/i);
        if (o && el.selectedIndex <= 0) { setVal(el, o.value); n++; } else if (!o && req) missing.push(labelOf(el) || el.name);
      } else if (type === "checkbox") {
        if (/consent|agree|privacy|terms|policy|accept|contact me|permission|acknowledge|human|i understand/.test(d)) { check(el); n++; }
        else if (req) missing.push(labelOf(el) || el.name);
      } else if (type === "radio") {
        const key = el.name || labelOf(el);
        if (radiosDone.has(key)) continue;
        if (/e-?mail/i.test((el.value || "") + " " + labelOf(el))) { check(el); radiosDone.add(key); n++; }
        else if (req && !form.querySelector('input[type="radio"][name="' + CSS.escape(el.name) + '"]:checked')) {
          missing.push(labelOf(el) || el.name); radiosDone.add(key);
        }
      } else if (type === "email" || /e-?mail/.test(d)) fillTxt(P.email);
      else if (["date", "datetime-local", "time", "month", "week"].includes(type)) { if (req) missing.push(labelOf(el)); }
      else if (/first|fname|given/.test(d)) fillTxt(P.first);
      else if (/last|lname|surname|family/.test(d)) fillTxt(P.last);
      else if (/company|business|organi[sz]ation/.test(d)) fillTxt(P.company);
      else if (/subject|topic|regarding/.test(d)) fillTxt(subject);
      else if (/website|\burl\b|web site/.test(d)) fillTxt(P.website);
      else if (type === "tel" || /phone|\btel\b|mobile|cell/.test(d)) fillTxt(P.phone);
      else if (/service|job|property|project|install|appointment|vehicle|pet/.test(d) && /zip|postal|address|street|city|date|time|location/.test(d)) { if (req) missing.push(labelOf(el)); }
      else if (/\bzip\b|postal|post code|postcode/.test(d)) fillTxt(P.zip);
      else if (/\bcity\b|\btown\b/.test(d)) fillTxt(P.city);
      else if (/\bstate\b/.test(d)) fillTxt(P.state);
      else if (/address|street/.test(d)) fillTxt(P.street);
      else if (/hear|referr|how did you find/.test(d)) fillTxt(P.heard);
      else if (/\bname\b|your-name|full.?name|contact.?name|^name/.test(d)) fillTxt(P.full);
      else if (req && !el.value) missing.push(labelOf(el) || el.name);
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

  function watchCaptcha(form, btn) {
    let fired = false, cancel = false;
    const tokens = () => [...form.querySelectorAll(TOKEN_SEL), ...document.querySelectorAll(TOKEN_SEL)];
    const iv = setInterval(() => {
      if (fired) return;
      if (tokens().some((t) => t.value && t.value.length > 20)) {
        fired = true; clearInterval(iv);
        let s = 2;
        say("Captcha gelöst. Sende in " + s + " s – hier tippen zum Abbrechen", "#0b6e4f");
        banner.onclick = () => { cancel = true; say("Abgebrochen. Selbst auf Absenden tippen.", "#9a5b00"); };
        const t = setInterval(() => {
          if (cancel) { clearInterval(t); return; }
          s--;
          if (s > 0) { say("Captcha gelöst. Sende in " + s + " s – hier tippen zum Abbrechen"); return; }
          clearInterval(t);
          banner.onclick = null;
          markSent();
          if (btn) btn.click(); else if (form.requestSubmit) form.requestSubmit(); else form.submit();
          say("Abgeschickt. Zurück zur Posten-Seite und „Gepostet“ tippen.", "#0b6e4f");
        }, 1000);
      }
    }, 400);
  }

  function markSent() {
    try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s) { s.sent = true; sessionStorage.setItem(KEY, JSON.stringify(s)); } } catch (e) {}
  }

  function hasCaptcha(form) {
    const q = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile';
    return form.querySelector(q) || document.querySelector(q);
  }

  // ---------------------------------------------------------------- Ablauf
  function run(data, inFrame) {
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
      const btn = submitButton(form);
      const cap = hasCaptcha(form);
      form.scrollIntoView({ block: "center" });
      const capEl = form.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile');
      if (capEl) capEl.scrollIntoView({ block: "center" });
      let msg = "Ausgefüllt.";
      if (r.missing.length) msg += " Bitte noch selbst: " + r.missing.slice(0, 3).join(", ") + ".";
      msg += !cap ? " Kein Captcha zu sehen – bitte selbst auf Absenden tippen." :
        r.missing.length ? " Dann Captcha lösen und selbst auf Absenden tippen." : " Jetzt nur das Captcha lösen – danach geht's automatisch raus.";
      say(msg, r.missing.length ? "#9a5b00" : "#0b6e4f");
      if (inFrame) { try { window.parent.postMessage({ ciqdone: true }, "*"); } catch (e) {} }
      if (cap && !r.missing.length) watchCaptcha(form, btn);
    };
    attempt();
  }

  const start = (fn) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", fn) : fn());
  let frameDone = false, frameStarted = false;
  if (top && job) {
    window.addEventListener("message", (e) => { if (e.data && e.data.ciqdone) frameDone = true; });
    start(() => setTimeout(() => run(job, false), 300));
  }
  if (!top) {
    window.addEventListener("message", (e) => {
      if (frameStarted || e.source !== window.parent) return;
      if (e.data && e.data.ciqfill && typeof e.data.ciqfill.m === "string") { frameStarted = true; start(() => run(e.data.ciqfill, true)); }
    });
  }
})();
