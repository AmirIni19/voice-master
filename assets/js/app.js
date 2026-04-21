(function () {
  "use strict";

  const STORAGE_KEY = "negar_stt_history_v4";
  const SMART_SETTINGS_KEY = "negar_smart_settings_v1";
  const MAX_HISTORY = 20;

  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  const dom = {
    recBtn: document.getElementById("recBtn"),
    btnWrap: document.getElementById("btnWrap"),
    timerEl: document.getElementById("timer"),
    statusEl: document.getElementById("status"),
    transcriptBox: document.getElementById("transcriptBox"),
    interimLive: document.getElementById("interimLive"),
    interimBlock: document.getElementById("interimBlock"),
    confirmInterimBtn: document.getElementById("confirmInterimBtn"),
    primeMicBtn: document.getElementById("primeMicBtn"),
    noSupport: document.getElementById("noSupport"),
    wordCount: document.getElementById("wordCount"),
    charCount: document.getElementById("charCount"),
    historyList: document.getElementById("historyList"),
    clearAllHistoryBtn: document.getElementById("clearAllHistoryBtn"),
    toastEl: document.getElementById("toast"),

    quickFixBtn: document.getElementById("quickFixBtn"),
    splitSentenceBtn: document.getElementById("splitSentenceBtn"),
    copyTranscriptBtn: document.getElementById("copyTranscriptBtn"),
    downloadTranscriptBtn: document.getElementById("downloadTranscriptBtn"),
    clearTranscriptBtn: document.getElementById("clearTranscriptBtn"),
    smartNumberToggle: document.getElementById("smartNumberToggle"),
    smartTechToggle: document.getElementById("smartTechToggle"),
    autoSentenceToggle: document.getElementById("autoSentenceToggle"),
    customReplacements: document.getElementById("customReplacements"),
    saveSmartSettingsBtn: document.getElementById("saveSmartSettingsBtn"),
    extractInfoBtn: document.getElementById("extractInfoBtn"),
    copyInfoJsonBtn: document.getElementById("copyInfoJsonBtn"),
    entityPanel: document.getElementById("entityPanel"),

    customerName: document.getElementById("customerName"),
    ticketId: document.getElementById("ticketId"),
    toneSelect: document.getElementById("toneSelect"),
    purposeSelect: document.getElementById("purposeSelect"),
    generateReplyBtn: document.getElementById("generateReplyBtn"),
    copyReplyBtn: document.getElementById("copyReplyBtn"),
    clearReplyBtn: document.getElementById("clearReplyBtn"),
    useTranscriptBtn: document.getElementById("useTranscriptBtn"),
    replyBox: document.getElementById("replyBox"),
  };

  let recognition = null;
  let running = false;
  let shouldRestart = false;
  let finalText = "";
  let interimText = "";
  /** جمع نهایی‌های تشخیص که هنوز کاربر تایید نکرده */
  let uncommittedFinals = "";
  let seconds = 0;
  let timerId = null;
  let toastTimer = null;
  let micPrimed = false;
  let smartSettings = {
    numberToDigit: true,
    techNormalize: true,
    autoSentenceSplit: true,
    replacements: "",
  };
  let extractedInfo = null;

  init();

  function init() {
    if (!SpeechRecognition) {
      dom.noSupport.classList.add("on");
      dom.recBtn.disabled = true;
      setStatus("این مرورگر پشتیبانی نمی‌کند", "err");
    } else {
      dom.recBtn.addEventListener("click", toggleRecord);
      dom.primeMicBtn.addEventListener("click", primeMicrophone);
      dom.quickFixBtn.addEventListener("click", removeLastSentence);
      dom.splitSentenceBtn.addEventListener("click", splitSentencesNow);
      dom.confirmInterimBtn.addEventListener("click", confirmInterimAndAppend);
      dom.copyTranscriptBtn.addEventListener("click", copyTranscript);
      dom.downloadTranscriptBtn.addEventListener("click", downloadTranscript);
      dom.clearTranscriptBtn.addEventListener("click", clearTranscript);
      dom.transcriptBox.addEventListener("input", onManualEdit);
      dom.saveSmartSettingsBtn.addEventListener("click", saveSmartSettings);
      document.addEventListener("keydown", onGlobalShortcuts);
      setStatus("آماده ضبط");
      void hydrateMicPermissionState();
    }

    dom.generateReplyBtn.addEventListener("click", generateProfessionalReply);
    dom.copyReplyBtn.addEventListener("click", copyReply);
    dom.clearReplyBtn.addEventListener("click", clearReply);
    dom.useTranscriptBtn.addEventListener("click", useTranscriptInReply);
    dom.extractInfoBtn.addEventListener("click", extractAndRenderInfo);
    dom.copyInfoJsonBtn.addEventListener("click", copyExtractedInfoJson);
    dom.clearAllHistoryBtn.addEventListener("click", clearAllHistory);

    loadSmartSettings();
    renderHistory();
    updateCounts();
    updateConfirmInterimButton();
  }

  function loadSmartSettings() {
    try {
      const raw = localStorage.getItem(SMART_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        smartSettings.numberToDigit = parsed.numberToDigit !== false;
        smartSettings.techNormalize = parsed.techNormalize !== false;
        smartSettings.autoSentenceSplit = parsed.autoSentenceSplit !== false;
        smartSettings.replacements = String(parsed.replacements || "");
      }
    } catch (_) {}

    dom.smartNumberToggle.checked = smartSettings.numberToDigit;
    dom.smartTechToggle.checked = smartSettings.techNormalize;
    dom.autoSentenceToggle.checked = smartSettings.autoSentenceSplit;
    dom.customReplacements.value = smartSettings.replacements;
  }

  function saveSmartSettings() {
    smartSettings = {
      numberToDigit: dom.smartNumberToggle.checked,
      techNormalize: dom.smartTechToggle.checked,
      autoSentenceSplit: dom.autoSentenceToggle.checked,
      replacements: dom.customReplacements.value || "",
    };
    localStorage.setItem(SMART_SETTINGS_KEY, JSON.stringify(smartSettings));
    showToast("تنظیمات دقت ذخیره شد");
  }

  function createRecognition() {
    const instance = new SpeechRecognition();
    instance.lang = "fa-IR";
    instance.continuous = true;
    instance.interimResults = true;
    instance.maxAlternatives = 3;
    instance.onresult = onResult;
    instance.onerror = onError;
    instance.onend = function () {
      if (shouldRestart) {
        try {
          instance.start();
        } catch (_) {
          stopRecord(false);
        }
      }
    };
    return instance;
  }

  function onResult(e) {
    let finalsPart = "";
    let interimPart = "";
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      const text = pickBestAlternative(e.results[i]);
      if (e.results[i].isFinal) {
        finalsPart += applySmartProcessing(text, false).trim() + " ";
      } else {
        interimPart = applySmartProcessing(text, false);
      }
    }
    uncommittedFinals += finalsPart;
    interimText = (uncommittedFinals + interimPart).replace(/\s+/g, " ").trim();
    dom.interimLive.textContent = interimText || "";
    if (dom.interimBlock) {
      dom.interimBlock.classList.toggle("interim-dock--live", Boolean(interimText.trim()));
    }
    updateConfirmInterimButton();
    updateCounts();
    setStatus("در حال گوش دادن...", "active");
  }

  function onError(e) {
    const messages = {
      "not-allowed": "دسترسی میکروفون رد شد.",
      "audio-capture": "میکروفون پیدا نشد.",
      network: "اختلال شبکه رخ داد.",
      "no-speech": "صدایی دریافت نشد.",
    };
    setStatus(messages[e.error] || "خطا: " + e.error, "err");
    showToast("ضبط متوقف شد");
    stopRecord(false);
  }

  function pickBestAlternative(result) {
    if (!result || !result.length) return "";
    if (result.length === 1) return result[0].transcript || "";

    const replacementKeys = parseReplacementPairs(smartSettings.replacements).map(function (item) {
      return item.from.toLowerCase();
    });

    let bestText = result[0].transcript || "";
    let bestScore = -Infinity;

    for (let i = 0; i < result.length; i += 1) {
      const candidate = result[i].transcript || "";
      const score = scoreCandidate(candidate, replacementKeys);
      if (score > bestScore) {
        bestScore = score;
        bestText = candidate;
      }
    }
    return bestText;
  }

  function scoreCandidate(text, replacementKeys) {
    let score = 0;
    const normalized = String(text || "").toLowerCase();

    if (/[a-z]/i.test(normalized)) score += 2;
    if (/\d|[۰-۹]/.test(normalized)) score += 2;
    if (smartSettings.techNormalize) {
      if (/ای پی آی|api|سی آر ام|crm|او تی پی|otp|اس ام اس|sms/i.test(normalized)) {
        score += 3;
      }
    }
    replacementKeys.forEach(function (key) {
      if (key && normalized.includes(key)) score += 2;
    });
    score += Math.min(normalized.length / 60, 1);

    return score;
  }

  function applySmartProcessing(text, forFinalChunk) {
    let output = String(text || "");
    output = output.replace(/ي/g, "ی").replace(/ك/g, "ک");

    if (smartSettings.techNormalize) {
      output = applyTechNormalization(output);
    }

    output = applyCustomReplacements(output, smartSettings.replacements);

    if (smartSettings.numberToDigit) {
      output = convertFaNumberWordsToDigits(output);
      output = normalizeDigits(output);
    }

    output = output.replace(/\s+/g, " ").trim();
    if (smartSettings.autoSentenceSplit && forFinalChunk) {
      output = autoSplitSentences(output);
    }
    return output;
  }

  function applyTechNormalization(text) {
    const rules = [
      [/(ای[\s‌-]*پی[\s‌-]*آی|api)/gi, "API"],
      [/(سی[\s‌-]*آر[\s‌-]*ام|crm)/gi, "CRM"],
      [/(او[\s‌-]*تی[\s‌-]*پی|otp)/gi, "OTP"],
      [/(اس[\s‌-]*ام[\s‌-]*اس|sms)/gi, "SMS"],
      [/(یو[\s‌-]*آر[\s‌-]*ال|url)/gi, "URL"],
      [/(جی[\s‌-]*میل|gmail)/gi, "Gmail"],
      [/(واتس[\s‌-]*اپ|واتساپ|whatsapp)/gi, "WhatsApp"],
    ];
    let out = text;
    rules.forEach(function (item) {
      out = out.replace(item[0], item[1]);
    });
    return out;
  }

  function parseReplacementPairs(raw) {
    return String(raw || "")
      .split(/\r?\n/)
      .map(function (line) {
        return line.trim();
      })
      .filter(Boolean)
      .map(function (line) {
        const idx = line.indexOf("=");
        if (idx < 1) return null;
        return {
          from: line.slice(0, idx).trim(),
          to: line.slice(idx + 1).trim(),
        };
      })
      .filter(function (item) {
        return item && item.from && item.to;
      });
  }

  function applyCustomReplacements(text, rawPairs) {
    let output = text;
    const pairs = parseReplacementPairs(rawPairs);
    pairs.forEach(function (item) {
      const pattern = new RegExp(escapeRegExp(item.from), "gi");
      output = output.replace(pattern, item.to);
    });
    return output;
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function normalizeDigits(text) {
    const faDigits = "۰۱۲۳۴۵۶۷۸۹";
    const arDigits = "٠١٢٣٤٥٦٧٨٩";
    return String(text || "")
      .replace(/[۰-۹]/g, function (d) {
        return String(faDigits.indexOf(d));
      })
      .replace(/[٠-٩]/g, function (d) {
        return String(arDigits.indexOf(d));
      });
  }

  function convertFaNumberWordsToDigits(text) {
    const units = {
      صفر: 0, یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, نه: 9,
    };
    const teens = {
      ده: 10, یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15,
      شانزده: 16, هفده: 17, هجده: 18, نوزده: 19,
    };
    const tens = {
      بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90,
    };
    const hundreds = {
      صد: 100, دویست: 200, سیصد: 300, چهارصد: 400, پانصد: 500,
      ششصد: 600, هفتصد: 700, هشتصد: 800, نهصد: 900,
    };

    const tokens = Object.keys(units)
      .concat(Object.keys(teens))
      .concat(Object.keys(tens))
      .concat(Object.keys(hundreds))
      .concat(["هزار", "و"]);

    const phraseRegex = new RegExp("(?:\\b(?:" + tokens.join("|") + ")\\b[\\s‌]*){1,}", "g");

    return String(text || "").replace(phraseRegex, function (phrase) {
      const parts = phrase.trim().split(/\s+/).filter(function (x) { return x && x !== "و"; });
      if (!parts.length) return phrase;

      let total = 0;
      let current = 0;
      let hasNumber = false;

      parts.forEach(function (token) {
        if (Object.prototype.hasOwnProperty.call(units, token)) {
          current += units[token];
          hasNumber = true;
          return;
        }
        if (Object.prototype.hasOwnProperty.call(teens, token)) {
          current += teens[token];
          hasNumber = true;
          return;
        }
        if (Object.prototype.hasOwnProperty.call(tens, token)) {
          current += tens[token];
          hasNumber = true;
          return;
        }
        if (Object.prototype.hasOwnProperty.call(hundreds, token)) {
          current += hundreds[token];
          hasNumber = true;
          return;
        }
        if (token === "هزار") {
          hasNumber = true;
          if (current === 0) current = 1;
          total += current * 1000;
          current = 0;
        }
      });

      if (!hasNumber) return phrase;
      return String(total + current);
    });
  }

  function autoSplitSentences(text) {
    let output = String(text || "").trim();
    if (!output) return "";

    output = output
      .replace(/\s+([،.!?\u061F])/g, "$1")
      .replace(/([.!?\u061F])([^\s\n])/g, "$1 $2")
      .replace(/\s+/g, " ");

    const softBoundaries = [
      " اما ",
      " ولی ",
      " سپس ",
      " بعد ",
      " در نتیجه ",
      " بنابراین ",
      " لطفا ",
      " خواهش می کنم ",
      " خواهش میکنم ",
    ];

    softBoundaries.forEach(function (marker) {
      const safe = marker.trim();
      const pattern = new RegExp("\\s" + escapeRegExp(safe) + "\\s", "g");
      output = output.replace(pattern, ". " + safe + " ");
    });

    if (!/[.!?\u061F]$/.test(output)) {
      output += ".";
    }

    return output.replace(/\.\s*\./g, ".").replace(/\s+/g, " ").trim();
  }

  function splitSentencesNow() {
    const text = getTranscriptText();
    if (!text) {
      showToast("متنی برای تفکیک وجود ندارد");
      return;
    }
    const separated = autoSplitSentences(text)
      .replace(/([.!?\u061F])\s+/g, "$1\n");
    dom.transcriptBox.value = separated.trim();
    finalText = dom.transcriptBox.value;
    updateCounts();
    showToast("جملات تفکیک شد");
  }

  function extractSpecialInfo(text) {
    const raw = String(text || "");
    const phoneMatches = raw.match(/(?:\+98|0098|0)?9\d{9}/g) || [];
    const emailMatches = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    const urlMatches = raw.match(/https?:\/\/[^\s]+|www\.[^\s]+/gi) || [];
    const ticketMatches = raw.match(/(?:#\d{3,}|تیکت\s*[:\-]?\s*\d{3,})/g) || [];
    const amountMatches = raw.match(/\d[\d,]*(?:\.\d+)?\s*(?:تومان|ریال|tom[a-z]*)/gi) || [];
    const orderMatches = raw.match(/(?:order|invoice|سفارش|شماره سفارش)\s*[:\-]?\s*[A-Z0-9\-]{3,}/gi) || [];

    return {
      phones: uniqueList(phoneMatches),
      emails: uniqueList(emailMatches),
      urls: uniqueList(urlMatches),
      tickets: uniqueList(ticketMatches),
      amounts: uniqueList(amountMatches),
      orders: uniqueList(orderMatches),
    };
  }

  function uniqueList(list) {
    return Array.from(new Set((list || []).map(function (x) { return String(x).trim(); }).filter(Boolean)));
  }

  function renderExtractedInfo(info) {
    const groups = [
      { key: "phones", title: "شماره موبایل" },
      { key: "emails", title: "ایمیل" },
      { key: "urls", title: "لینک" },
      { key: "tickets", title: "شماره تیکت" },
      { key: "amounts", title: "مبالغ" },
      { key: "orders", title: "کد سفارش" },
    ];

    const hasAny = groups.some(function (g) { return (info[g.key] || []).length > 0; });
    if (!hasAny) {
      dom.entityPanel.innerHTML = "<p class='entity-empty'>مورد قابل استخراجی پیدا نشد.</p>";
      return;
    }

    dom.entityPanel.innerHTML = groups.map(function (g) {
      const items = info[g.key] || [];
      if (!items.length) return "";
      const pills = items.map(function (item) {
        return "<span class='entity-pill'>" + escapeHtml(item) + "</span>";
      }).join("");
      return (
        "<div class='entity-group'>" +
          "<div class='entity-title'>" + g.title + "</div>" +
          "<div class='entity-items'>" + pills + "</div>" +
        "</div>"
      );
    }).join("");
  }

  function extractAndRenderInfo() {
    const text = getTranscriptText();
    if (!text) {
      showToast("ابتدا متن را وارد یا ضبط کنید");
      return;
    }
    extractedInfo = extractSpecialInfo(text);
    renderExtractedInfo(extractedInfo);
    showToast("اطلاعات خاص استخراج شد");
  }

  function copyExtractedInfoJson() {
    if (!extractedInfo) {
      extractAndRenderInfo();
      if (!extractedInfo) return;
    }
    const json = JSON.stringify(extractedInfo, null, 2);
    navigator.clipboard.writeText(json).then(function () {
      showToast("JSON کپی شد");
    }).catch(function () {
      showToast("کپی JSON انجام نشد");
    });
  }

  function toggleRecord() {
    if (running) stopRecord(true);
    else void startRecord();
  }

  async function startRecord() {
    if (running) return;
    const ready = await ensureMicrophoneReady();
    if (!ready) return;

    recognition = createRecognition();
    shouldRestart = true;
    try {
      recognition.start();
    } catch (_) {
      setStatus("شروع ضبط ممکن نیست. یک لحظه بعد دوباره تلاش کنید.", "err");
      return;
    }
    running = true;
    seconds = 0;
    updateTimer();
    timerId = setInterval(function () {
      seconds += 1;
      updateTimer();
    }, 1000);

    dom.recBtn.classList.add("recording");
    dom.btnWrap.classList.add("recording");
    dom.timerEl.classList.add("on");
    setStatus("در حال گوش دادن... برای توقف دوباره کلیک کنید", "active");
    showToast("ضبط شروع شد");
  }

  function stopRecord(saveSnapshot) {
    if (!running && !recognition) return;
    shouldRestart = false;
    running = false;
    if (recognition) {
      try {
        recognition.stop();
      } catch (_) {}
      recognition = null;
    }
    clearInterval(timerId);
    timerId = null;
    dom.recBtn.classList.remove("recording");
    dom.btnWrap.classList.remove("recording");
    dom.timerEl.classList.remove("on");
    setStatus("ضبط متوقف شد", "ok");
    if (saveSnapshot) persistHistory(getTranscriptText());
  }

  function updateTimer() {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    dom.timerEl.textContent = m + ":" + String(s).padStart(2, "0");
  }

  async function ensureMicrophoneReady() {
    if (micPrimed) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(function (track) {
        track.stop();
      });
      micPrimed = true;
      dom.primeMicBtn.textContent = "میکروفون فعال شد";
      dom.primeMicBtn.disabled = true;
      setStatus("مجوز میکروفون ثبت شد", "ok");
      return true;
    } catch (_) {
      setStatus("دسترسی میکروفون لازم است", "err");
      showToast("لطفا دسترسی میکروفون را Allow کنید");
      return false;
    }
  }

  function primeMicrophone() {
    void ensureMicrophoneReady().then(function (ok) {
      if (ok) showToast("میکروفون یک‌بار فعال شد");
    });
  }

  async function hydrateMicPermissionState() {
    if (!navigator.permissions || !navigator.permissions.query) return;
    try {
      const status = await navigator.permissions.query({ name: "microphone" });
      if (status.state === "granted") {
        micPrimed = true;
        dom.primeMicBtn.textContent = "میکروفون فعال شد";
        dom.primeMicBtn.disabled = true;
      }
      status.onchange = function () {
        if (status.state === "granted") {
          micPrimed = true;
          dom.primeMicBtn.textContent = "میکروفون فعال شد";
          dom.primeMicBtn.disabled = true;
        } else {
          micPrimed = false;
          dom.primeMicBtn.textContent = "فعال‌سازی میکروفون (یک‌بار)";
          dom.primeMicBtn.disabled = false;
        }
      };
    } catch (_) {}
  }

  function appendFinalChunk(chunk) {
    const clean = String(chunk || "").trim();
    if (!clean) return;
    const current = dom.transcriptBox.value.trim();
    let chunkToAppend = clean;

    // Avoid duplicate chunk append when recognition restarts.
    if (current.endsWith(clean)) {
      return;
    }
    if (current && clean.startsWith(current.slice(-Math.min(14, current.length)))) {
      chunkToAppend = clean.replace(current.slice(-Math.min(14, current.length)), "").trim();
    }

    const merged = (current ? current + " " : "") + chunkToAppend;
    dom.transcriptBox.value = merged.replace(/\s+/g, " ").trim() + " ";
    finalText = dom.transcriptBox.value.trim();
  }

  function updateConfirmInterimButton() {
    if (!dom.confirmInterimBtn) return;
    const has = Boolean(String(interimText || "").trim());
    dom.confirmInterimBtn.disabled = !has;
    if (dom.interimBlock) {
      dom.interimBlock.classList.toggle("interim-dock--ready", has);
    }
  }

  function confirmInterimAndAppend() {
    const heard = String(interimText || "").trim();
    if (!heard) {
      showToast("ابتدا صحبت کنید تا متن اینجا ظاهر شود");
      return;
    }

    appendFinalChunk(applySmartProcessing(heard, true));
    interimText = "";
    uncommittedFinals = "";
    dom.interimLive.textContent = "";
    if (dom.interimBlock) {
      dom.interimBlock.classList.remove("interim-dock--live", "interim-dock--ready");
    }
    updateConfirmInterimButton();
    updateCounts();
    setStatus("تایید شد — ادامه دهید", "ok");
    showToast("به متن اصلی رفت");
    dom.transcriptBox.focus();
    try {
      dom.transcriptBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (_) {}
  }

  function getTranscriptText() {
    return dom.transcriptBox.value.trim();
  }

  function onManualEdit() {
    finalText = getTranscriptText();
    updateCounts();
  }

  function updateCounts() {
    const text = getTranscriptText();
    const words = text ? text.split(/\s+/).length : 0;
    const chars = text.length;
    dom.wordCount.textContent = "کلمات: " + words;
    dom.charCount.textContent = "کاراکتر: " + chars;
  }

  function setStatus(text, type) {
    dom.statusEl.textContent = text;
    dom.statusEl.className = "status";
    if (type) dom.statusEl.classList.add(type);
  }

  function showToast(text) {
    dom.toastEl.textContent = text;
    dom.toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      dom.toastEl.classList.remove("on");
    }, 1700);
  }

  function copyTranscript() {
    const text = getTranscriptText();
    if (!text) return showToast("متنی برای کپی وجود ندارد");
    navigator.clipboard
      .writeText(text)
      .then(function () {
        showToast("متن خام کپی شد");
      })
      .catch(function () {
        showToast("کپی انجام نشد");
      });
  }

  function downloadTranscript() {
    const text = getTranscriptText();
    if (!text) return showToast("متنی برای دانلود وجود ندارد");
    downloadText(text, "transcript-fa-" + Date.now() + ".txt");
    showToast("فایل متن خام دانلود شد");
  }

  function clearTranscript() {
    finalText = "";
    interimText = "";
    uncommittedFinals = "";
    extractedInfo = null;
    dom.transcriptBox.value = "";
    dom.interimLive.textContent = "";
    if (dom.interimBlock) {
      dom.interimBlock.classList.remove("interim-dock--live", "interim-dock--ready");
    }
    updateConfirmInterimButton();
    dom.entityPanel.innerHTML = "<p class='entity-empty'>هنوز استخراج نشده.</p>";
    updateCounts();
    setStatus("متن خام پاک شد");
    showToast("پاک شد");
  }

  function removeLastSentence() {
    const text = getTranscriptText();
    if (!text) return showToast("متنی برای اصلاح وجود ندارد");

    const trimmed = text.replace(/\s+$/, "");
    let updated = trimmed.replace(/[\s\S]*([.!?\u061F]+)\s*$/, "");
    if (updated === trimmed) {
      const words = trimmed.split(/\s+/);
      words.splice(Math.max(0, words.length - 3), 3);
      updated = words.join(" ");
    }
    dom.transcriptBox.value = updated.trim();
    finalText = dom.transcriptBox.value;
    updateCounts();
    setStatus("آخرین بخش حذف شد", "ok");
    showToast("اصلاح سریع انجام شد");
  }

  function isTypingContext() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function onGlobalShortcuts(e) {
    if (e.code === "Space") {
      if (isTypingContext()) return;
      e.preventDefault();
      toggleRecord();
      return;
    }
    if (e.code === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (isTypingContext()) return;
      if (!dom.confirmInterimBtn || dom.confirmInterimBtn.disabled) return;
      e.preventDefault();
      confirmInterimAndAppend();
    }
  }

  function downloadText(text, filename) {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function persistHistory(text) {
    if (!text) return;
    const items = readHistory();
    items.unshift({
      id: Date.now(),
      text: text.slice(0, 4000),
      createdAt: new Date().toLocaleString("fa-IR"),
    });
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY)),
    );
    renderHistory();
  }

  function readHistory() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch (_) {
      return [];
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function renderHistory() {
    const items = readHistory();
    if (!items.length) {
      dom.historyList.innerHTML =
        "<div class='history-empty'>هنوز آیتمی ذخیره نشده است.</div>";
      return;
    }

    dom.historyList.innerHTML = items
      .map(function (item) {
        return (
          "<div class='history-item'>" +
          "<div class='history-time'>" +
          item.createdAt +
          "</div>" +
          "<div class='history-text'>" +
          escapeHtml(item.text) +
          "</div>" +
          "<div class='history-actions'>" +
          "<button type='button' onclick='window.NegarApp.useHistory(" +
          item.id +
          ")'>استفاده</button>" +
          "<button type='button' onclick='window.NegarApp.copyHistory(" +
          item.id +
          ")'>کپی</button>" +
          "<button type='button' onclick='window.NegarApp.removeHistory(" +
          item.id +
          ")'>حذف</button>" +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function clearAllHistory() {
    localStorage.removeItem(STORAGE_KEY);
    renderHistory();
    showToast("کل تاریخچه حذف شد");
  }

  function normalizePersianText(raw) {
    let text = String(raw || "").trim();
    if (!text) return "";

    const replacements = [
      [/ي/g, "ی"],
      [/ك/g, "ک"],
      [/\s+/g, " "],
      [/میخوام/g, "مایلم"],
      [/می خوام/g, "مایلم"],
      [/نمیدونم/g, "اطمینان ندارم"],
      [/نمیشه/g, "امکان‌پذیر نیست"],
      [/درست نمیشه/g, "مساله همچنان پابرجاست"],
      [/خراب/g, "دچار اختلال"],
      [/اوکی/g, "تایید شد"],
      [/باشه/g, "بسیار خوب"],
      [/مرسی/g, "سپاسگزارم"],
      [/ممنون/g, "سپاسگزارم"],
    ];

    replacements.forEach(function (item) {
      text = text.replace(item[0], item[1]);
    });

    if (!/[.!?\u061F]$/.test(text)) text += ".";
    return text;
  }

  function buildTemplate(data) {
    const namePart = data.customerName
      ? "جناب " + data.customerName + "،"
      : "کاربر گرامی،";
    const ticketPart = data.ticketId ? " (تیکت " + data.ticketId + ")" : "";

    const intros = {
      formal: "با سلام و احترام",
      friendly: "سلام و وقت بخیر",
      short: "سلام",
    };

    const empathy = {
      formal: "از اینکه این موضوع را با ما مطرح کردید سپاسگزاریم.",
      friendly: "از پیام شما ممنونیم و موضوع را کامل بررسی کردیم.",
      short: "موضوع شما بررسی شد.",
    };

    const purposeText = {
      reply: "در خصوص درخواست شما، جمع‌بندی بررسی به شرح زیر است:",
      followup: "برای پیگیری درخواست شما، آخرین وضعیت به این صورت است:",
      apology:
        "ابتدا بابت تجربه نامطلوب ایجاد شده صمیمانه عذرخواهی می‌کنیم. نتیجه بررسی به شرح زیر است:",
    };

    const actionLine = {
      formal:
        "در صورت نیاز، خوشحال می‌شویم جزئیات تکمیلی را دریافت و سریع‌تر اقدام کنیم.",
      friendly:
        "اگر نیاز بود، با جزئیات بیشتر پاسخ بدهید تا سریع‌تر پیگیری کنیم.",
      short: "در صورت نیاز، اطلاعات بیشتر ارسال کنید.",
    };

    const closeLine = {
      formal: "با احترام، تیم پشتیبانی",
      friendly: "ارادتمند، تیم پشتیبانی",
      short: "تیم پشتیبانی",
    };

    return [
      intros[data.tone],
      "",
      namePart + ticketPart,
      empathy[data.tone],
      purposeText[data.purpose],
      "",
      "شرح موضوع: " + data.cleanedText,
      "",
      actionLine[data.tone],
      closeLine[data.tone],
    ].join("\n");
  }

  function generateProfessionalReply() {
    const source = getTranscriptText();
    if (!source) {
      showToast("ابتدا متن خام را تولید یا وارد کنید");
      return;
    }

    const data = {
      customerName: dom.customerName.value.trim(),
      ticketId: dom.ticketId.value.trim(),
      tone: dom.toneSelect.value,
      purpose: dom.purposeSelect.value,
      cleanedText: normalizePersianText(applySmartProcessing(source, true)),
    };

    dom.replyBox.value = buildTemplate(data);
    showToast("پاسخ حرفه‌ای ساخته شد");
  }

  function copyReply() {
    const text = dom.replyBox.value.trim();
    if (!text) return showToast("پاسخی برای کپی وجود ندارد");
    navigator.clipboard
      .writeText(text)
      .then(function () {
        showToast("پاسخ نهایی کپی شد");
      })
      .catch(function () {
        showToast("کپی انجام نشد");
      });
  }

  function clearReply() {
    dom.replyBox.value = "";
    showToast("پاسخ پاک شد");
  }

  function useTranscriptInReply() {
    const text = getTranscriptText();
    if (!text) return showToast("متن خام خالی است");
    dom.replyBox.value = text;
    showToast("متن خام در بخش پاسخ قرار گرفت");
  }

  window.NegarApp = {
    useHistory: function (id) {
      const item = readHistory().find(function (x) {
        return x.id === id;
      });
      if (!item) return;
      finalText = item.text;
      interimText = "";
      uncommittedFinals = "";
      dom.transcriptBox.value = item.text;
      dom.interimLive.textContent = "";
      if (dom.interimBlock) {
        dom.interimBlock.classList.remove("interim-dock--live", "interim-dock--ready");
      }
      updateConfirmInterimButton();
      updateCounts();
      setStatus("متن از تاریخچه بارگذاری شد", "ok");
      showToast("متن بازیابی شد");
    },
    copyHistory: function (id) {
      const item = readHistory().find(function (x) {
        return x.id === id;
      });
      if (!item) return;
      navigator.clipboard
        .writeText(item.text)
        .then(function () {
          showToast("متن تاریخچه کپی شد");
        })
        .catch(function () {
          showToast("کپی انجام نشد");
        });
    },
    removeHistory: function (id) {
      const items = readHistory().filter(function (x) {
        return x.id !== id;
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      renderHistory();
      showToast("آیتم حذف شد");
    },
  };
})();
