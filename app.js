/* ============================================================
   Ofoq Academy — Interactive Learning Platform Engine (v3)
   • 6 Scientific Modules • 24 Deep Lessons • 6 Case Simulations
   • Strict Certificate Lock (100% Lessons + 6/6 Quizzes >= 75%)
   • Google Identity Services Sign-In + Google Drive Sheet Sync
   ============================================================ */

(function () {
  const CONFIG = Object.assign(
    {
      googleClientId: "",
      syncWebhookUrl: "",
      requireSignInForCourses: true,
      requireGoogleAuth: true,
      requireServerCertVerification: true,
      allowLocalPreviewAuth: true,
      programName: "أكاديمية أفق | برنامج المهارات القيادية والتحليلية",
      certMinLessonPct: 100,
      certMinQuizPassCount: 6,
      certQuizPassScore: 75,
    },
    window.OFOQ_CONFIG || {}
  );

  const STATE_PREFIX = "ofoq_academy_state_v3::";
  const LEGACY_V2_KEY = "ofoq_academy_state_v2";
  const LEGACY_V1_KEY = "ofoq_academy_state_v1";
  const AUTH_STORAGE_KEY = "ofoq_academy_auth_user_v3";
  const PROTECTED_VIEWS = ["player", "simulations", "media", "glossary", "progress"];
  const LOCK_SVG_SM =
    '<svg class="nav-lock-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

  const CURRICULUM = window.OFOQ_CURRICULUM || [];
  const SIMULATIONS = window.OFOQ_SIMULATIONS || {};

  // Flatten lessons & glossary terms
  const ALL_LESSONS = [];
  const LESSON_MAP = {};
  const MODULE_MAP = {};
  const ALL_GLOSSARY_TERMS = [];

  CURRICULUM.forEach((mod) => {
    MODULE_MAP[mod.id] = mod;
    mod.lessons.forEach((lesson) => {
      const enriched = Object.assign({}, lesson, {
        moduleTitle: mod.title,
        moduleShortTitle: mod.shortTitle,
        moduleNumber: mod.number,
        moduleCover: mod.cover,
      });
      ALL_LESSONS.push(enriched);
      LESSON_MAP[lesson.id] = enriched;
      (lesson.keyTerms || []).forEach((kt) => {
        ALL_GLOSSARY_TERMS.push({
          term: kt.term,
          en: kt.en,
          definition: kt.definition,
          moduleId: mod.id,
          moduleNumber: mod.number,
          moduleShortTitle: mod.shortTitle,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
        });
      });
    });
  });

  // Auth state
  function loadAuthUser() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.email) return parsed;
      }
    } catch (e) {}
    return null;
  }

  let authUser = loadAuthUser();
  let sessionIdToken = "";
  let gsiScriptRequested = false;
  let gsiInitialized = false;
  let pendingNavAfterAuth = null;

  function saveAuthUser(userObj) {
    authUser = userObj;
    try {
      if (userObj) localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userObj));
      else localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch (e) {}
  }

  function isGoogleModeActive() {
    return !!(CONFIG.googleClientId && CONFIG.googleClientId.trim());
  }

  function isSyncEnabled() {
    return !!(CONFIG.syncWebhookUrl && CONFIG.syncWebhookUrl.trim());
  }

  function isProductionTrackingActive() {
    return isGoogleModeActive() && isSyncEnabled();
  }

  function hasCourseAccess() {
    if (!CONFIG.requireSignInForCourses) return true;
    if (isGoogleModeActive()) {
      return !!(authUser && authUser.provider === "google" && authUser.email);
    }
    if (CONFIG.allowLocalPreviewAuth) {
      return !!(authUser && authUser.email);
    }
    return false;
  }

  function clearProtectedViewsDom() {
    const ids = [
      "sidebarModulesList",
      "lessonStage",
      "simSelectorGrid",
      "simWorkspace",
      "mediaLibraryGrid",
      "glossaryFilterTabs",
      "glossaryGrid",
      "glossaryReferencesList",
      "dashboardSummaryGrid",
      "dashboardModuleRows",
      "dashboardNotesList",
    ];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = "";
    });
  }

  function updateNavGateState() {
    const unlocked = hasCourseAccess();
    document.querySelectorAll(".nav-link[data-nav]").forEach((btn) => {
      const view = btn.dataset.nav;
      const isProtected = PROTECTED_VIEWS.includes(view);
      if (!isProtected) return;
      const baseLabel = btn.dataset.baseLabel || btn.textContent.trim();
      btn.dataset.baseLabel = baseLabel;
      btn.classList.toggle("nav-locked", !unlocked);
      if (!unlocked) {
        btn.innerHTML = `${LOCK_SVG_SM}<span>${escapeHtml(baseLabel)}</span>`;
        btn.title = "يتطلب تسجيل الدخول لفتح محتوى الكورسات";
      } else {
        btn.textContent = baseLabel;
        btn.removeAttribute("title");
      }
    });
  }

  function getActiveStorageKey() {
    const email = authUser && authUser.email ? authUser.email.trim().toLowerCase() : "guest";
    return `${STATE_PREFIX}${email}`;
  }

  function createEmptyState() {
    return {
      completed: {},
      quizScores: {},
      simulations: {},
      notes: {},
      exercises: {},
      lastLessonId: ALL_LESSONS[0] ? ALL_LESSONS[0].id : "m1-l1",
      certName: authUser && authUser.name ? authUser.name : "",
      certIssuedAt: "",
      certCode: "",
      serverCert: null,
      lastSyncedAt: "",
      playbackRate: 1,
    };
  }

  function loadState() {
    const key = getActiveStorageKey();
    try {
      const raw =
        localStorage.getItem(key) ||
        localStorage.getItem(LEGACY_V2_KEY) ||
        localStorage.getItem(LEGACY_V1_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          completed: parsed.completed || {},
          quizScores: parsed.quizScores || {},
          simulations: parsed.simulations || {},
          notes: parsed.notes || {},
          exercises: parsed.exercises || {},
          lastLessonId: parsed.lastLessonId || (ALL_LESSONS[0] ? ALL_LESSONS[0].id : "m1-l1"),
          certName: parsed.certName || (authUser && authUser.name ? authUser.name : ""),
          certIssuedAt: parsed.certIssuedAt || "",
          certCode: parsed.certCode || "",
          serverCert: parsed.serverCert || null,
          lastSyncedAt: parsed.lastSyncedAt || "",
          playbackRate: parsed.playbackRate || 1,
        };
      }
    } catch (e) {}
    return createEmptyState();
  }

  let state = loadState();
  let currentView = "overview";
  let currentLessonId = LESSON_MAP[state.lastLessonId] ? state.lastLessonId : ALL_LESSONS[0].id;
  let currentSimModuleId = "m1";
  let currentSimStageIdx = 0; // 0, 1, 2 or 3 (final debrief)
  let currentMediaFilter = "all";
  let currentGlossaryFilter = "all";
  let currentGlossaryQuery = "";
  let quizSelections = {};
  let quizSubmitted = {};
  let activeAudioEl = null;
  let syncDebounceTimer = null;

  function saveState(syncReason) {
    try {
      localStorage.setItem(getActiveStorageKey(), JSON.stringify(state));
    } catch (e) {}
    if (syncReason) {
      scheduleSyncToSheet(syncReason);
    }
  }

  // Toast helper
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }

  // ============================================================
  // STATS & STRICT CERTIFICATE ELIGIBILITY
  // ============================================================
  function getSimulationStats() {
    const modIds = CURRICULUM.map((m) => m.id).filter((id) => !!SIMULATIONS[id]);
    const total = modIds.length;
    const completedList = modIds
      .map((id) => state.simulations[id])
      .filter((s) => s && s.completed);
    const completedCount = completedList.length;
    const avgPct = completedCount
      ? Math.round(completedList.reduce((acc, s) => acc + (s.pct || 0), 0) / completedCount)
      : 0;
    return { total, completedCount, avgPct };
  }

  function getOverallStats() {
    const total = ALL_LESSONS.length;
    const completedCount = ALL_LESSONS.filter((l) => !!state.completed[l.id]).length;
    const pct = total ? Math.round((completedCount / total) * 100) : 0;
    const quizLessons = ALL_LESSONS.filter((l) => l.type === "quiz");
    const passedQuizzes = quizLessons.filter(
      (l) => state.quizScores[l.id] && state.quizScores[l.id].passed
    ).length;
    const scoredList = Object.values(state.quizScores);
    const avgQuiz = scoredList.length
      ? Math.round(scoredList.reduce((acc, s) => acc + s.pct, 0) / scoredList.length)
      : 0;
    const simStats = getSimulationStats();
    return {
      total,
      completedCount,
      pct,
      totalQuizzes: quizLessons.length,
      passedQuizzes,
      avgQuiz,
      totalSimulations: simStats.total,
      completedSimulations: simStats.completedCount,
      avgSimPct: simStats.avgPct,
    };
  }

  function getModuleStats(mod) {
    const total = mod.lessons.length;
    const done = mod.lessons.filter((l) => !!state.completed[l.id]).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const quizLesson = mod.lessons.find((l) => l.type === "quiz");
    const quizScore = quizLesson ? state.quizScores[quizLesson.id] : null;
    const simRecord = state.simulations[mod.id] || null;
    return { total, done, pct, quizScore, simRecord };
  }

  // Strict Gate: MUST finish 100% of lessons (24/24) AND pass ALL 6 quizzes (>=75%)
  function getCertificateEligibility() {
    const stats = getOverallStats();
    const lessonsOk = stats.completedCount === stats.total && stats.total > 0;
    const quizzesOk = stats.passedQuizzes === stats.totalQuizzes && stats.totalQuizzes > 0;
    const authRequired = !!CONFIG.requireGoogleAuth;
    const serverRequired = !!CONFIG.requireServerCertVerification;
    const trackingConfigured = isProductionTrackingActive();
    const authOk = !authRequired || !!(authUser && authUser.provider === "google");
    const serverCertOk =
      !serverRequired ||
      !!(
        trackingConfigured &&
        authOk &&
        state.serverCert &&
        state.serverCert.verified === true &&
        state.serverCert.certCode &&
        authUser &&
        state.serverCert.email === authUser.email.trim().toLowerCase()
      );
    const eligible = lessonsOk && quizzesOk && authOk && serverCertOk;

    const missingParts = [];
    if (!lessonsOk) {
      missingParts.push(`إتمام ${stats.total - stats.completedCount} درسًا متبقيًا (${stats.completedCount}/${stats.total})`);
    }
    if (!quizzesOk) {
      missingParts.push(`اجتياز ${stats.totalQuizzes - stats.passedQuizzes} اختبارات متبقية (${stats.passedQuizzes}/${stats.totalQuizzes})`);
    }
    if ((authRequired || serverRequired) && !trackingConfigured) {
      missingParts.push("إعداد الدخول بحساب جوجل وربط شيت Google Drive (غير مفعّل بعد في config.js)");
    } else if (!authOk) {
      missingParts.push("تسجيل الدخول بحساب جوجل الموثّق");
    } else if (!serverCertOk) {
      missingParts.push("مزامنة الدرجات وتأكيد الشهادة من خادم شيت المتابعة");
    }

    return {
      eligible,
      lessonsOk,
      quizzesOk,
      authRequired,
      serverRequired,
      trackingConfigured,
      authOk,
      serverCertOk,
      stats,
      missingSummary: missingParts.join(" + "),
    };
  }

  function computeCertCode(recipientName, email) {
    const seed = `${recipientName || ""}|${email || ""}|OFOQ-2026`;
    let hash = 20267;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) % 999999;
    }
    return `OFQ-${String(hash).padStart(6, "0")}`;
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatRemainingLessons(n) {
    if (n <= 0) return "أتممت جميع الدروس";
    if (n === 1) return "يتبقى درس واحد";
    if (n === 2) return "يتبقى درسان";
    if (n <= 10) return `يتبقى ${n} دروس`;
    return `يتبقى ${n} درسًا`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ============================================================
  // GOOGLE SIGN-IN (GIS) & GOOGLE DRIVE SHEET SYNC
  // ============================================================
  function decodeJwtPayload(jwt) {
    try {
      const part = jwt.split(".")[1];
      if (!part) return null;
      const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
      const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
      const jsonStr = decodeURIComponent(
        atob(padded)
          .split("")
          .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
          .join("")
      );
      return JSON.parse(jsonStr);
    } catch (e) {
      return null;
    }
  }

  function ensureGoogleGsiLoaded(onReady) {
    if (!isGoogleModeActive()) return;
    if (typeof window.location !== "undefined" && !window.location.protocol.startsWith("http")) {
      return;
    }
    if (window.google && window.google.accounts && window.google.accounts.id) {
      initGoogleGsi();
      if (onReady) onReady();
      return;
    }
    if (gsiScriptRequested) {
      const poll = setInterval(() => {
        if (window.google && window.google.accounts && window.google.accounts.id) {
          clearInterval(poll);
          initGoogleGsi();
          if (onReady) onReady();
        }
      }, 200);
      setTimeout(() => clearInterval(poll), 8000);
      return;
    }
    gsiScriptRequested = true;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      initGoogleGsi();
      if (onReady) onReady();
    };
    document.head.appendChild(script);
  }

  function initGoogleGsi() {
    if (gsiInitialized || !isGoogleModeActive()) return;
    if (!(window.google && window.google.accounts && window.google.accounts.id)) return;
    window.google.accounts.id.initialize({
      client_id: CONFIG.googleClientId.trim(),
      callback: handleGoogleCredentialResponse,
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    gsiInitialized = true;
  }

  function handleGoogleCredentialResponse(response) {
    if (!response || !response.credential) {
      showToast("تعذر إتمام تسجيل الدخول بحساب جوجل. يرجى المحاولة مجددًا.");
      return;
    }
    const payload = decodeJwtPayload(response.credential);
    if (!payload || !payload.email) {
      showToast("لم يتم استلام بيانات الحساب بشكل صحيح من جوجل.");
      return;
    }
    sessionIdToken = response.credential;
    const userObj = {
      provider: "google",
      sub: payload.sub || "",
      email: payload.email,
      name: payload.name || payload.email.split("@")[0],
      picture: payload.picture || "",
      signedInAt: new Date().toISOString(),
    };
    completeUserSignIn(userObj, "google_signin");
  }

  function completeUserSignIn(userObj, reason) {
    saveAuthUser(userObj);
    state = loadState();
    if (!state.certName && userObj.name) {
      state.certName = userObj.name;
    }
    currentLessonId = LESSON_MAP[state.lastLessonId] ? state.lastLessonId : ALL_LESSONS[0].id;
    saveState(reason);
    renderAccountPill();
    updateNavGateState();
    renderHeaderStats();
    closeAuthModal();
    showToast(`مرحبًا ${userObj.name}! تم تسجيل دخولك بنجاح.`);

    if (pendingNavAfterAuth) {
      const target = pendingNavAfterAuth;
      pendingNavAfterAuth = null;
      navigateTo(target.viewName, target.lessonId, target.simModId);
    } else {
      rerenderCurrentView();
    }
  }

  function signOutUser() {
    stopAnyMedia();
    if (window.google && window.google.accounts && window.google.accounts.id && authUser && authUser.email) {
      try {
        window.google.accounts.id.revoke(authUser.email, () => {});
      } catch (e) {}
    }
    sessionIdToken = "";
    pendingNavAfterAuth = null;
    saveAuthUser(null);
    state = loadState();
    renderAccountPill();
    updateNavGateState();
    renderHeaderStats();
    closeAuthModal();
    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
      if (PROTECTED_VIEWS.includes(currentView)) {
        navigateTo("overview");
      } else {
        renderOverview();
      }
    } else {
      rerenderCurrentView();
    }
    showToast("تم تسجيل الخروج من الحساب.");
  }

  function buildSyncPayload(reason) {
    const learnerName = (state.certName || (authUser && authUser.name) || "").trim();
    const completedLessonIds = ALL_LESSONS.filter(
      (l) => l.type !== "quiz" && !!state.completed[l.id]
    ).map((l) => l.id);

    const quizAnswers = {};
    ALL_LESSONS.filter((l) => l.type === "quiz").forEach((l) => {
      const rec = state.quizScores[l.id];
      if (rec && Array.isArray(rec.answers) && rec.answers.length === l.quiz.questions.length) {
        quizAnswers[l.id] = rec.answers;
      }
    });

    const simulationChoices = {};
    Object.keys(SIMULATIONS).forEach((mid) => {
      const rec = state.simulations[mid];
      if (rec && rec.choices && typeof rec.choices === "object") {
        simulationChoices[mid] = {
          "1": rec.choices[1],
          "2": rec.choices[2],
          "3": rec.choices[3],
        };
      }
    });

    return {
      idToken: sessionIdToken || "",
      certName: learnerName,
      completedLessonIds: completedLessonIds,
      quizAnswers: quizAnswers,
      simulationChoices: simulationChoices,
      reason: reason || "progress_update",
      clientUpdatedAt: new Date().toISOString(),
    };
  }

  function scheduleSyncToSheet(reason) {
    if (!isProductionTrackingActive() || !authUser || authUser.provider !== "google" || !sessionIdToken) {
      return;
    }
    clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      syncProgressToSheet(reason, false);
    }, 1100);
  }

  async function syncProgressToSheet(reason, notifyUser) {
    if (!isProductionTrackingActive()) {
      if (notifyUser) {
        showToast("الدخول بحساب جوجل والمزامنة مع شيت Drive غير مفعّلين بعد (أضف googleClientId و syncWebhookUrl في config.js).");
      }
      return false;
    }
    if (!authUser || authUser.provider !== "google") {
      if (notifyUser) {
        openAuthModal(false);
        showToast("يجب تسجيل الدخول بحساب جوجل الموثّق أولًا لمزامنة التقدم وتسجيله في الشيت.");
      }
      return false;
    }
    if (!sessionIdToken) {
      if (notifyUser) {
        openAuthModal(false);
        showToast("انتهت جلسة توثيق جوجل؛ أعد الضغط على زر الدخول بحساب جوجل لتأكيد الهوية والمزامنة.");
      }
      return false;
    }

    const payload = buildSyncPayload(reason);
    try {
      const resp = await fetch(CONFIG.syncWebhookUrl.trim(), {
        method: "POST",
        mode: "cors",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
      });
      const text = await resp.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch (parseErr) {
        data = null;
      }
      if (!resp.ok || !data || !data.ok || !data.serverVerified) {
        const errCode = (data && data.error) || `HTTP_${resp.status}`;
        if (notifyUser) {
          if (errCode === "SERVER_NOT_CONFIGURED") {
            showToast("خادم Apps Script غير مضبوط بعد: أضف EXPECTED_GOOGLE_CLIENT_ID في السكريبت وأعد نشره.");
          } else if (errCode === "INVALID_GOOGLE_TOKEN" || errCode === "MISSING_GOOGLE_TOKEN") {
            showToast("تعذر التحقق من رمز جوجل؛ يرجى إعادة تسجيل الدخول بحساب جوجل.");
          } else {
            showToast(`رفض خادم المتابعة الطلب (${errCode}).`);
          }
        }
        return false;
      }

      state.lastSyncedAt = data.syncedAt || new Date().toISOString();
      if (data.certEligible && data.certCode) {
        state.serverCert = {
          verified: true,
          certCode: data.certCode,
          certIssueDate: data.certIssueDate || "",
          syncedAt: state.lastSyncedAt,
          email: String(data.email || authUser.email).trim().toLowerCase(),
        };
        state.certCode = data.certCode;
        state.certIssuedAt = data.certIssueDate || state.lastSyncedAt;
      } else {
        state.serverCert = null;
        state.certCode = "";
        state.certIssuedAt = "";
      }
      try {
        localStorage.setItem(getActiveStorageKey(), JSON.stringify(state));
      } catch (e) {}
      if (currentView === "progress") {
        renderDashboard();
      }
      if (notifyUser) {
        showToast(
          data.certEligible && data.certCode
            ? `تم التحقق من درجاتك وتسجيلك في الشيت وإصدار رمز الشهادة (${data.certCode}) ✓`
            : `تمت المزامنة الموثّقة مع شيت Google Drive (${data.completedLessons}/${data.totalLessons} درسًا • ${data.passedQuizzes}/${data.totalQuizzes} اختبارات) ✓`
        );
      }
      return true;
    } catch (e) {
      if (notifyUser) {
        showToast("تعذر الاتصال بخادم شيت المتابعة؛ تأكد من نشر Apps Script بصلاحية (Anyone) وصحة الرابط في config.js.");
      }
      return false;
    }
  }

  function renderAccountPill() {
    const btn = document.getElementById("accountBtn");
    const label = document.getElementById("accountBtnLabel");
    if (!btn || !label) return;
    const iconSlot = btn.querySelector(".account-g-icon");

    if (authUser && authUser.email) {
      btn.classList.add("signed-in");
      label.textContent = authUser.name || authUser.email;
      if (iconSlot) {
        if (authUser.picture) {
          iconSlot.innerHTML = `<img src="${escapeHtml(authUser.picture)}" alt="" class="account-avatar" referrerpolicy="no-referrer" />`;
        } else {
          const initial = (authUser.name || authUser.email).trim().charAt(0).toUpperCase();
          iconSlot.innerHTML = `<span class="account-avatar">${escapeHtml(initial)}</span>`;
        }
      }
    } else {
      btn.classList.remove("signed-in");
      label.textContent = "الدخول بحساب جوجل";
      if (iconSlot) {
        iconSlot.innerHTML = `
          <svg width="16" height="16" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"/>
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24z"/>
            <path fill="#FBBC05" d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.09z"/>
            <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76z"/>
          </svg>
        `;
      }
    }
  }

  function openAuthModal(mandatoryGate) {
    const backdrop = document.getElementById("authModalBackdrop");
    const body = document.getElementById("authModalBody");
    const closeBtn = document.getElementById("closeAuthModalBtn");
    if (!backdrop || !body) return;

    if (closeBtn) {
      closeBtn.style.display = "inline-flex";
    }

    const gateNoticeHtml =
      mandatoryGate && !hasCourseAccess()
        ? `
        <div class="auth-gate-notice" id="authGateNotice">
          ${LOCK_SVG_SM}
          <div>
            <strong>تسجيل الدخول مطلوب لفتح الكورسات</strong>
            يمكنك تصفح الصفحة الرئيسية بحرية، ولفتح الدروس والفيديوهات ومحاكاة الحالات والاختبارات يرجى تسجيل الدخول أولًا.
          </div>
        </div>
      `
        : "";

    const stats = getOverallStats();
    const trackingReady = isProductionTrackingActive();
    const syncStatusText = trackingReady
      ? state.lastSyncedAt
        ? `متصل وموثّق • آخر مزامنة مؤكدة من الخادم: ${state.lastSyncedAt}`
        : "الإعدادات موجودة — سيجري التحقق والمزامنة تلقائيًا فور الدخول بحساب جوجل"
      : "غير مفعّل بعد — لم يُضبط googleClientId أو syncWebhookUrl في config.js (التقدم محفوظ محليًا على المتصفح فقط ولا يُرسل إلى Google Drive)";

    if (authUser && authUser.email) {
      const initial = (authUser.name || authUser.email).trim().charAt(0).toUpperCase();
      const avatarHtml = authUser.picture
        ? `<img src="${escapeHtml(authUser.picture)}" alt="" class="auth-user-avatar-lg" referrerpolicy="no-referrer" />`
        : `<div class="auth-user-avatar-lg">${escapeHtml(initial)}</div>`;
      const badgeText = authUser.provider === "google" ? "حساب جوجل موثّق ✓" : "حساب معاينة محلي";

      body.innerHTML = `
        <div class="auth-user-card">
          ${avatarHtml}
          <div style="flex:1; min-width:0;">
            <div style="font-weight:800; font-size:16px; color:var(--ink-900);">${escapeHtml(authUser.name)}</div>
            <div style="font-size:13px; color:var(--ink-600); direction:ltr; text-align:right; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(authUser.email)}</div>
            <span class="chip chip-teal" style="margin-top:6px;">${badgeText}</span>
          </div>
        </div>
        <div class="auth-sync-box">
          <strong>ملخص المتابعة المرتبط بحسابك:</strong>
          <div>• الدروس المكتملة: ${stats.completedCount} من ${stats.total} (${stats.pct}%)</div>
          <div>• الاختبارات المجتازة: ${stats.passedQuizzes} من ${stats.totalQuizzes} • محاكاة الحالات: ${stats.completedSimulations} من ${stats.totalSimulations}</div>
          <div>• حالة المزامنة السحابية: ${syncStatusText}</div>
        </div>
        <div class="auth-modal-actions">
          <button class="btn btn-primary btn-sm" id="modalSyncNowBtn" type="button">مزامنة التقدم الآن</button>
          <button class="btn btn-ghost-danger btn-sm" id="modalSignOutBtn" type="button">تسجيل الخروج</button>
        </div>
      `;

      document.getElementById("modalSyncNowBtn")?.addEventListener("click", () => {
        syncProgressToSheet("manual_sync", true);
      });
      document.getElementById("modalSignOutBtn")?.addEventListener("click", signOutUser);
    } else if (isGoogleModeActive()) {
      body.innerHTML = `
        ${gateNoticeHtml}
        <div class="google-signin-box">
          <div style="font-weight:800; font-size:15px; color:var(--ink-900); margin-bottom:6px;">تسجيل الدخول الموثّق عبر جوجل</div>
          <p style="font-size:13.5px; color:var(--ink-600); margin-bottom:10px;">
            يُستخدم اسمك وبريدك الإلكتروني فقط لحفظ تقدمك الدراسي، ومزامنته مع جدول المتابعة، وإصدار شهادتك عند الإتمام.
          </p>
          <div class="google-btn-slot" id="googleSignInBtnSlot">
            <span style="font-size:13px; color:var(--ink-500);">جارٍ تحميل زر الدخول بحساب جوجل...</span>
          </div>
        </div>
        <div class="auth-sync-box">
          <strong>حالة الربط بجدول Google Drive:</strong>
          <div>${syncStatusText}</div>
        </div>
      `;
      ensureGoogleGsiLoaded(() => {
        const slot = document.getElementById("googleSignInBtnSlot");
        if (slot && window.google && window.google.accounts && window.google.accounts.id) {
          slot.innerHTML = "";
          window.google.accounts.id.renderButton(slot, {
            type: "standard",
            theme: "outline",
            size: "large",
            text: "signin_with",
            shape: "pill",
            locale: "ar",
            width: 300,
          });
        }
      });
    } else {
      const localFormHtml = CONFIG.allowLocalPreviewAuth
        ? `
        <div class="auth-divider">تسجيل دخول المتدرب لفتح الكورسات محليًا (لا يُسجّل في Google Drive ولا يفتح الشهادة)</div>

        <form id="localPreviewAuthForm">
          <div class="form-group">
            <label for="previewNameInput">الاسم الكامل للمتدرب</label>
            <input type="text" id="previewNameInput" placeholder="مثال: أحمد محمود" required maxlength="70" />
          </div>
          <div class="form-group">
            <label for="previewEmailInput">البريد الإلكتروني</label>
            <input type="email" id="previewEmailInput" placeholder="name@gmail.com" required dir="ltr" style="text-align:right;" />
          </div>
          <div class="auth-modal-actions">
            <button class="btn btn-primary" type="submit">دخول وفتح الكورسات</button>
          </div>
        </form>
      `
        : `
        <div class="auth-sync-box">
          <strong>الوصول للكورسات مقفل:</strong>
          <div>يجب إعداد <code>googleClientId</code> في ملف <code>config.js</code> لتفعيل الدخول بحساب جوجل وفتح محتوى البرنامج.</div>
        </div>
      `;

      body.innerHTML = `
        ${gateNoticeHtml}
        <div class="google-signin-box">
          <div style="font-weight:800; font-size:15px; color:var(--ink-900); margin-bottom:6px;">الدخول بحساب جوجل غير مفعّل بعد</div>
          <p style="font-size:13px; color:var(--ink-600); line-height:1.7;">
            لم تتم إضافة <code>googleClientId</code> و<code>syncWebhookUrl</code> في ملف <code>config.js</code> ونشر سكريبت Apps Script بعد؛ لذا لا يعمل الدخول الفعلي بحساب جوجل ولا تُسجّل البيانات في شيت Drive حاليًا، وتظل الشهادة مقفلة حتى اكتمال التفعيل.
          </p>
        </div>
        ${localFormHtml}
      `;

      document.getElementById("localPreviewAuthForm")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const nameVal = (document.getElementById("previewNameInput")?.value || "").trim();
        const emailVal = (document.getElementById("previewEmailInput")?.value || "").trim().toLowerCase();
        if (!nameVal || !emailVal) return;
        completeUserSignIn(
          {
            provider: "local_preview",
            email: emailVal,
            name: nameVal,
            picture: "",
            signedInAt: new Date().toISOString(),
          },
          "local_signin"
        );
      });
    }

    backdrop.hidden = false;
  }

  function closeAuthModal() {
    const backdrop = document.getElementById("authModalBackdrop");
    if (backdrop) backdrop.hidden = true;
    if (!hasCourseAccess()) {
      pendingNavAfterAuth = null;
    }
  }

  function stopAnyMedia() {
    document.querySelectorAll("video, audio").forEach((m) => {
      try {
        m.pause();
      } catch (e) {}
    });
    activeAudioEl = null;
  }

  function rerenderCurrentView() {
    if (currentView === "overview") renderOverview();
    if (currentView === "player") renderPlayer();
    if (currentView === "simulations") renderSimulationsView();
    if (currentView === "media") renderMediaLibrary();
    if (currentView === "glossary") renderGlossary();
    if (currentView === "progress") renderDashboard();
  }

  // ============================================================
  // NAVIGATION
  // ============================================================
  function navigateTo(viewName, lessonId, simModId) {
    // Enforce mandatory sign-in gate for all course content views (overview stays public)
    if (PROTECTED_VIEWS.includes(viewName) && !hasCourseAccess()) {
      pendingNavAfterAuth = { viewName, lessonId, simModId };
      clearProtectedViewsDom();
      openAuthModal(true);
      showToast(
        isGoogleModeActive()
          ? "يرجى تسجيل الدخول بحساب جوجل أولًا لفتح الكورسات وحفظ تقدمك."
          : "يرجى تسجيل الدخول أولًا لفتح الكورسات والدروس."
      );
      return;
    }

    stopAnyMedia();
    currentView = viewName;

    if (lessonId && LESSON_MAP[lessonId]) {
      currentLessonId = lessonId;
      state.lastLessonId = lessonId;
      saveState();
    }

    if (simModId && SIMULATIONS[simModId]) {
      currentSimModuleId = simModId;
      const savedSim = state.simulations[simModId];
      if (savedSim && savedSim.completed) {
        currentSimStageIdx = 3;
      } else {
        const choices = (savedSim && savedSim.choices) || {};
        const firstUnanswered = [0, 1, 2].find((idx) => choices[idx + 1] === undefined);
        currentSimStageIdx = firstUnanswered !== undefined ? firstUnanswered : 0;
      }
    }

    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-link").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === viewName);
    });

    document.getElementById("mainNav")?.classList.remove("open");
    document.getElementById("courseSidebar")?.classList.remove("open");

    renderHeaderStats();
    rerenderCurrentView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderHeaderStats() {
    const stats = getOverallStats();
    const elig = getCertificateEligibility();
    const pctEl = document.getElementById("headerProgressPct");
    if (pctEl) pctEl.textContent = hasCourseAccess() ? `${stats.pct}%` : "0%";

    const heroBtn = document.getElementById("heroStartBtn");
    if (heroBtn) {
      if (!hasCourseAccess()) {
        heroBtn.textContent = "سجّل الدخول وابدأ التعلم";
      } else if (stats.completedCount === 0) {
        heroBtn.textContent = "ابدأ التعلم الآن";
      } else if (elig.eligible) {
        heroBtn.textContent = "أصدر شهادتك المعتمدة الآن";
      } else {
        heroBtn.textContent = `تابع التعلم (${stats.completedCount}/${stats.total})`;
      }
    }
  }

  // ============================================================
  // VIEW 1: OVERVIEW
  // ============================================================
  function renderOverview() {
    const stats = getOverallStats();
    const unlocked = hasCourseAccess();
    const summaryEl = document.getElementById("overviewProgressSummary");
    if (summaryEl) {
      summaryEl.textContent = unlocked
        ? `أنجزت ${stats.completedCount} من ${stats.total} درسًا (${stats.pct}%) • محاكاة مكتملة: ${stats.completedSimulations}/${stats.totalSimulations}`
        : "سجّل دخولك لفتح الوحدات الست والدروس الـ24 وحفظ تقدمك";
    }

    const grid = document.getElementById("overviewModulesGrid");
    if (!grid) return;

    grid.innerHTML = CURRICULUM.map((mod) => {
      const mStats = getModuleStats(mod);
      const nextLesson = mod.lessons.find((l) => !state.completed[l.id]) || mod.lessons[0];
      const ctaText = !unlocked
        ? "سجّل الدخول لفتح الوحدة"
        : mStats.done === 0
        ? "ابدأ الوحدة"
        : mStats.done === mStats.total
        ? "مراجعة الوحدة"
        : "متابعة الوحدة";
      const simDone = !!(mStats.simRecord && mStats.simRecord.completed);
      const simBtnText = simDone ? `المحاكاة ✓ (${mStats.simRecord.pct}%)` : "محاكاة الحالة";
      const shownDone = unlocked ? mStats.done : 0;
      const shownPct = unlocked ? mStats.pct : 0;

      const lessonsHtml = mod.lessons
        .map((l) => {
          const done = unlocked && !!state.completed[l.id];
          return `
            <div class="lesson-mini-row">
              <div class="lesson-mini-left">
                <span class="lesson-check-dot ${done ? "done" : ""}">${done ? "✓" : ""}</span>
                <span>${l.title}</span>
              </div>
              <span class="chip chip-slate">${l.typeLabel}</span>
            </div>
          `;
        })
        .join("");

      return `
        <article class="module-card">
          <div class="module-cover">
            <img src="${mod.cover}" alt="${mod.title}" loading="lazy" />
            <span class="module-cover-badge">الوحدة ${mod.number} • ${mod.duration}</span>
          </div>
          <div class="module-body">
            <h3>${mod.title}</h3>
            <p class="module-desc">${mod.summary}</p>
            <div class="module-lessons-preview">${lessonsHtml}</div>
            <div class="module-foot">
              <div class="progress-row">
                <div class="progress-track"><div class="progress-fill" style="width:${shownPct}%"></div></div>
                <span>${shownDone}/${mStats.total}</span>
              </div>
              <div class="module-cta-row">
                <button class="btn ${unlocked && mStats.done === mStats.total ? "btn-outline" : "btn-primary"}" data-open-lesson="${nextLesson.id}">
                  ${ctaText}
                </button>
                <button class="btn btn-outline btn-sm" data-open-sim="${mod.id}" title="محاكاة الحالة التنفيذية للوحدة">
                  ${simBtnText}
                </button>
              </div>
            </div>
          </div>
        </article>
      `;
    }).join("");

    grid.querySelectorAll("[data-open-lesson]").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo("player", btn.dataset.openLesson));
    });
    grid.querySelectorAll("[data-open-sim]").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo("simulations", null, btn.dataset.openSim));
    });
  }

  // ============================================================
  // VIEW 2: COURSE PLAYER
  // ============================================================
  function renderPlayer() {
    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
      return;
    }
    renderSidebar();
    renderLessonStage();
  }

  function renderSidebar() {
    const stats = getOverallStats();
    document.getElementById("sidebarProgressText").textContent = `${stats.completedCount} من ${stats.total} درسًا مكتملًا`;
    document.getElementById("sidebarProgressFill").style.width = `${stats.pct}%`;

    const currentLesson = LESSON_MAP[currentLessonId];
    const mobLabel = document.getElementById("mobileLessonLabel");
    if (mobLabel && currentLesson) {
      mobLabel.textContent = `${currentLesson.moduleNumber}.${currentLesson.order} ${currentLesson.title}`;
    }

    const listEl = document.getElementById("sidebarModulesList");
    if (!listEl) return;

    listEl.innerHTML = CURRICULUM.map((mod) => {
      const mStats = getModuleStats(mod);
      const lessonsHtml = mod.lessons
        .map((l) => {
          const done = !!state.completed[l.id];
          const active = l.id === currentLessonId;
          return `
            <button class="sidebar-lesson-btn ${active ? "active" : ""}" data-select-lesson="${l.id}">
              <span class="lesson-check-dot ${done ? "done" : ""}" style="margin-top:3px;">${done ? "✓" : ""}</span>
              <span class="sidebar-lesson-info">
                <span class="sidebar-lesson-name">${l.title}</span>
                <span class="sidebar-lesson-meta">
                  <span>${l.typeLabel}</span>
                  <span>•</span>
                  <span>${l.duration}</span>
                </span>
              </span>
            </button>
          `;
        })
        .join("");

      return `
        <div class="sidebar-module">
          <div class="sidebar-module-title">
            <span>الوحدة ${mod.number}: ${mod.shortTitle}</span>
            <span>${mStats.done}/${mStats.total}</span>
          </div>
          ${lessonsHtml}
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-select-lesson]").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigateTo("player", btn.dataset.selectLesson);
      });
    });
  }

  function renderLessonStage() {
    const lesson = LESSON_MAP[currentLessonId];
    const stage = document.getElementById("lessonStage");
    if (!lesson || !stage) return;

    const idx = ALL_LESSONS.findIndex((l) => l.id === lesson.id);
    const prevLesson = idx > 0 ? ALL_LESSONS[idx - 1] : null;
    const nextLesson = idx < ALL_LESSONS.length - 1 ? ALL_LESSONS[idx + 1] : null;
    const isDone = !!state.completed[lesson.id];

    // Media block
    let mediaHtml = "";
    if (lesson.type === "video") {
      mediaHtml = `
        <div class="video-box">
          <video id="lessonVideo" controls preload="metadata" poster="${lesson.poster}" playsinline>
            <source src="${lesson.videoSrc}" type="video/mp4" />
            متصفحك لا يدعم تشغيل الفيديو.
          </video>
          <div class="media-toolbar">
            <span>سرعة التشغيل:</span>
            <div class="speed-controls" id="videoSpeedControls">
              ${[0.75, 1, 1.25, 1.5]
                .map(
                  (r) =>
                    `<button class="speed-btn ${state.playbackRate === r ? "active" : ""}" data-rate="${r}">${r}x</button>`
                )
                .join("")}
            </div>
          </div>
        </div>
      `;
    } else if (lesson.type === "audio") {
      mediaHtml = `
        <div class="audio-studio-card" id="audioStudioCard">
          <div class="audio-studio-top">
            <div>
              <span class="chip chip-gold">${lesson.typeLabel}</span>
              <div class="audio-studio-title">${lesson.title}</div>
              <div class="audio-speakers">${lesson.speakers || ""}</div>
            </div>
            <div class="waveform-bars" aria-hidden="true">
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
          </div>
          <audio id="lessonAudio" preload="metadata" src="${lesson.audioSrc}"></audio>
          <div class="audio-controls-row">
            <button class="audio-play-btn" id="audioPlayToggle" aria-label="تشغيل أو إيقاف الصوت">
              <svg id="audioPlayIcon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
            </button>
            <button class="audio-skip-btn" id="audioBackBtn">10- ث</button>
            <button class="audio-skip-btn" id="audioFwdBtn">10+ ث</button>
            <div class="audio-scrub-wrap">
              <input type="range" class="audio-range" id="audioRange" min="0" max="100" value="0" step="0.5" aria-label="تقديم أو تأخير الصوت" />
              <span class="audio-time" id="audioTimeDisplay">00:00 / 00:00</span>
            </div>
            <div class="speed-controls" id="audioSpeedControls">
              ${[0.75, 1, 1.25, 1.5]
                .map(
                  (r) =>
                    `<button class="speed-btn ${state.playbackRate === r ? "active" : ""}" data-rate="${r}">${r}x</button>`
                )
                .join("")}
            </div>
          </div>
        </div>
      `;
    }

    // Learning objectives block
    const objectivesHtml =
      lesson.objectives && lesson.objectives.length
        ? `
        <div class="lesson-card objectives-card">
          <h3>أهداف التعلم ومخرجات هذا الدرس</h3>
          <ul class="objectives-list">
            ${lesson.objectives
              .map((obj, i) => `<li><span class="obj-bullet">${i + 1}</span><span>${obj}</span></li>`)
              .join("")}
          </ul>
        </div>
      `
        : "";

    const sectionsHtml = (lesson.sections || [])
      .map(
        (sec) => `
        <div class="lesson-card">
          <h3>${sec.heading}</h3>
          ${sec.paragraphs.map((p) => `<p>${p}</p>`).join("")}
        </div>
      `
      )
      .join("");

    const tableHtml =
      lesson.table && lesson.table.headers && lesson.table.rows
        ? `
        <div class="lesson-card">
          <h3>${lesson.table.title || "جدول المقارنة التحليلي"}</h3>
          <div class="academic-table-wrap">
            <table class="academic-table">
              <thead>
                <tr>
                  ${lesson.table.headers.map((h) => `<th>${h}</th>`).join("")}
                </tr>
              </thead>
              <tbody>
                ${lesson.table.rows
                  .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `
        : "";

    const frameworkHtml = lesson.framework
      ? `
        <div class="lesson-card">
          <h3>${lesson.frameworkTitle || "الإطار التطبيقي"}</h3>
          <div class="framework-grid">
            ${lesson.framework
              .map(
                (item) => `
              <div class="framework-item">
                <div class="framework-step">${item.step}</div>
                <h4>${item.title}</h4>
                <p>${item.desc}</p>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
      : "";

    const caseStudyHtml = lesson.caseStudy
      ? `
        <div class="lesson-card case-study-card">
          <div class="case-badge-row">
            <span class="chip chip-gold">دراسة حالة تطبيقية</span>
          </div>
          <h3>${lesson.caseStudy.title}</h3>
          <div class="case-context"><strong>سياق الحالة:</strong> ${lesson.caseStudy.context}</div>
          ${
            lesson.caseStudy.analysis && lesson.caseStudy.analysis.length
              ? `<ul class="case-analysis-list">
                  ${lesson.caseStudy.analysis
                    .map((step, i) => `<li><span class="case-step-num">${i + 1}</span><span>${step}</span></li>`)
                    .join("")}
                 </ul>`
              : ""
          }
          ${
            lesson.caseStudy.outcome
              ? `<div class="case-outcome"><strong>النتيجة والأثر القابل للقياس:</strong> ${lesson.caseStudy.outcome}</div>`
              : ""
          }
        </div>
      `
      : "";

    const pitfallsHtml =
      lesson.pitfalls && lesson.pitfalls.length
        ? `
        <div class="lesson-card">
          <h3>أخطاء شائعة والممارسة العلمية الصحيحة</h3>
          <div class="pitfalls-grid">
            ${lesson.pitfalls
              .map(
                (p) => `
              <div class="pitfall-row">
                <div class="pitfall-wrong">
                  <span class="pitfall-label">✕ الخطأ الشائع</span>
                  <span>${p.wrong}</span>
                </div>
                <div class="pitfall-right">
                  <span class="pitfall-label">✓ الممارسة المنهجية</span>
                  <span>${p.right}</span>
                </div>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
        : "";

    const savedExercise = state.exercises[lesson.id] || "";
    const exerciseHtml = lesson.exercise
      ? `
        <div class="lesson-card exercise-card">
          <div class="case-badge-row">
            <span class="chip chip-teal">تمرين تطبيقي ذاتي</span>
          </div>
          <h3>اختبر قدرتك على التطبيق العملي</h3>
          <div class="exercise-prompt">${lesson.exercise.prompt}</div>
          ${
            lesson.exercise.hint
              ? `<details class="exercise-hint-details">
                  <summary>عرض تلميح منهجي قبل الحل</summary>
                  <div class="exercise-hint-box">${lesson.exercise.hint}</div>
                </details>`
              : ""
          }
          <textarea class="notes-textarea" id="lessonExerciseInput" placeholder="اكتب تحليلك أو إجابتك التطبيقية هنا قبل عرض الإجابة النموذجية...">${escapeHtml(savedExercise)}</textarea>
          <div class="exercise-actions">
            <button class="btn btn-outline btn-sm" id="toggleModelAnswerBtn" type="button">عرض الإجابة النموذجية</button>
            <span id="exerciseSaveStatus" style="font-size:12.5px; color:var(--ink-500);">تُحفظ إجابتك محليًا على جهازك</span>
          </div>
          <div class="exercise-model-answer" id="exerciseModelAnswer">
            <strong>الإجابة النموذجية والمعيار العلمي للتقييم:</strong>
            <div>${lesson.exercise.modelAnswer}</div>
          </div>
        </div>
      `
      : "";

    const keyTermsHtml =
      lesson.keyTerms && lesson.keyTerms.length
        ? `
        <div class="lesson-card">
          <h3>المصطلحات العلمية الأساسية في هذا الدرس</h3>
          <div class="key-terms-grid">
            ${lesson.keyTerms
              .map(
                (kt) => `
              <div class="term-card">
                <div class="term-head">
                  <span class="term-ar">${kt.term}</span>
                  <span class="term-en">${kt.en}</span>
                </div>
                <div class="term-def">${kt.definition}</div>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
        : "";

    const takeawaysHtml = lesson.takeaways
      ? `
        <div class="lesson-card">
          <h3>أبرز النقاط للتطبيق الفوري</h3>
          <ul class="takeaways-list">
            ${lesson.takeaways.map((t) => `<li><span>◆</span><span>${t}</span></li>`).join("")}
          </ul>
        </div>
      `
      : "";

    // Module Case Simulation Banner inside Lesson 4 right above the Quiz
    let lessonSimBannerHtml = "";
    const modSim = SIMULATIONS[lesson.moduleId];
    if (lesson.type === "quiz" && modSim) {
      const simRec = state.simulations[lesson.moduleId];
      const simDone = !!(simRec && simRec.completed);
      lessonSimBannerHtml = `
        <div class="lesson-sim-banner">
          <div>
            <span class="chip chip-gold">محاكاة الحالة التنفيذية • الوحدة ${lesson.moduleNumber}</span>
            <h3>${modSim.title}</h3>
            <p>${simDone ? `أنهيت هذه المحاكاة بدرجة ${simRec.score}/9 (${simRec.pct}%). يمكنك مراجعتها أو إعادة المحاولة لتجربة قرارات أخرى.` : "طبّق مفاهيم هذه الوحدة عمليًا في 3 مراحل قرار متتابعة مع شرح علمي فوري لسبب ملاءمة كل قرار أو ضعفه قبل بدء الاختبار."}</p>
          </div>
          <button class="btn btn-primary" id="lessonLaunchSimBtn" type="button">
            ${simDone ? "مراجعة المحاكاة" : "ابدأ محاكاة الحالة ←"}
          </button>
        </div>
      `;
    }

    const modObj = MODULE_MAP[lesson.moduleId];
    const renderReferenceItem = (r) => {
      if (typeof r === "string") return `<li>${r}</li>`;
      const urlHtml = r.url
        ? `<a class="ref-link" href="${r.url}" target="_blank" rel="noopener noreferrer">رابط المصدر العلمي ↗</a>`
        : "";
      const noteHtml = r.note ? `<div class="ref-note">${r.note}</div>` : "";
      return `<li><div class="ref-citation" dir="ltr">${r.citation}</div><div class="ref-meta">${noteHtml}${urlHtml}</div></li>`;
    };
    const referencesHtml =
      modObj && modObj.references && modObj.references.length
        ? `
        <details class="transcript-details" ${lesson.type === "quiz" ? "open" : ""}>
          <summary>
            <span>المراجع العلمية والأكاديمية للوحدة ${lesson.moduleNumber} (${modObj.references.length} مراجع موثّقة)</span>
            <span class="chip chip-slate">عرض / إخفاء</span>
          </summary>
          <div class="transcript-body">
            <ol class="references-list">
              ${modObj.references.map(renderReferenceItem).join("")}
            </ol>
          </div>
        </details>
      `
        : "";

    const transcriptHtml = lesson.transcript
      ? `
        <details class="transcript-details">
          <summary>
            <span>النص الكامل للدرس (Transcript)</span>
            <span class="chip chip-slate">عرض / إخفاء</span>
          </summary>
          <div class="transcript-body">
            ${lesson.transcript
              .map((line) => {
                if (line.includes(":")) {
                  const parts = line.split(":");
                  const spk = parts.shift();
                  return `<p class="dialogue-line"><strong>${spk}:</strong> ${parts.join(":")}</p>`;
                }
                return `<p>${line}</p>`;
              })
              .join("")}
          </div>
        </details>
      `
      : "";

    let quizHtml = "";
    if (lesson.type === "quiz" && lesson.quiz) {
      quizHtml = renderQuizMarkup(lesson);
    }

    const savedNote = state.notes[lesson.id] || "";
    const notesHtml = `
      <div class="lesson-card">
        <h3>ملاحظاتك الشخصية على هذا الدرس</h3>
        <textarea class="notes-textarea" id="lessonNoteInput" placeholder="دوّن أفكارك أو كيف ستطبق هذا المفهوم في عملك...">${escapeHtml(savedNote)}</textarea>
        <div class="notes-footer">
          <span>تُحفظ الملاحظات تلقائيًا في حسابك على هذا الجهاز.</span>
          <span id="noteSaveStatus"></span>
        </div>
      </div>
    `;

    stage.innerHTML = `
      <div class="lesson-breadcrumb">
        <span>الوحدة ${lesson.moduleNumber}</span>
        <span>/</span>
        <span>${lesson.moduleTitle}</span>
        <span>/</span>
        <span>الدرس ${lesson.order}</span>
      </div>
      <h1 class="lesson-main-title">${lesson.title}</h1>
      <div class="lesson-meta-strip">
        <span class="chip chip-teal">${lesson.typeLabel}</span>
        <span class="chip chip-slate">المدة التقديرية: ${lesson.duration}</span>
        ${isDone ? '<span class="chip" style="background:#DCFCE7;color:#15803D;">✓ درس مكتمل</span>' : ""}
      </div>
      <p style="color:var(--ink-600); margin-bottom:22px; font-size:16px;">${lesson.intro}</p>

      ${objectivesHtml}
      ${mediaHtml}
      ${transcriptHtml}
      ${sectionsHtml}
      ${tableHtml}
      ${frameworkHtml}
      ${caseStudyHtml}
      ${pitfallsHtml}
      ${exerciseHtml}
      ${keyTermsHtml}
      ${takeawaysHtml}
      ${lessonSimBannerHtml}
      ${quizHtml}
      ${referencesHtml}
      ${notesHtml}

      <div class="lesson-nav-bar">
        <div>
          ${prevLesson ? `<button class="btn btn-outline" id="prevLessonBtn">→ الدرس السابق</button>` : ""}
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          ${
            lesson.type !== "quiz"
              ? `<button class="btn ${isDone ? "btn-outline" : "btn-dark"}" id="toggleCompleteBtn">
                  ${isDone ? "✓ تم الإكمال (إلغاء)" : "تحديد الدرس كمكتمل"}
                 </button>`
              : ""
          }
          ${
            nextLesson
              ? `<button class="btn btn-primary" id="nextLessonBtn">الدرس التالي ←</button>`
              : `<button class="btn btn-primary" id="finishCourseBtn">عرض التقدم والشهادة ←</button>`
          }
        </div>
      </div>
    `;

    bindLessonInteractions(lesson, prevLesson, nextLesson);
  }

  function renderQuizMarkup(lesson) {
    const qData = lesson.quiz;
    const savedScore = state.quizScores[lesson.id];
    const submitted = !!quizSubmitted[lesson.id];
    const selections = quizSelections[lesson.id] || {};

    let banner = "";
    if (submitted && savedScore) {
      banner = `
        <div class="quiz-result-banner ${savedScore.passed ? "passed" : "retry"}">
          <div>
            <strong>${savedScore.passed ? "أحسنت! اجتزت اختبار الوحدة بنجاح." : "قريب جدًا! راجع الشرح وأعد المحاولة."}</strong>
            <div style="font-size:14px; margin-top:4px;">النتيجة: ${savedScore.correct} من ${savedScore.total} (${savedScore.pct}%) — درجة الاجتياز المطلوبة: ${qData.passScore}%</div>
          </div>
          <button class="btn btn-outline btn-sm" id="retryQuizBtn">إعادة الاختبار</button>
        </div>
      `;
    } else if (savedScore) {
      banner = `
        <div class="quiz-result-banner ${savedScore.passed ? "passed" : "retry"}">
          <div>
            <strong>آخر نتيجة مسجلة: ${savedScore.correct} من ${savedScore.total} (${savedScore.pct}%)</strong>
            <div style="font-size:13.5px; margin-top:3px;">${savedScore.passed ? "تم اجتياز هذا الاختبار واحتسابه في متطلبات الشهادة." : "يجب تحقيق 75% على الأقل لاحتساب اجتياز الاختبار."}</div>
          </div>
        </div>
      `;
    }

    const questionsHtml = qData.questions
      .map((item, qIdx) => {
        const chosen = selections[qIdx];
        const optsHtml = item.options
          .map((opt, oIdx) => {
            let cls = "quiz-option";
            if (submitted) {
              if (oIdx === item.answer) cls += " correct";
              else if (chosen === oIdx && oIdx !== item.answer) cls += " wrong";
            } else if (chosen === oIdx) {
              cls += " selected";
            }
            return `
              <button class="${cls}" data-q="${qIdx}" data-o="${oIdx}" ${submitted ? "disabled" : ""}>
                <span style="font-weight:800; color:var(--teal-700);">${["أ", "ب", "ج", "د"][oIdx]})</span>
                <span>${opt}</span>
              </button>
            `;
          })
          .join("");

        const explainHtml = submitted
          ? `<div class="quiz-explain"><strong>التوضيح:</strong> ${item.explain}</div>`
          : "";

        return `
          <div class="quiz-question-card">
            <div class="quiz-q-title">${qIdx + 1}. ${item.q}</div>
            <div class="quiz-options">${optsHtml}</div>
            ${explainHtml}
          </div>
        `;
      })
      .join("");

    return `
      <div class="lesson-card" id="quizContainer">
        <h3>اختبار الوحدة التقييمي (${qData.questions.length} أسئلة)</h3>
        <p style="margin-bottom:18px;">اختر الإجابة الأدق لكل سؤال ثم اضغط «تصحيح الاختبار» للحصول على النتيجة والشرح الفوري. اجتياز الاختبار بنسبة ${qData.passScore}% فأكثر شرط أساسي للحصول على الشهادة.</p>
        ${banner}
        ${questionsHtml}
        ${
          !submitted
            ? `<div style="margin-top:16px;"><button class="btn btn-primary" id="submitQuizBtn">تصحيح الاختبار وعرض النتيجة</button></div>`
            : ""
        }
      </div>
    `;
  }

  function bindLessonInteractions(lesson, prevLesson, nextLesson) {
    // Launch simulation from Lesson 4 banner
    document.getElementById("lessonLaunchSimBtn")?.addEventListener("click", () => {
      navigateTo("simulations", null, lesson.moduleId);
    });

    // Video player binding
    const vid = document.getElementById("lessonVideo");
    if (vid) {
      vid.playbackRate = state.playbackRate;
      document.querySelectorAll("#videoSpeedControls .speed-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const r = parseFloat(btn.dataset.rate);
          state.playbackRate = r;
          vid.playbackRate = r;
          saveState();
          document.querySelectorAll("#videoSpeedControls .speed-btn").forEach((b) =>
            b.classList.toggle("active", parseFloat(b.dataset.rate) === r)
          );
        });
      });
      vid.addEventListener("ended", () => {
        if (!state.completed[lesson.id]) {
          state.completed[lesson.id] = true;
          saveState("video_completed");
          renderHeaderStats();
          renderSidebar();
          showToast("رائع! تم تسجيل إكمال هذا الدرس المرئي.");
        }
      });
    }

    // Audio studio player binding
    const aud = document.getElementById("lessonAudio");
    if (aud) {
      activeAudioEl = aud;
      aud.playbackRate = state.playbackRate;
      const card = document.getElementById("audioStudioCard");
      const playBtn = document.getElementById("audioPlayToggle");
      const playIcon = document.getElementById("audioPlayIcon");
      const range = document.getElementById("audioRange");
      const timeDisp = document.getElementById("audioTimeDisplay");

      const updateIcon = () => {
        const playing = !aud.paused && !aud.ended;
        card.classList.toggle("playing", playing);
        playIcon.innerHTML = playing
          ? '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'
          : '<path d="M8 5.14v14l11-7-11-7z"/>';
      };

      const updateTime = () => {
        const cur = aud.currentTime || 0;
        const dur = aud.duration || 0;
        timeDisp.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
        if (dur > 0) range.value = (cur / dur) * 100;
      };

      playBtn.addEventListener("click", () => {
        if (aud.paused) aud.play().catch(() => {});
        else aud.pause();
      });

      document.getElementById("audioBackBtn").addEventListener("click", () => {
        aud.currentTime = Math.max(0, (aud.currentTime || 0) - 10);
      });

      document.getElementById("audioFwdBtn").addEventListener("click", () => {
        aud.currentTime = Math.min(aud.duration || 0, (aud.currentTime || 0) + 10);
      });

      range.addEventListener("input", () => {
        if (aud.duration) aud.currentTime = (parseFloat(range.value) / 100) * aud.duration;
      });

      aud.addEventListener("play", updateIcon);
      aud.addEventListener("pause", updateIcon);
      aud.addEventListener("loadedmetadata", updateTime);
      aud.addEventListener("timeupdate", updateTime);
      aud.addEventListener("ended", () => {
        updateIcon();
        if (!state.completed[lesson.id]) {
          state.completed[lesson.id] = true;
          saveState("audio_completed");
          renderHeaderStats();
          renderSidebar();
          showToast("أحسنت! تم تسجيل إكمال الجلسة الصوتية.");
        }
      });

      document.querySelectorAll("#audioSpeedControls .speed-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const r = parseFloat(btn.dataset.rate);
          state.playbackRate = r;
          aud.playbackRate = r;
          saveState();
          document.querySelectorAll("#audioSpeedControls .speed-btn").forEach((b) =>
            b.classList.toggle("active", parseFloat(b.dataset.rate) === r)
          );
        });
      });
    }

    // Quiz bindings
    if (lesson.type === "quiz" && lesson.quiz) {
      document.querySelectorAll("#quizContainer .quiz-option").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qIdx = parseInt(btn.dataset.q, 10);
          const oIdx = parseInt(btn.dataset.o, 10);
          if (!quizSelections[lesson.id]) quizSelections[lesson.id] = {};
          quizSelections[lesson.id][qIdx] = oIdx;
          renderLessonStage();
        });
      });

      const submitBtn = document.getElementById("submitQuizBtn");
      if (submitBtn) {
        submitBtn.addEventListener("click", () => {
          const sels = quizSelections[lesson.id] || {};
          const qs = lesson.quiz.questions;
          if (Object.keys(sels).length < qs.length) {
            showToast("يرجى الإجابة عن جميع الأسئلة قبل التصحيح.");
            return;
          }
          let correct = 0;
          qs.forEach((item, idx) => {
            if (sels[idx] === item.answer) correct += 1;
          });
          const pct = Math.round((correct / qs.length) * 100);
          const passed = pct >= lesson.quiz.passScore;
          const answersArr = qs.map((_, idx) => sels[idx]);
          state.quizScores[lesson.id] = { correct, total: qs.length, pct, passed, answers: answersArr };
          if (passed) {
            state.completed[lesson.id] = true;
          } else {
            delete state.completed[lesson.id];
            state.serverCert = null;
          }
          quizSubmitted[lesson.id] = true;
          saveState("quiz_submitted");
          renderHeaderStats();
          renderSidebar();
          renderLessonStage();
          showToast(
            passed
              ? `ممتاز! اجتزت الاختبار بنسبة ${pct}%`
              : `حصلت على ${pct}% — المطلوب ${lesson.quiz.passScore}% فأكثر للاجتياز.`
          );
        });
      }

      const retryBtn = document.getElementById("retryQuizBtn");
      if (retryBtn) {
        retryBtn.addEventListener("click", () => {
          quizSelections[lesson.id] = {};
          quizSubmitted[lesson.id] = false;
          renderLessonStage();
        });
      }
    }

    // Interactive exercise
    const exInput = document.getElementById("lessonExerciseInput");
    const exStatus = document.getElementById("exerciseSaveStatus");
    if (exInput) {
      let exTimer = null;
      exInput.addEventListener("input", () => {
        clearTimeout(exTimer);
        exTimer = setTimeout(() => {
          const val = exInput.value.trim();
          if (val) state.exercises[lesson.id] = val;
          else delete state.exercises[lesson.id];
          saveState();
          if (exStatus) exStatus.textContent = "تم حفظ إجابتك ✓";
        }, 350);
      });
    }

    const toggleModelBtn = document.getElementById("toggleModelAnswerBtn");
    const modelBox = document.getElementById("exerciseModelAnswer");
    if (toggleModelBtn && modelBox) {
      toggleModelBtn.addEventListener("click", () => {
        const open = modelBox.classList.toggle("open");
        toggleModelBtn.textContent = open ? "إخفاء الإجابة النموذجية" : "عرض الإجابة النموذجية";
      });
    }

    // Personal notes
    const noteInput = document.getElementById("lessonNoteInput");
    const noteStatus = document.getElementById("noteSaveStatus");
    if (noteInput) {
      let saveTimer = null;
      noteInput.addEventListener("input", () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          const val = noteInput.value.trim();
          if (val) state.notes[lesson.id] = val;
          else delete state.notes[lesson.id];
          saveState();
          if (noteStatus) noteStatus.textContent = "تم الحفظ ✓";
        }, 350);
      });
    }

    // Complete toggle
    const toggleBtn = document.getElementById("toggleCompleteBtn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        state.completed[lesson.id] = !state.completed[lesson.id];
        if (!state.completed[lesson.id]) {
          state.serverCert = null;
        }
        saveState("lesson_toggled");
        renderHeaderStats();
        renderSidebar();
        renderLessonStage();
        showToast(state.completed[lesson.id] ? "تم تحديد الدرس كمكتمل ✓" : "تم إلغاء تحديد الدرس.");
      });
    }

    document.getElementById("prevLessonBtn")?.addEventListener("click", () => {
      if (prevLesson) navigateTo("player", prevLesson.id);
    });

    document.getElementById("nextLessonBtn")?.addEventListener("click", () => {
      if (lesson.type !== "quiz" && !state.completed[lesson.id]) {
        state.completed[lesson.id] = true;
        saveState("lesson_completed");
      }
      if (nextLesson) navigateTo("player", nextLesson.id);
    });

    document.getElementById("finishCourseBtn")?.addEventListener("click", () => {
      navigateTo("progress");
    });
  }

  // ============================================================
  // VIEW 3: INTERACTIVE CASE SIMULATIONS STUDIO
  // ============================================================
  function getQualityMeta(quality) {
    if (quality === "optimal") {
      return { label: "قرار منهجي مثالي", pointsLabel: "3 / 3 نقاط", badgeCls: "optimal" };
    }
    if (quality === "partial") {
      return { label: "قرار جزئي بمحاذير", pointsLabel: "2 / 3 نقاط", badgeCls: "partial" };
    }
    return { label: "قرار ضعيف (مخاطرة عالية)", pointsLabel: "1 / 3 نقاط", badgeCls: "weak" };
  }

  function renderSimulationsView() {
    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
      return;
    }
    const simStats = getSimulationStats();
    const badgeEl = document.getElementById("simSummaryBadge");
    if (badgeEl) {
      const avgPart = simStats.completedCount ? ` • متوسط جودة القرارات: ${simStats.avgPct}%` : "";
      badgeEl.textContent = `${simStats.completedCount} من ${simStats.total} حالات مكتملة${avgPart}`;
    }

    // Render 6-module selector strip
    const selectorGrid = document.getElementById("simSelectorGrid");
    if (selectorGrid) {
      selectorGrid.innerHTML = CURRICULUM.map((mod) => {
        const sim = SIMULATIONS[mod.id];
        if (!sim) return "";
        const rec = state.simulations[mod.id];
        const done = !!(rec && rec.completed);
        const active = mod.id === currentSimModuleId;
        return `
          <button class="sim-selector-card ${active ? "active" : ""}" data-select-sim="${mod.id}" type="button" role="tab" aria-selected="${active}">
            <div class="sim-selector-top">
              <span>الوحدة ${mod.number} • ${mod.shortTitle}</span>
              <span>${done ? `✓ ${rec.score}/9 (${rec.pct}%)` : "3 مراحل"}</span>
            </div>
            <div class="sim-selector-title">${sim.title}</div>
            <div class="sim-selector-meta">${sim.organization} • ${sim.duration}</div>
          </button>
        `;
      }).join("");

      selectorGrid.querySelectorAll("[data-select-sim]").forEach((btn) => {
        btn.addEventListener("click", () => {
          currentSimModuleId = btn.dataset.selectSim;
          const rec = state.simulations[currentSimModuleId];
          if (rec && rec.completed) {
            currentSimStageIdx = 3;
          } else {
            const choices = (rec && rec.choices) || {};
            const firstUnanswered = [0, 1, 2].find((idx) => choices[idx + 1] === undefined);
            currentSimStageIdx = firstUnanswered !== undefined ? firstUnanswered : 0;
          }
          renderSimulationsView();
        });
      });
    }

    // Render active simulation workspace
    const workspace = document.getElementById("simWorkspace");
    const sim = SIMULATIONS[currentSimModuleId];
    if (!workspace || !sim) return;

    const rec = state.simulations[currentSimModuleId] || { choices: {}, completed: false };
    const choices = rec.choices || {};

    const briefHtml = `
      <div class="sim-brief-card">
        <div class="sim-brief-top">
          <span class="chip chip-gold">الوحدة ${sim.moduleNumber} • ${sim.moduleShortTitle}</span>
          <span class="chip" style="background:rgba(255,255,255,0.12); color:#E2E8F0;">${sim.duration} • 3 مراحل قرار</span>
        </div>
        <h3>${sim.title}</h3>
        <div class="sim-role-line"><strong>دورك القيادي:</strong> ${sim.role} &nbsp;|&nbsp; <strong>المؤسسة:</strong> ${sim.organization}</div>
        <p class="sim-brief-text">${sim.brief}</p>
        <div class="sim-kpi-strip">
          ${sim.kpis
            .map(
              (k) => `
            <div class="sim-kpi-box">
              <div class="sim-kpi-label">${k.label}</div>
              <div class="sim-kpi-val">${k.value}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `;

    const stepperHtml = `
      <div class="sim-stepper">
        ${sim.stages
          .map((st, idx) => {
            const answered = choices[st.stageNum] !== undefined;
            const active = currentSimStageIdx === idx;
            return `
              <button class="sim-step-pill ${active ? "active" : ""} ${answered ? "answered" : ""}" data-sim-step="${idx}" type="button">
                <span class="sim-step-num">${answered ? "✓" : st.stageNum}</span>
                <span class="sim-step-label">${st.title}</span>
              </button>
            `;
          })
          .join("")}
      </div>
    `;

    let bodyHtml = "";
    if (currentSimStageIdx === 3 && rec.completed) {
      // Final Executive Debrief
      const pct = rec.pct || 0;
      const tierLabel =
        pct >= 85
          ? "قيادة منهجية متقدمة — قرارات قائمة على الأدلة والأطر العلمية"
          : pct >= 65
          ? "أداء تحليلي جيد — بعض القرارات قابلة للتحسين نحو الخيار المنهجي الأمثل"
          : "يحتاج لمراجعة أطر الوحدة — يُنصح بإعادة المحاكاة ومقارنة الشروحات العلمية";

      const modIdx = CURRICULUM.findIndex((m) => m.id === currentSimModuleId);
      const nextMod = modIdx >= 0 && modIdx < CURRICULUM.length - 1 ? CURRICULUM[modIdx + 1] : null;
      const quizLesson = MODULE_MAP[currentSimModuleId]?.lessons.find((l) => l.type === "quiz");

      const summaryRowsHtml = sim.stages
        .map((st) => {
          const chosenIdx = choices[st.stageNum];
          const opt = st.options[chosenIdx];
          const qm = getQualityMeta(opt ? opt.quality : "weak");
          return `
            <div class="sim-summary-row">
              <div>
                <div style="font-weight:800; color:var(--ink-900); margin-bottom:2px;">${st.title}</div>
                <div style="font-size:13px; color:var(--ink-600);">${opt ? opt.label : ""}</div>
              </div>
              <span class="sim-quality-badge ${qm.badgeCls}">${qm.label} (${qm.pointsLabel})</span>
            </div>
          `;
        })
        .join("");

      bodyHtml = `
        <div class="sim-debrief-card" id="simDebriefCard">
          <div class="sim-debrief-top">
            <div>
              <span class="section-kicker">التقرير النهائي لمحاكاة الحالة</span>
              <h3 style="font-size:22px; font-weight:800;">${tierLabel}</h3>
            </div>
            <div style="text-align:center;">
              <div class="sim-debrief-score">${rec.score} / 9</div>
              <div style="font-size:13px; font-weight:700; color:var(--ink-600);">جودة القرارات: ${pct}%</div>
            </div>
          </div>

          <div class="sim-takeaway-box">
            <strong style="display:block; color:var(--teal-700); margin-bottom:4px;">الخلاصة المنهجية للوحدة ${sim.moduleNumber}:</strong>
            ${sim.takeaway}
          </div>

          <h4 style="font-size:15.5px; font-weight:800; margin-bottom:10px;">ملخص قراراتك عبر المراحل الثلاث (اضغط أي مرحلة أعلاه لمراجعة الشرح التفصيلي):</h4>
          <div class="sim-summary-rows">${summaryRowsHtml}</div>

          <div class="sim-stage-actions">
            <button class="btn btn-outline" id="retrySimBtn" type="button">إعادة المحاكاة وتجربة خيارات أخرى</button>
            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              ${quizLesson ? `<button class="btn btn-dark" id="gotoModQuizBtn" type="button">الانتقال لاختبار الوحدة ${sim.moduleNumber}</button>` : ""}
              ${nextMod ? `<button class="btn btn-primary" id="gotoNextSimBtn" type="button">الحالة التالية: ${nextMod.shortTitle} ←</button>` : ""}
            </div>
          </div>
        </div>
      `;
    } else {
      const stageIdx = Math.min(Math.max(currentSimStageIdx, 0), sim.stages.length - 1);
      const st = sim.stages[stageIdx];
      const chosenIdx = choices[st.stageNum];
      const isAnswered = chosenIdx !== undefined;
      const letters = ["أ", "ب", "ج"];

      const optionsHtml = st.options
        .map((opt, oIdx) => {
          const qm = getQualityMeta(opt.quality);
          let cls = "sim-option-btn";
          if (isAnswered) {
            if (oIdx === chosenIdx) cls += ` chosen-${opt.quality}`;
            else cls += " revealed-other";
          }
          const badgeHtml = isAnswered
            ? `<span class="sim-quality-badge ${qm.badgeCls}">${oIdx === chosenIdx ? "اختيارك • " : ""}${qm.label} (${qm.pointsLabel})</span>`
            : "";

          return `
            <button class="${cls}" data-sim-option="${oIdx}" type="button" ${isAnswered ? "disabled" : ""}>
              <span class="sim-option-letter">${letters[oIdx]}</span>
              <span class="sim-option-body">
                <span>${opt.label}</span>
                ${badgeHtml}
              </span>
            </button>
          `;
        })
        .join("");

      let feedbackHtml = "";
      if (isAnswered) {
        const chosenOpt = st.options[chosenIdx];
        const qm = getQualityMeta(chosenOpt.quality);
        const othersHtml = st.options
          .map((o, i) => {
            if (i === chosenIdx) return "";
            const oQm = getQualityMeta(o.quality);
            return `
              <div class="sim-compare-item">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
                  <strong>الخيار (${letters[i]}): ${o.label}</strong>
                  <span class="sim-quality-badge ${oQm.badgeCls}">${oQm.label}</span>
                </div>
                <div><strong>التحليل العلمي:</strong> ${o.rationale}</div>
              </div>
            `;
          })
          .join("");

        const allThreeAnswered = sim.stages.every((s) => choices[s.stageNum] !== undefined);
        const nextBtnLabel =
          stageIdx < sim.stages.length - 1
            ? `الانتقال للمرحلة ${stageIdx + 2} ←`
            : allThreeAnswered
            ? "عرض التقرير النهائي للحالة ←"
            : "استكمال المراحل المتبقية";

        feedbackHtml = `
          <div class="sim-feedback-panel ${chosenOpt.quality}" id="simFeedbackPanel">
            <div class="sim-feedback-head">
              <h4>تقييم قرارك: ${qm.label}</h4>
              <span class="sim-quality-badge ${qm.badgeCls}">${qm.pointsLabel}</span>
            </div>
            <div class="sim-feedback-grid">
              <div class="sim-feedback-block">
                <strong>الأثر التشغيلي الفوري في المؤسسة:</strong>
                <div>${chosenOpt.impact}</div>
              </div>
              <div class="sim-feedback-block">
                <strong>الشرح العلمي لسبب ملاءمة القرار أو ضعفه:</strong>
                <div>${chosenOpt.rationale}</div>
              </div>
              <div class="sim-feedback-block">
                <strong>التوجيه المنهجي التطبيقي:</strong>
                <div>${chosenOpt.guidance}</div>
              </div>
            </div>

            <details class="sim-compare-details">
              <summary>مقارنة علمية بباقي الخيارات في هذه المرحلة (عرض / إخفاء)</summary>
              <div class="sim-compare-list">${othersHtml}</div>
            </details>

            <div class="sim-stage-actions">
              <button class="btn btn-outline btn-sm" id="retrySimStageBtn" type="button">إعادة هذه المحاكاة من البداية</button>
              <button class="btn btn-primary" id="simNextStageBtn" type="button">${nextBtnLabel}</button>
            </div>
          </div>
        `;
      }

      bodyHtml = `
        <div class="sim-stage-card" id="simStageCard">
          <span class="section-kicker">المرحلة ${st.stageNum} من ${sim.stages.length}</span>
          <h3 style="font-size:20px; font-weight:800;">${st.title}</h3>
          <div class="sim-situation-box">${st.situation}</div>
          <div class="sim-prompt-heading">${st.prompt}</div>
          <div class="sim-options-list">${optionsHtml}</div>
          ${feedbackHtml}
        </div>
      `;
    }

    workspace.innerHTML = `<div class="sim-case-shell">${briefHtml}${stepperHtml}${bodyHtml}</div>`;

    // Bind stepper clicks
    workspace.querySelectorAll("[data-sim-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentSimStageIdx = parseInt(btn.dataset.simStep, 10);
        renderSimulationsView();
      });
    });

    // Bind decision option clicks
    workspace.querySelectorAll("[data-sim-option]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const oIdx = parseInt(btn.dataset.simOption, 10);
        const st = sim.stages[currentSimStageIdx];
        if (!state.simulations[currentSimModuleId]) {
          state.simulations[currentSimModuleId] = { choices: {}, completed: false };
        }
        const entry = state.simulations[currentSimModuleId];
        entry.choices[st.stageNum] = oIdx;

        // Check if all 3 stages answered
        const allDone = sim.stages.every((s) => entry.choices[s.stageNum] !== undefined);
        if (allDone) {
          let totalScore = 0;
          sim.stages.forEach((s) => {
            const cIdx = entry.choices[s.stageNum];
            totalScore += s.options[cIdx] ? s.options[cIdx].score : 0;
          });
          entry.score = totalScore;
          entry.maxScore = sim.stages.length * 3;
          entry.pct = Math.round((totalScore / entry.maxScore) * 100);
          entry.completed = true;
          entry.updatedAt = new Date().toISOString();
          saveState("simulation_completed");
          showToast(`أتممت محاكاة الوحدة ${sim.moduleNumber} بدرجة ${totalScore}/${entry.maxScore} (${entry.pct}%)`);
        } else {
          saveState("simulation_stage");
        }
        renderSimulationsView();
      });
    });

    // Bind next stage / debrief / retry buttons
    document.getElementById("simNextStageBtn")?.addEventListener("click", () => {
      if (currentSimStageIdx < sim.stages.length - 1) {
        currentSimStageIdx += 1;
      } else {
        const entry = state.simulations[currentSimModuleId];
        if (entry && entry.completed) currentSimStageIdx = 3;
        else {
          const firstMissing = [0, 1, 2].find((i) => !entry || entry.choices[i + 1] === undefined);
          currentSimStageIdx = firstMissing !== undefined ? firstMissing : 0;
        }
      }
      renderSimulationsView();
    });

    const resetCurrentSim = () => {
      delete state.simulations[currentSimModuleId];
      currentSimStageIdx = 0;
      saveState("simulation_reset");
      renderSimulationsView();
      showToast("تمت إعادة المحاكاة؛ يمكنك تجربة قرارات جديدة الآن.");
    };

    document.getElementById("retrySimBtn")?.addEventListener("click", resetCurrentSim);
    document.getElementById("retrySimStageBtn")?.addEventListener("click", resetCurrentSim);

    document.getElementById("gotoModQuizBtn")?.addEventListener("click", () => {
      const qLesson = MODULE_MAP[currentSimModuleId]?.lessons.find((l) => l.type === "quiz");
      if (qLesson) navigateTo("player", qLesson.id);
    });

    document.getElementById("gotoNextSimBtn")?.addEventListener("click", () => {
      const modIdx = CURRICULUM.findIndex((m) => m.id === currentSimModuleId);
      if (modIdx >= 0 && modIdx < CURRICULUM.length - 1) {
        navigateTo("simulations", null, CURRICULUM[modIdx + 1].id);
      }
    });
  }

  // ============================================================
  // VIEW 4: MEDIA LIBRARY
  // ============================================================
  function renderMediaLibrary() {
    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
      return;
    }
    const grid = document.getElementById("mediaLibraryGrid");
    if (!grid) return;

    const items = ALL_LESSONS.filter((l) => {
      if (currentMediaFilter === "video") return l.type === "video";
      if (currentMediaFilter === "audio") return l.type === "audio";
      return l.type === "video" || l.type === "audio";
    });

    grid.innerHTML = items
      .map((item) => {
        const mediaTop =
          item.type === "video"
            ? `<video controls preload="metadata" poster="${item.poster}" playsinline><source src="${item.videoSrc}" type="video/mp4" /></video>`
            : `<div class="media-item-audio-head">
                 <span class="chip chip-gold">${item.typeLabel}</span>
                 <div style="font-weight:700; margin-top:8px; font-size:15px;">${item.speakers || ""}</div>
                 <audio controls preload="metadata" src="${item.audioSrc}"></audio>
               </div>`;

        return `
          <article class="media-item-card">
            ${mediaTop}
            <div class="media-item-body">
              <span class="chip chip-teal">الوحدة ${item.moduleNumber} • ${item.duration}</span>
              <h3>${item.title}</h3>
              <p>${item.intro}</p>
              <div class="media-item-foot">
                <span style="font-size:13px; color:${state.completed[item.id] ? "#15803D" : "var(--ink-500)"}; font-weight:700;">
                  ${state.completed[item.id] ? "✓ مكتمل" : "غير مكتمل بعد"}
                </span>
                <button class="btn btn-outline btn-sm" data-goto-lesson="${item.id}">فتح الدرس كاملًا</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-goto-lesson]").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo("player", btn.dataset.gotoLesson));
    });
  }

  // ============================================================
  // VIEW 5: SCIENTIFIC GLOSSARY & REFERENCES
  // ============================================================
  function renderGlossary() {
    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
      return;
    }
    const filterContainer = document.getElementById("glossaryFilterTabs");
    if (filterContainer) {
      const tabs = [
        { id: "all", label: `الكل (${ALL_GLOSSARY_TERMS.length})` },
        ...CURRICULUM.map((m) => ({
          id: m.id,
          label: `الوحدة ${m.number}: ${m.shortTitle}`,
        })),
      ];
      filterContainer.innerHTML = tabs
        .map(
          (t) =>
            `<button class="filter-tab ${currentGlossaryFilter === t.id ? "active" : ""}" data-glossary-filter="${t.id}">${t.label}</button>`
        )
        .join("");
      filterContainer.querySelectorAll("[data-glossary-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          currentGlossaryFilter = btn.dataset.glossaryFilter;
          renderGlossary();
        });
      });
    }

    const q = (currentGlossaryQuery || "").trim().toLowerCase();
    const filtered = ALL_GLOSSARY_TERMS.filter((item) => {
      if (currentGlossaryFilter !== "all" && item.moduleId !== currentGlossaryFilter) return false;
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.en.toLowerCase().includes(q) ||
        item.definition.toLowerCase().includes(q)
      );
    });

    const countEl = document.getElementById("glossaryCountBadge");
    if (countEl) {
      countEl.textContent = `عرض ${filtered.length} من ${ALL_GLOSSARY_TERMS.length} مصطلحًا علميًا`;
    }

    const grid = document.getElementById("glossaryGrid");
    if (grid) {
      if (!filtered.length) {
        grid.innerHTML = `<div class="lesson-card" style="grid-column:1/-1; text-align:center; color:var(--ink-500);">لم يتم العثور على مصطلحات مطابقة لبحثك. جرّب كلمة مفتاحية أخرى أو اختر «الكل».</div>`;
      } else {
        grid.innerHTML = filtered
          .map(
            (item) => `
          <article class="glossary-item-card">
            <div class="term-head">
              <span class="term-ar">${item.term}</span>
              <span class="term-en">${item.en}</span>
            </div>
            <p class="term-def">${item.definition}</p>
            <div class="glossary-item-foot">
              <span class="chip chip-slate">الوحدة ${item.moduleNumber} • ${item.moduleShortTitle}</span>
              <button class="btn btn-outline btn-sm" data-glossary-lesson="${item.lessonId}">فتح الدرس</button>
            </div>
          </article>
        `
          )
          .join("");

        grid.querySelectorAll("[data-glossary-lesson]").forEach((btn) => {
          btn.addEventListener("click", () => navigateTo("player", btn.dataset.glossaryLesson));
        });
      }
    }

    const refsEl = document.getElementById("glossaryReferencesList");
    if (refsEl) {
      const renderRef = (r) => {
        if (typeof r === "string") return `<li>${r}</li>`;
        const urlHtml = r.url
          ? `<a class="ref-link" href="${r.url}" target="_blank" rel="noopener noreferrer">رابط المصدر ↗</a>`
          : "";
        const noteHtml = r.note ? `<div class="ref-note">${r.note}</div>` : "";
        return `<li><div class="ref-citation" dir="ltr">${r.citation}</div><div class="ref-meta">${noteHtml}${urlHtml}</div></li>`;
      };
      refsEl.innerHTML = CURRICULUM.map(
        (mod) => `
        <div class="glossary-ref-card">
          <h4>الوحدة ${mod.number}: ${mod.title}</h4>
          <ol class="references-list">
            ${(mod.references || []).map(renderRef).join("")}
          </ol>
        </div>
      `
      ).join("");
    }
  }

  // ============================================================
  // VIEW 6: PROGRESS DASHBOARD & STRICT CERTIFICATE LOCK
  // ============================================================
  function renderDashboard() {
    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
      return;
    }
    const elig = getCertificateEligibility();
    const stats = elig.stats;

    const kpiGrid = document.getElementById("dashboardSummaryGrid");
    if (kpiGrid) {
      kpiGrid.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-label">نسبة إتمام البرنامج</div>
          <div class="kpi-value">${stats.pct}%</div>
          <div class="kpi-sub">${stats.completedCount} من ${stats.total} درسًا مكتملًا</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">الاختبارات المجتازة</div>
          <div class="kpi-value">${stats.passedQuizzes} / ${stats.totalQuizzes}</div>
          <div class="kpi-sub">${stats.avgQuiz ? `متوسط الدرجات: ${stats.avgQuiz}%` : "الحد الأدنى للاجتياز 75%"}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">محاكاة الحالات التفاعلية</div>
          <div class="kpi-value">${stats.completedSimulations} / ${stats.totalSimulations}</div>
          <div class="kpi-sub">${stats.completedSimulations ? `متوسط جودة القرارات: ${stats.avgSimPct}%` : "6 حالات تنفيذية متاحة"}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">حالة الشهادة</div>
          <div class="kpi-value" style="font-size:21px; padding-top:4px; color:${elig.eligible ? "var(--success-600)" : "var(--gold-600)"};">
            ${elig.eligible ? "مؤهّل للإصدار ✓" : "مقفلة حتى الإتمام"}
          </div>
          <div class="kpi-sub">${elig.eligible ? "يمكنك تحميلها وطباعتها فورًا بالأسفل" : formatRemainingLessons(stats.total - stats.completedCount)}</div>
        </div>
      `;
    }

    const modRows = document.getElementById("dashboardModuleRows");
    if (modRows) {
      modRows.innerHTML = CURRICULUM.map((mod) => {
        const ms = getModuleStats(mod);
        const nextL = mod.lessons.find((l) => !state.completed[l.id]) || mod.lessons[0];
        const scoreLabel = ms.quizScore
          ? `الاختبار: ${ms.quizScore.pct}% ${ms.quizScore.passed ? "✓" : "(يحتاج 75%)"}`
          : "الاختبار: لم يُجرَ بعد";
        const simLabel =
          ms.simRecord && ms.simRecord.completed
            ? `المحاكاة: ${ms.simRecord.score}/9 (${ms.simRecord.pct}%) ✓`
            : "المحاكاة: لم تكتمل";

        return `
          <div class="mod-prog-row">
            <div class="mod-prog-top">
              <strong>الوحدة ${mod.number}: ${mod.title}</strong>
              <span class="chip ${ms.pct === 100 ? "chip-teal" : "chip-slate"}">${ms.pct}%</span>
            </div>
            <div class="progress-row" style="margin-bottom:10px;">
              <div class="progress-track"><div class="progress-fill" style="width:${ms.pct}%"></div></div>
              <span>${ms.done}/${ms.total}</span>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:13px; color:var(--ink-600);">
              <span>${scoreLabel} &nbsp;•&nbsp; ${simLabel}</span>
              <div style="display:flex; gap:6px;">
                <button class="btn btn-outline btn-sm" data-dash-sim="${mod.id}">المحاكاة</button>
                <button class="btn btn-outline btn-sm" data-dash-lesson="${nextL.id}">
                  ${ms.pct === 100 ? "مراجعة" : "متابعة"}
                </button>
              </div>
            </div>
          </div>
        `;
      }).join("");

      modRows.querySelectorAll("[data-dash-lesson]").forEach((b) => {
        b.addEventListener("click", () => navigateTo("player", b.dataset.dashLesson));
      });
      modRows.querySelectorAll("[data-dash-sim]").forEach((b) => {
        b.addEventListener("click", () => navigateTo("simulations", null, b.dataset.dashSim));
      });
    }

    const notesEl = document.getElementById("dashboardNotesList");
    if (notesEl) {
      const entries = Object.entries(state.notes).filter(([, v]) => v && v.trim());
      if (!entries.length) {
        notesEl.innerHTML = `<p style="color:var(--ink-500); font-size:14px;">لم تُدوّن أي ملاحظات بعد. يمكنك كتابة ملاحظاتك أسفل كل درس داخل بيئة التعلم.</p>`;
      } else {
        notesEl.innerHTML = entries
          .map(([lessonId, text]) => {
            const l = LESSON_MAP[lessonId];
            return `
              <div class="note-preview-card">
                <h4>${l ? l.title : lessonId}</h4>
                <p>${escapeHtml(text)}</p>
              </div>
            `;
          })
          .join("");
      }
    }

    // Strict Certificate Controls & Checklist
    const certInput = document.getElementById("certNameInput");
    if (certInput) {
      certInput.value = state.certName || (authUser && authUser.name) || "";
      certInput.disabled = !elig.eligible;
    }

    const reqBox = document.getElementById("certRequirementsBox");
    if (reqBox) {
      let serverMeta = "غير مفعّل بعد";
      if (elig.serverCertOk) {
        serverMeta = "موثّق في الشيت ✓";
      } else if (!elig.trackingConfigured) {
        serverMeta = "بانتظار إعداد config.js";
      } else if (!elig.authOk) {
        serverMeta = "يتطلب دخول جوجل";
      } else {
        serverMeta = "بانتظار تأكيد الخادم";
      }

      const items = [
        {
          ok: elig.lessonsOk,
          label: "إتمام جميع دروس البرنامج بنسبة 100%",
          meta: `${stats.completedCount} / ${stats.total} درسًا`,
        },
        {
          ok: elig.quizzesOk,
          label: "اجتياز جميع اختبارات الوحدات الست (≥ 75% لكل اختبار)",
          meta: `${stats.passedQuizzes} / ${stats.totalQuizzes} اختبارات`,
        },
      ];
      if (elig.authRequired || elig.serverRequired) {
        items.push({
          ok: elig.authOk && elig.serverCertOk,
          label: "الدخول بحساب جوجل وتأكيد الدرجات في شيت Google Drive",
          meta: serverMeta,
        });
      }
      reqBox.innerHTML = items
        .map(
          (it) => `
        <div class="cert-req-item">
          <span class="cert-req-left">
            <span class="cert-req-icon ${it.ok ? "ok" : "pending"}">${it.ok ? "✓" : "!"}</span>
            <span>${it.label}</span>
          </span>
          <span class="chip ${it.ok ? "chip-teal" : "chip-slate"}">${it.meta}</span>
        </div>
      `
        )
        .join("");
    }

    const certMsg = document.getElementById("certStatusMsg");
    if (certMsg) {
      certMsg.textContent = elig.eligible
        ? "تهانينا! لقد أتممت جميع الدروس واجتزت جميع الاختبارات بنجاح. راجع اسمك أدناه لتحميل أو طباعة شهادتك المعتمدة."
        : `الشهادة مقفلة حاليًا؛ يتبقّى لإصدارها: ${elig.missingSummary}.`;
    }

    const lockDetail = document.getElementById("certLockDetail");
    if (lockDetail && !elig.eligible) {
      lockDetail.textContent = `لإصدار الشهادة يتبقّى: ${elig.missingSummary}.`;
    }
    const lockCta = document.getElementById("certContinueLearningBtn");
    if (lockCta && !elig.eligible) {
      if (!elig.lessonsOk || !elig.quizzesOk) {
        lockCta.textContent = "متابعة استكمال الدروس والاختبارات ←";
      } else if (!elig.trackingConfigured) {
        lockCta.textContent = "عرض حالة تفعيل جوجل والشيت";
      } else if (!elig.authOk || !sessionIdToken) {
        lockCta.textContent = "الدخول بحساب جوجل لتأكيد الشهادة";
      } else {
        lockCta.textContent = "تأكيد الدرجات في الشيت وإصدار الشهادة ✓";
      }
    }

    const dlBtn = document.getElementById("downloadCertBtn");
    const prBtn = document.getElementById("printCertBtn");
    if (dlBtn) {
      dlBtn.disabled = !elig.eligible;
      dlBtn.setAttribute("aria-disabled", String(!elig.eligible));
    }
    if (prBtn) {
      prBtn.disabled = !elig.eligible;
      prBtn.setAttribute("aria-disabled", String(!elig.eligible));
    }

    updateCertificatePreview();
  }

  function updateCertificatePreview() {
    const elig = getCertificateEligibility();
    const stats = elig.stats;
    const paper = document.getElementById("certificatePaper");
    if (paper) {
      paper.classList.toggle("cert-unlocked", elig.eligible);
    }

    const name = (state.certName || (authUser && authUser.name) || "").trim() || "اسم المتدرب";
    const today = new Date().toLocaleDateString("ar-EG", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    document.getElementById("certPreviewName").textContent = name;
    const displayDate =
      elig.eligible && state.serverCert && state.serverCert.certIssueDate
        ? state.serverCert.certIssueDate.split(" ")[0]
        : elig.eligible
          ? today
          : "—";
    document.getElementById("certDateVal").textContent = displayDate;
    document.getElementById("certScoreVal").textContent = `${stats.pct}% • ${stats.passedQuizzes}/${stats.totalQuizzes}`;
    document.getElementById("certSealBadge").textContent = elig.eligible
      ? "موثّقة ومعتمدة • 100%"
      : "مقفلة حتى الإتمام";

    if (elig.eligible) {
      const code =
        (state.serverCert && state.serverCert.certCode) ||
        (!CONFIG.requireServerCertVerification ? computeCertCode(name, authUser && authUser.email) : "");
      state.certCode = code;
      document.getElementById("certCodeVal").textContent = code || "مقفل";
    } else {
      document.getElementById("certCodeVal").textContent = "مقفل";
    }
  }

  function printCertificate() {
    const elig = getCertificateEligibility();
    if (!elig.eligible) {
      showToast(`لا يمكن طباعة الشهادة قبل استيفاء الشروط: ${elig.missingSummary}`);
      return;
    }
    const recipient = (state.certName || "").trim();
    if (!recipient) {
      showToast("يرجى كتابة الاسم الذي ترغب بظهوره على الشهادة أولًا.");
      document.getElementById("certNameInput")?.focus();
      return;
    }
    window.print();
  }

  function downloadCertificatePng() {
    const elig = getCertificateEligibility();
    if (!elig.eligible) {
      showToast(`لا يمكن تحميل الشهادة قبل استيفاء الشروط: ${elig.missingSummary}`);
      return;
    }
    const stats = elig.stats;
    const recipient = (state.certName || "").trim();
    if (!recipient) {
      showToast("يرجى كتابة الاسم الذي ترغب بظهوره على الشهادة أولًا.");
      document.getElementById("certNameInput")?.focus();
      return;
    }

    const codeTxt =
      (state.serverCert && state.serverCert.certCode) ||
      (!CONFIG.requireServerCertVerification ? computeCertCode(recipient, authUser && authUser.email) : "");
    if (!codeTxt) {
      showToast("يتطلب تحميل الشهادة رمز تحقق صادرًا من خادم شيت المتابعة.");
      return;
    }
    state.certCode = codeTxt;
    updateCertificatePreview();

    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1120;
    const ctx = canvas.getContext("2d");

    const bg = ctx.createLinearGradient(0, 0, 1600, 1120);
    bg.addColorStop(0, "#FFFFFF");
    bg.addColorStop(1, "#F8F5EC");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1600, 1120);

    ctx.strokeStyle = "#0B1F2E";
    ctx.lineWidth = 14;
    ctx.strokeRect(42, 42, 1516, 1036);

    ctx.strokeStyle = "#C89B3C";
    ctx.lineWidth = 4;
    ctx.strokeRect(68, 68, 1464, 984);

    ctx.fillStyle = "#0B1F2E";
    ctx.fillRect(68, 68, 1464, 150);

    ctx.fillStyle = "#0D7A6F";
    ctx.fillRect(1390, 108, 72, 72);
    ctx.strokeStyle = "#E5C068";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(1404, 158);
    ctx.lineTo(1448, 158);
    ctx.stroke();
    ctx.strokeStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.moveTo(1412, 144);
    ctx.lineTo(1440, 144);
    ctx.moveTo(1420, 130);
    ctx.lineTo(1432, 130);
    ctx.stroke();

    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 40px Cairo, 'Noto Kufi Arabic', sans-serif";
    ctx.fillText("أكاديمية أفق للمهارات القيادية", 1365, 148);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "500 20px sans-serif";
    ctx.fillText("OFOQ EXECUTIVE LEARNING ACADEMY", 1365, 182);

    ctx.textAlign = "center";
    ctx.fillStyle = "#C89B3C";
    ctx.font = "700 30px Cairo, 'Noto Kufi Arabic', sans-serif";
    ctx.fillText("شـهـادة إتـمـام مـهـنـيـة مـعـتـمـدة", 800, 325);

    ctx.fillStyle = "#475569";
    ctx.font = "500 28px 'IBM Plex Sans Arabic', Cairo, sans-serif";
    ctx.fillText("تشهد أكاديمية أفق بأن المتدرب / المتدربة", 800, 395);

    ctx.fillStyle = "#0B1F2E";
    ctx.font = "800 62px Cairo, 'Noto Kufi Arabic', sans-serif";
    ctx.fillText(recipient, 800, 505);

    ctx.strokeStyle = "#0D7A6F";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(520, 535);
    ctx.lineTo(1080, 535);
    ctx.stroke();

    ctx.fillStyle = "#1E293B";
    ctx.font = "600 27px 'IBM Plex Sans Arabic', Cairo, sans-serif";
    ctx.fillText("قد أتمّ بنجاح 100% من متطلبات برنامج المهارات المهنية والقيادية (24 درسًا) واجتاز جميع الاختبارات الستة", 800, 610);
    ctx.fillStyle = "#475569";
    ctx.font = "400 22px 'IBM Plex Sans Arabic', Cairo, sans-serif";
    ctx.fillText("التفكير التحليلي • التواصل التنفيذي • المرونة المعرفية • القيادة التعاونية", 800, 662);
    ctx.fillText("الثقافة الرقمية وتحليل البيانات وحوكمة الذكاء الاصطناعي • التنفيذ الاستراتيجي وإدارة التغيير", 800, 702);

    ctx.strokeStyle = "#E2D9C5";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(150, 825);
    ctx.lineTo(1450, 825);
    ctx.stroke();

    const dateTxt = document.getElementById("certDateVal").textContent;
    const cols = [
      { x: 1220, label: "تاريخ الإصدار", val: dateTxt },
      { x: 800, label: "الإنجاز ومتوسط الاختبارات", val: `100% • ${stats.avgQuiz}%` },
      { x: 380, label: "رمز التحقق", val: codeTxt },
    ];
    cols.forEach((c) => {
      ctx.fillStyle = "#64748B";
      ctx.font = "600 21px 'IBM Plex Sans Arabic', sans-serif";
      ctx.fillText(c.label, c.x, 890);
      ctx.fillStyle = "#0B1F2E";
      ctx.font = "800 26px Cairo, sans-serif";
      ctx.fillText(c.val, c.x, 935);
    });

    const link = document.createElement("a");
    link.download = `Ofoq-Academy-Certificate-${codeTxt}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("تهانينا! تم تحميل شهادتك المعتمدة بنجاح.");
  }

  // ============================================================
  // GLOBAL EVENT LISTENERS & INIT
  // ============================================================
  function init() {
    // Top nav buttons
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo(btn.dataset.nav));
    });

    // Account pill & modal close
    document.getElementById("accountBtn")?.addEventListener("click", () => openAuthModal(false));
    document.getElementById("closeAuthModalBtn")?.addEventListener("click", closeAuthModal);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const backdrop = document.getElementById("authModalBackdrop");
        if (backdrop && !backdrop.hidden) closeAuthModal();
      }
    });
    document.getElementById("authModalBackdrop")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) {
        const closeBtn = document.getElementById("closeAuthModalBtn");
        if (!closeBtn || closeBtn.style.display !== "none") closeAuthModal();
      }
    });

    // Mobile nav toggle
    const menuToggle = document.getElementById("menuToggle");
    const mainNav = document.getElementById("mainNav");
    menuToggle?.addEventListener("click", () => {
      const open = mainNav.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(open));
    });

    // Hero buttons
    document.getElementById("heroStartBtn")?.addEventListener("click", () => {
      const firstIncomplete = ALL_LESSONS.find((l) => !state.completed[l.id]);
      if (!firstIncomplete) navigateTo("progress");
      else navigateTo("player", firstIncomplete.id);
    });

    document.getElementById("heroPreviewPlay")?.addEventListener("click", () => {
      navigateTo("player", "m1-l1");
    });

    // Continue learning button inside certificate lock overlay
    document.getElementById("certContinueLearningBtn")?.addEventListener("click", () => {
      const elig = getCertificateEligibility();
      if (!elig.lessonsOk || !elig.quizzesOk) {
        const firstIncomplete =
          ALL_LESSONS.find((l) => !state.completed[l.id]) ||
          ALL_LESSONS.find((l) => l.type === "quiz" && !(state.quizScores[l.id] && state.quizScores[l.id].passed));
        if (firstIncomplete) navigateTo("player", firstIncomplete.id);
      } else if (elig.trackingConfigured && elig.authOk && sessionIdToken && !elig.serverCertOk) {
        syncProgressToSheet("certificate_verify", true);
      } else {
        openAuthModal(false);
      }
    });

    // Course sidebar mobile toggles
    const sidebar = document.getElementById("courseSidebar");
    document.getElementById("toggleSidebarBtn")?.addEventListener("click", () => {
      sidebar.classList.add("open");
    });
    document.getElementById("closeSidebarBtn")?.addEventListener("click", () => {
      sidebar.classList.remove("open");
    });

    // Media filter tabs
    document.querySelectorAll("[data-media-filter]").forEach((tab) => {
      tab.addEventListener("click", () => {
        currentMediaFilter = tab.dataset.mediaFilter;
        document.querySelectorAll("[data-media-filter]").forEach((t) =>
          t.classList.toggle("active", t === tab)
        );
        renderMediaLibrary();
      });
    });

    // Glossary live search
    document.getElementById("glossarySearchInput")?.addEventListener("input", (e) => {
      currentGlossaryQuery = e.target.value;
      renderGlossary();
    });

    // Certificate controls
    document.getElementById("certNameInput")?.addEventListener("input", (e) => {
      state.certName = e.target.value;
      saveState("name_updated");
      updateCertificatePreview();
    });

    document.getElementById("downloadCertBtn")?.addEventListener("click", downloadCertificatePng);
    document.getElementById("printCertBtn")?.addEventListener("click", printCertificate);

    // Manual sync button
    document.getElementById("manualSyncBtn")?.addEventListener("click", () => {
      syncProgressToSheet("manual_sync", true);
    });

    // Reset progress
    document.getElementById("resetProgressBtn")?.addEventListener("click", () => {
      if (
        window.confirm(
          "هل أنت متأكد من رغبتك في إعادة ضبط جميع بيانات التقدم ونتائج الاختبارات ومحاكاة الحالات والملاحظات؟"
        )
      ) {
        localStorage.removeItem(getActiveStorageKey());
        localStorage.removeItem(LEGACY_V2_KEY);
        localStorage.removeItem(LEGACY_V1_KEY);
        state = createEmptyState();
        quizSelections = {};
        quizSubmitted = {};
        currentLessonId = ALL_LESSONS[0].id;
        currentSimStageIdx = 0;
        renderHeaderStats();
        renderDashboard();
        showToast("تمت إعادة ضبط التقدم بنجاح.");
      }
    });

    // Preload Google Identity Services if configured
    if (isGoogleModeActive()) {
      if (authUser && authUser.provider !== "google") {
        saveAuthUser(null);
        state = loadState();
      }
      ensureGoogleGsiLoaded();
    }

    if (!hasCourseAccess()) {
      clearProtectedViewsDom();
    }
    renderAccountPill();
    updateNavGateState();
    renderHeaderStats();
    renderOverview();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
