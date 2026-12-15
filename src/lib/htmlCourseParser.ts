import type { CourseTheme, CourseType, VisibilityMode } from '../types';

export interface ParsedHtmlCourse {
  title: string;
  description: string;
  theme: CourseTheme;
  niveau: number;
  duree: string;
  type: CourseType;
  visibility_mode: VisibilityMode;
  auto_inscription: boolean;
  color: string;
  syllabus: string[];
  availability_date: string | null;
  html_content: string;
  detectedFields: string[];
}

const VALID_THEMES: CourseTheme[] = [
  'Management',
  'Communication',
  'Commerciale',
  'Relation client',
  'Soft skills',
];

function normalizeTheme(raw?: string | null): CourseTheme {
  if (!raw) return 'Management';
  const lower = raw.toLowerCase().trim();
  const exact = VALID_THEMES.find((t) => t.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.includes('comm') && !lower.includes('commer')) return 'Communication';
  if (lower.includes('commer') || lower.includes('vent')) return 'Commerciale';
  if (lower.includes('client') || lower.includes('relation')) return 'Relation client';
  if (lower.includes('soft') || lower.includes('savoir')) return 'Soft skills';
  return 'Management';
}

function normalizeVisibility(raw?: string | null): VisibilityMode {
  if (!raw) return 'assigned_only';
  const lower = raw.toLowerCase().trim();
  if (lower === 'auto_enrollment_with_validation' || lower.includes('auto')) {
    return 'auto_enrollment_with_validation';
  }
  if (lower === 'unlock_by_progression' || lower.includes('unlock') || lower.includes('progression')) {
    return 'unlock_by_progression';
  }
  if (lower === 'mandatory' || lower.includes('obligatoire')) {
    return 'mandatory';
  }
  return 'assigned_only';
}

function normalizeType(raw?: string | null): CourseType {
  if (!raw) return 'obligatoire';
  return raw.toLowerCase().includes('info') ? 'information' : 'obligatoire';
}

function normalizeNiveau(raw?: string | number | null): number {
  if (typeof raw === 'number' && raw >= 1 && raw <= 4) return raw;
  const match = String(raw || '').match(/[1-4]/);
  return match ? parseInt(match[0], 10) : 1;
}

export function parseCourseFromHtml(htmlContent: string, fileName = 'module.html'): ParsedHtmlCourse {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlContent, 'text/html');
  const detectedFields: string[] = [];

  // 1. Chercher un bloc JSON dédié <script type="application/json" id="course-metadata">
  let jsonMeta: Record<string, unknown> = {};
  const jsonScript =
    doc.querySelector('script#course-metadata[type="application/json"]') ||
    doc.querySelector('script[data-course-meta]');
  if (jsonScript?.textContent) {
    try {
      jsonMeta = JSON.parse(jsonScript.textContent.trim());
    } catch {
      // Ignore invalid JSON and fall back to meta/DOM
    }
  }

  // Helper pour lire les balises <meta>
  const getMeta = (...names: string[]): string | null => {
    for (const name of names) {
      const el =
        doc.querySelector(`meta[name="${name}"]`) ||
        doc.querySelector(`meta[property="${name}"]`);
      const content = el?.getAttribute('content')?.trim();
      if (content) return content;
    }
    return null;
  };

  // Titre
  const fallbackName = fileName.replace(/\.(html?|HTML?)$/, '').replace(/[-_]+/g, ' ').trim();
  const rawTitle =
    (typeof jsonMeta.title === 'string' && jsonMeta.title.trim()) ||
    getMeta('course:title', 'og:title', 'title') ||
    doc.querySelector('title')?.textContent?.trim() ||
    doc.querySelector('h1')?.textContent?.trim() ||
    fallbackName ||
    'Module HTML importé';
  if (jsonMeta.title || getMeta('course:title', 'og:title') || doc.querySelector('title') || doc.querySelector('h1')) {
    detectedFields.push('Titre');
  }

  // Description
  const firstParagraph = Array.from(doc.querySelectorAll('p'))
    .map((p) => p.textContent?.trim() || '')
    .find((txt) => txt.length > 20);
  const rawDescription =
    (typeof jsonMeta.description === 'string' && jsonMeta.description.trim()) ||
    getMeta('course:description', 'description', 'og:description') ||
    firstParagraph ||
    `Module interactif HTML : ${rawTitle}`;
  if (jsonMeta.description || getMeta('course:description', 'description', 'og:description') || firstParagraph) {
    detectedFields.push('Description');
  }

  // Thématique
  const rawTheme =
    (typeof jsonMeta.theme === 'string' && jsonMeta.theme) ||
    getMeta('course:theme', 'theme', 'category', 'course:category');
  if (rawTheme) detectedFields.push('Thématique');
  const theme = normalizeTheme(rawTheme || `${rawTitle} ${rawDescription}`);

  // Niveau
  const rawNiveau =
    (jsonMeta.niveau as string | number | undefined) ??
    (jsonMeta.level as string | number | undefined) ??
    getMeta('course:niveau', 'course:level', 'level');
  if (rawNiveau !== undefined && rawNiveau !== null) detectedFields.push('Niveau');
  const niveau = normalizeNiveau(rawNiveau);

  // Durée
  const bodyDurationMatch = doc.body?.textContent?.match(/\b(\d+\s*(?:h(?:\s*\d+)?|min(?:utes?)?|mn))\b/i);
  const rawDuree =
    (typeof jsonMeta.duree === 'string' && jsonMeta.duree.trim()) ||
    (typeof jsonMeta.duration === 'string' && jsonMeta.duration.trim()) ||
    getMeta('course:duree', 'course:duration', 'duration') ||
    bodyDurationMatch?.[1] ||
    '30 min';
  if (jsonMeta.duree || jsonMeta.duration || getMeta('course:duree', 'course:duration', 'duration') || bodyDurationMatch) {
    detectedFields.push('Durée');
  }

  // Type
  const rawType =
    (typeof jsonMeta.type === 'string' && jsonMeta.type) ||
    getMeta('course:type');
  if (rawType) detectedFields.push('Type');
  const type = normalizeType(rawType);

  // Mode de visibilité
  const rawVisibility =
    (typeof jsonMeta.visibility_mode === 'string' && jsonMeta.visibility_mode) ||
    getMeta('course:visibility', 'course:visibility_mode');
  if (rawVisibility) detectedFields.push('Visibilité');
  const visibility_mode = normalizeVisibility(rawVisibility);

  // Couleur
  const rawColor =
    (typeof jsonMeta.color === 'string' && jsonMeta.color) ||
    getMeta('course:color', 'theme-color') ||
    '#00afa9';
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#00afa9';

  // Syllabus
  let syllabus: string[] = [];
  if (Array.isArray(jsonMeta.syllabus)) {
    syllabus = jsonMeta.syllabus.map((s) => String(s).trim()).filter(Boolean);
  } else {
    const metaSyllabus = getMeta('course:syllabus');
    if (metaSyllabus) {
      syllabus = metaSyllabus
        .split(/[|;\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      const domSyllabus = Array.from(
        doc.querySelectorAll('[data-syllabus] li, .syllabus li, section h2, main h2')
      )
        .map((el) => el.textContent?.trim() || '')
        .filter((txt) => txt.length > 2 && txt.length < 120)
        .slice(0, 8);
      syllabus = domSyllabus;
    }
  }
  if (syllabus.length > 0) detectedFields.push('Syllabus');

  const auto_inscription =
    typeof jsonMeta.auto_inscription === 'boolean'
      ? jsonMeta.auto_inscription
      : visibility_mode === 'auto_enrollment_with_validation';

  const availability_date =
    (typeof jsonMeta.availability_date === 'string' && jsonMeta.availability_date) ||
    getMeta('course:availability_date') ||
    null;

  return {
    title: rawTitle,
    description: rawDescription,
    theme,
    niveau,
    duree: rawDuree,
    type,
    visibility_mode,
    auto_inscription,
    color,
    syllabus,
    availability_date,
    html_content: htmlContent,
    detectedFields,
  };
}

export function generateSampleHtmlCourse(): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Communication assertive en équipe</title>
  <meta name="description" content="Maîtriser les techniques d'écoute active et de feedback constructif au quotidien." />
  <meta name="course:theme" content="Communication" />
  <meta name="course:niveau" content="2" />
  <meta name="course:duree" content="45 min" />
  <meta name="course:type" content="obligatoire" />
  <meta name="course:visibility" content="auto_enrollment_with_validation" />
  <meta name="course:color" content="#00afa9" />
  <meta name="course:syllabus" content="Les bases de l'écoute active | Formuler un feedback structuré | Gérer les objections avec calme" />
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 40px; background: #f4f7f8; color: #1f2d32; }
    .card { max-width: 760px; margin: 0 auto; background: #fff; border-radius: 14px; padding: 36px; border: 1px solid #dce7e9; }
    h1 { color: #096475; margin-top: 0; }
    button { background: #00afa9; color: #fff; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 1rem; }
    button:hover { background: #096475; }
  </style>
</head>
<body>
  <main class="card">
    <h1>Communication assertive en équipe</h1>
    <p>Maîtriser les techniques d'écoute active et de feedback constructif au quotidien.</p>
    <h2>1. Les bases de l'écoute active</h2>
    <p>Reformuler, questionner de manière ouverte et valider la compréhension mutuelle.</p>
    <h2>2. Formuler un feedback structuré</h2>
    <p>Utiliser la méthode DESC : Décrire, Exprimer, Spécifier, Conclure.</p>
    <p style="margin-top: 28px;">
      <button onclick="completeModule()">Valider et terminer le module</button>
    </p>
  </main>
  <script>
    function completeModule() {
      window.parent.postMessage({ type: 'COURSE_COMPLETED', score: 100 }, '*');
    }
  </script>
</body>
</html>`;
}

export function injectConnecteoCourseBridge(
  rawHtml: string,
  options: {
    courseId: number;
    courseTitle: string;
    passingScore?: number;
  }
): string {
  if (!rawHtml || typeof rawHtml !== 'string') return rawHtml || '';
  if (rawHtml.includes('__CONNECTEO_LMS_BRIDGE__')) return rawHtml;

  const configJson = JSON.stringify({
    courseId: options.courseId,
    courseTitle: options.courseTitle,
    passingScore:
      typeof options.passingScore === 'number' && !Number.isNaN(options.passingScore)
        ? Math.max(0, Math.min(100, Math.round(options.passingScore)))
        : 70,
  }).replace(/<\/script/gi, '<\\/script');

  const bridgeScript = `
<script id="connecteo-auto-lms-bridge">
(function(){
  if (window.__CONNECTEO_LMS_BRIDGE__) return;
  window.__CONNECTEO_LMS_BRIDGE__ = true;
  var CFG = ${configJson};
  var state = {
    activeSeconds: 0,
    quizzes: {},
    progressPercent: 0,
    completed: false,
    finalScore: null,
    passed: null,
    lastDomScanSig: ''
  };

  function post(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(Object.assign({ source: 'connecteo-bridge', courseId: CFG.courseId }, payload), '*');
      }
    } catch (e) {}
  }

  function computeAverageScore() {
    var keys = Object.keys(state.quizzes);
    if (keys.length === 0) return null;
    var sum = 0;
    for (var i = 0; i < keys.length; i++) {
      sum += Number(state.quizzes[keys[i]].percent || 0);
    }
    return Math.round(sum / keys.length);
  }

  function getQuizSummaryList() {
    return Object.keys(state.quizzes).map(function(k) {
      return { id: k, label: state.quizzes[k].label || k, percent: state.quizzes[k].percent };
    });
  }

  function emitTelemetry() {
    var avg = computeAverageScore();
    post({
      type: 'CONNECTEO_COURSE_TELEMETRY',
      timeSpentSeconds: state.activeSeconds,
      averageScore: avg,
      quizScores: getQuizSummaryList(),
      progressPercent: state.progressPercent,
      completed: state.completed,
      passed: state.passed
    });
  }

  // Suivi fiable du temps actif (onglet/fenêtre visible)
  window.setInterval(function() {
    if (!document.hidden) {
      state.activeSeconds += 1;
      if (state.activeSeconds % 5 === 0) {
        emitTelemetry();
      }
    }
  }, 1000);

  // API publique pour modules personnalisés
  window.ConnecteoLMS = {
    reportQuiz: function(quizId, score, maxScore, label) {
      var num = Number(score);
      var pct = typeof maxScore === 'number' && maxScore > 0
        ? Math.round((num / maxScore) * 100)
        : Math.round(num);
      pct = Math.max(0, Math.min(100, pct));
      var key = String(quizId || ('quiz_' + (Object.keys(state.quizzes).length + 1)));
      state.quizzes[key] = { percent: pct, label: label || key };
      var avg = computeAverageScore();
      post({
        type: 'COURSE_QUIZ_RESULT',
        quizId: key,
        label: label || key,
        score: pct,
        averageScore: avg,
        quizScores: getQuizSummaryList(),
        timeSpentSeconds: state.activeSeconds
      });
      emitTelemetry();
      return avg;
    },
    reportProgress: function(pct) {
      var val = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      if (val > state.progressPercent) state.progressPercent = val;
      emitTelemetry();
    },
    completeCourse: function(scoreOverride, meta) {
      var avg = computeAverageScore();
      var resolvedScore = typeof scoreOverride === 'number' && !isNaN(scoreOverride)
        ? Math.round(scoreOverride)
        : (avg !== null ? avg : 100);
      resolvedScore = Math.max(0, Math.min(100, resolvedScore));
      var passed = resolvedScore >= CFG.passingScore;
      state.completed = true;
      state.finalScore = resolvedScore;
      state.passed = passed;
      state.progressPercent = 100;
      post(Object.assign({
        type: 'COURSE_COMPLETED',
        score: resolvedScore,
        passed: passed,
        passingScore: CFG.passingScore,
        timeSpentSeconds: state.activeSeconds,
        quizScores: getQuizSummaryList()
      }, meta || {}));
      emitTelemetry();
      updateDock();
    },
    submitEvaluation: function(evalData) {
      post(Object.assign({ type: 'COURSE_EVALUATION' }, evalData || {}));
    }
  };

  // Compatibilité SCORM 1.2 et SCORM 2004 (Articulate, Rise, iSpring, Captivate...)
  var scormStore = {};
  if (!window.API) {
    window.API = {
      LMSInitialize: function() { return 'true'; },
      LMSGetValue: function(k) { return scormStore[k] || ''; },
      LMSSetValue: function(k, v) {
        scormStore[k] = String(v);
        if (k === 'cmi.core.score.raw') {
          window.ConnecteoLMS.reportQuiz('scorm_main', Number(v), 100, 'Quiz SCORM');
        }
        if (k === 'cmi.core.lesson_status' && (v === 'completed' || v === 'passed' || v === 'failed')) {
          var raw = scormStore['cmi.core.score.raw'];
          var sc = raw !== undefined && raw !== '' ? Number(raw) : (v === 'failed' ? 0 : 100);
          window.ConnecteoLMS.completeCourse(sc, { scormStatus: v });
        }
        return 'true';
      },
      LMSCommit: function() { emitTelemetry(); return 'true'; },
      LMSFinish: function() {
        var st = scormStore['cmi.core.lesson_status'];
        if (st === 'completed' || st === 'passed' || st === 'failed') {
          var raw = scormStore['cmi.core.score.raw'];
          window.ConnecteoLMS.completeCourse(raw ? Number(raw) : 100);
        }
        return 'true';
      },
      LMSGetLastError: function() { return '0'; },
      LMSGetErrorString: function() { return ''; },
      LMSGetDiagnostic: function() { return ''; }
    };
  }
  if (!window.API_1484_11) {
    window.API_1484_11 = {
      Initialize: function() { return 'true'; },
      GetValue: function(k) { return scormStore[k] || ''; },
      SetValue: function(k, v) {
        scormStore[k] = String(v);
        if (k === 'cmi.score.scaled') {
          window.ConnecteoLMS.reportQuiz('scorm2004_main', Math.round(Number(v) * 100), 100, 'Quiz SCORM');
        } else if (k === 'cmi.score.raw') {
          window.ConnecteoLMS.reportQuiz('scorm2004_main', Number(v), 100, 'Quiz SCORM');
        }
        if ((k === 'cmi.completion_status' && v === 'completed') || (k === 'cmi.success_status' && (v === 'passed' || v === 'failed'))) {
          var scaled = scormStore['cmi.score.scaled'];
          var raw = scormStore['cmi.score.raw'];
          var sc = scaled ? Math.round(Number(scaled) * 100) : (raw ? Number(raw) : 100);
          window.ConnecteoLMS.completeCourse(sc);
        }
        return 'true';
      },
      Commit: function() { emitTelemetry(); return 'true'; },
      Terminate: function() { emitTelemetry(); return 'true'; },
      GetLastError: function() { return '0'; },
      GetErrorString: function() { return ''; },
      GetDiagnostic: function() { return ''; }
    };
  }

  // Détection générique pour les modules HTML créés par d'autres formateurs sans code LMS
  function scanGenericHtmlModule() {
    var totalH = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
    var viewH = window.innerHeight || document.documentElement.clientHeight || 1;
    if (totalH > viewH) {
      var scrollPct = Math.round(((window.scrollY + viewH) / totalH) * 100);
      if (scrollPct > state.progressPercent) {
        state.progressPercent = Math.min(100, scrollPct);
      }
    } else if (state.progressPercent < 25) {
      state.progressPercent = 25;
    }

    var slides = document.querySelectorAll('.slide, [data-slide], section.step');
    if (slides.length > 1) {
      for (var s = 0; s < slides.length; s++) {
        if (slides[s].classList.contains('active') || slides[s].getAttribute('aria-current') === 'step') {
          var slidePct = Math.round(((s + 1) / slides.length) * 100);
          if (slidePct > state.progressPercent) state.progressPercent = slidePct;
        }
      }
    }

    // Détection automatique des scores affichés dans des quiz HTML standards
    var nodes = document.querySelectorAll('[data-quiz-score], [data-score], .quiz-result, .score-box, [id*="quizResult"], [id*="scoreResult"]');
    nodes.forEach(function(el, idx) {
      if (el.closest('#connecteo-bridge-dock')) return;
      var explicit = el.getAttribute('data-quiz-score') || el.getAttribute('data-score');
      var txt = (el.textContent || '').trim();
      var pct = null;
      if (explicit !== null && explicit !== '' && !isNaN(Number(explicit))) {
        pct = Math.round(Number(explicit));
      } else if (txt.length > 0 && txt.length < 220) {
        var frac = txt.match(/(\\d+(?:[.,]\\d+)?)\\s*\\/\\s*(\\d+)/);
        var pctM = txt.match(/(\\d{1,3})\\s*%/);
        if (frac && Number(frac[2]) > 0 && Number(frac[1]) <= Number(frac[2])) {
          pct = Math.round((Number(frac[1].replace(',', '.')) / Number(frac[2])) * 100);
        } else if (pctM && Number(pctM[1]) <= 100 && /(score|note|résultat|moyenne|quiz|réussi|validation)/i.test(txt)) {
          pct = Number(pctM[1]);
        }
      }
      if (pct !== null && !isNaN(pct)) {
        var qKey = el.id || ('dom_quiz_' + idx);
        var prev = state.quizzes[qKey];
        if (!prev || prev.percent !== pct) {
          state.quizzes[qKey] = { percent: Math.max(0, Math.min(100, pct)), label: 'Quiz ' + (idx + 1) };
          emitTelemetry();
          updateDock();
        }
      }
    });
  }

  var isNativeModule = Boolean(
    document.querySelector('meta[name="connecteo:native-bridge"][content="true"]') ||
    window.__CONNECTEO_NATIVE_LMS__
  );

  function updateDock() {
    var dock = document.getElementById('connecteo-bridge-dock');
    if (!dock) return;
    if (isNativeModule || window.__CONNECTEO_NATIVE_LMS__) {
      dock.style.display = 'none';
      return;
    }
    var avg = computeAverageScore();
    var infoEl = document.getElementById('connecteo-dock-meta');
    var btnEl = document.getElementById('connecteo-dock-btn');
    if (infoEl) {
      var parts = [];
      if (avg !== null) parts.push('Moyenne quiz : ' + avg + '%');
      parts.push(state.completed ? (state.passed ? 'Terminé · Réussi' : 'Terminé · Échoué') : 'Suivi Connecteo actif');
      infoEl.textContent = parts.join(' · ');
    }
    if (btnEl) {
      btnEl.textContent = state.completed ? 'Statut enregistré (' + (state.finalScore ?? 100) + '%)' : 'Valider le module';
      btnEl.style.background = state.completed ? '#096475' : '#00afa9';
    }
  }

  function mountDock() {
    if (isNativeModule || window.__CONNECTEO_NATIVE_LMS__) return;
    if (!document.body || document.getElementById('connecteo-bridge-dock')) return;
    var dock = document.createElement('div');
    dock.id = 'connecteo-bridge-dock';
    dock.setAttribute('style', 'position:fixed;right:14px;bottom:14px;z-index:2147483000;display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:10px;background:rgba(255,255,255,0.96);border:1px solid #d5e2e4;box-shadow:0 8px 24px rgba(15,35,44,0.12);font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#1b2c32;');
    dock.innerHTML = '<span id="connecteo-dock-meta" style="font-weight:600;color:#4f6670;">Suivi Connecteo actif</span>' +
      '<button id="connecteo-dock-btn" type="button" style="border:none;border-radius:7px;padding:7px 12px;background:#00afa9;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Valider le module</button>';
    document.body.appendChild(dock);
    var btn = document.getElementById('connecteo-dock-btn');
    if (btn) {
      btn.addEventListener('click', function() {
        scanGenericHtmlModule();
        var avg = computeAverageScore();
        window.ConnecteoLMS.completeCourse(avg !== null ? avg : 100);
      });
    }
    updateDock();
  }

  document.addEventListener('click', function() {
    window.setTimeout(scanGenericHtmlModule, 180);
  }, true);
  window.addEventListener('scroll', function() {
    scanGenericHtmlModule();
  }, { passive: true });
  window.addEventListener('pagehide', emitTelemetry);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() {
      mountDock();
      scanGenericHtmlModule();
      emitTelemetry();
    });
  } else {
    mountDock();
    scanGenericHtmlModule();
    emitTelemetry();
  }
})();
</script>`;

  if (/<\/body>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/body>/i, `${bridgeScript}\n</body>`);
  }
  return `${rawHtml}\n${bridgeScript}`;
}

