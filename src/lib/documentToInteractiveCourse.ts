import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import type {
  CourseTheme,
  InteractiveFormat,
  QuizQuestion,
} from '../types';

// Configure le worker PDF.js pour Vite
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
}

export interface ExtractedSlide {
  index: number;
  title: string;
  points: string[];
  notes?: string;
}

export interface ExtractedDocumentCourse {
  sourceType: 'pdf' | 'pptx' | 'ppt';
  fileName: string;
  suggestedTitle: string;
  suggestedDescription: string;
  suggestedTheme: CourseTheme;
  suggestedDuree: string;
  suggestedSyllabus: string[];
  slides: ExtractedSlide[];
  proposedQuiz: QuizQuestion[];
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function cleanFileNameToTitle(fileName: string): string {
  return fileName
    .replace(/\.(pdf|pptx?|PDF|PPTX?)$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectThemeFromContent(text: string): CourseTheme {
  const lower = text.toLowerCase();
  if (/(client|accueil|satisfaction|réclamation|écoute|relation)/.test(lower)) {
    return 'Relation client';
  }
  if (/(vente|commercial|prospection|négociation|objection|closing|clientèle)/.test(lower)) {
    return 'Commerciale';
  }
  if (/(management|équipe|leader|manager|déléguer|entretien|pilotage)/.test(lower)) {
    return 'Management';
  }
  if (/(communication|feedback|prise de parole|assertiv|présentation|message)/.test(lower)) {
    return 'Communication';
  }
  if (/(stress|temps|émotion|adaptabilité|soft skill|collaboration|posture)/.test(lower)) {
    return 'Soft skills';
  }
  return 'Management';
}

function estimateCourseDuration(slideCount: number): string {
  const mins = Math.max(15, Math.min(180, Math.round((slideCount * 3 + 6) / 5) * 5));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}`;
  }
  return `${mins} min`;
}

function normalizePoints(lines: string[]): { title: string; points: string[] } {
  const cleanLines = lines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1);

  if (cleanLines.length === 0) {
    return { title: 'Section sans texte', points: [] };
  }

  const first = cleanLines[0];
  const rest = cleanLines.slice(1);
  // Si la première ligne est courte, elle fait office de titre de slide/page
  if (first.length <= 95) {
    return {
      title: first,
      points: rest.slice(0, 12),
    };
  }

  // Sinon, extraire un titre court depuis la première phrase
  const sentenceEnd = first.search(/[.!?]\s/);
  const shortTitle =
    sentenceEnd > 10 && sentenceEnd < 80
      ? first.slice(0, sentenceEnd)
      : `${first.slice(0, 68)}...`;
  return {
    title: shortTitle,
    points: cleanLines.slice(0, 12),
  };
}

async function extractPdfSlides(file: File): Promise<ExtractedSlide[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const slides: ExtractedSlide[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const linesMap = new Map<number, Array<{ x: number; text: string }>>();

    content.items.forEach((rawItem) => {
      if (!('str' in rawItem) || typeof rawItem.str !== 'string') return;
      const text = rawItem.str.trim();
      if (!text) return;
      const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
      const x = Number(transform[4] || 0);
      const y = Math.round(Number(transform[5] || 0) / 4) * 4;
      const bucket = linesMap.get(y) || [];
      bucket.push({ x, text });
      linesMap.set(y, bucket);
    });

    const sortedYs = Array.from(linesMap.keys()).sort((a, b) => b - a);
    const lines = sortedYs.map((y) => {
      const items = (linesMap.get(y) || []).sort((a, b) => a.x - b.x);
      return items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim();
    });

    const { title, points } = normalizePoints(lines);
    if (points.length === 0 && title === 'Section sans texte') {
      slides.push({
        index: pageNum,
        title: `Page ${pageNum}`,
        points: ['Contenu visuel ou diapositive de présentation.'],
      });
    } else {
      slides.push({
        index: pageNum,
        title: title || `Page ${pageNum}`,
        points: points.length > 0 ? points : [title],
      });
    }
  }

  return slides;
}

function extractXmlParagraphs(xmlText: string): string[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const paragraphs: string[] = [];

  const pNodes = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'p'
  );

  pNodes.forEach((p) => {
    const tNodes = Array.from(p.getElementsByTagName('*')).filter(
      (el) => el.localName === 't'
    );
    const text = tNodes
      .map((t) => t.textContent || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) paragraphs.push(text);
  });

  return paragraphs;
}

async function extractPptxSlides(file: File): Promise<ExtractedSlide[]> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });

  if (slideFiles.length === 0) {
    throw new Error('Aucune diapositive détectée dans cette présentation.');
  }

  const slides: ExtractedSlide[] = [];

  for (let i = 0; i < slideFiles.length; i++) {
    const path = slideFiles[i];
    const slideNum = parseInt(path.match(/slide(\d+)\.xml/i)?.[1] || String(i + 1), 10);
    const xml = await zip.files[path].async('text');
    const paragraphs = extractXmlParagraphs(xml);

    let notesText = '';
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    if (zip.files[notesPath]) {
      const notesXml = await zip.files[notesPath].async('text');
      const notesParas = extractXmlParagraphs(notesXml).filter(
        (n) => !/^\d+$/.test(n)
      );
      notesText = notesParas.join(' ');
    }

    const { title, points } = normalizePoints(paragraphs);
    slides.push({
      index: i + 1,
      title: title === 'Section sans texte' ? `Diapositive ${i + 1}` : title,
      points:
        points.length > 0
          ? points
          : notesText
          ? [notesText]
          : ['Support de présentation Connecteo.'],
      notes: notesText || undefined,
    });
  }

  return slides;
}

async function extractLegacyPptSlides(file: File): Promise<ExtractedSlide[]> {
  // Tente d'abord au cas où un .ppt serait en réalité un conteneur OOXML
  try {
    return await extractPptxSlides(file);
  } catch {
    // Pour l'ancien format binaire .ppt (OLE2), extrait les segments texte lisibles
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const rawUtf8 = decoder.decode(bytes);
    const cleaned = rawUtf8
      .replace(/[^\x20-\x7E\u00C0-\u017F\n]/g, ' ')
      .split(/\s{3,}|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12 && /[a-zA-ZÀ-ÿ]{3,}/.test(s) && !/(Microsoft|PowerPoint|Root Entry|Arial|Calibri)/i.test(s));

    const unique = Array.from(new Set(cleaned)).slice(0, 60);
    if (unique.length === 0) {
      throw new Error(
        'Ce fichier .ppt binaire est protégé ou ne contient pas de texte extractible. Enregistrez-le en .pptx ou .pdf depuis PowerPoint.'
      );
    }

    const slides: ExtractedSlide[] = [];
    for (let i = 0; i < unique.length; i += 4) {
      const chunk = unique.slice(i, i + 4);
      slides.push({
        index: slides.length + 1,
        title: chunk[0].slice(0, 80),
        points: chunk.slice(1).length > 0 ? chunk.slice(1) : [chunk[0]],
      });
    }
    return slides;
  }
}

export function generateQuizProposals(
  slides: ExtractedSlide[],
  courseTitle: string
): QuizQuestion[] {
  const usable = slides.filter(
    (s) =>
      s.title &&
      s.points.length > 0 &&
      !s.points[0].startsWith('Contenu visuel') &&
      !s.points[0].startsWith('Support de présentation')
  );

  const questions: QuizQuestion[] = [];
  const allTitles = usable.map((s) => s.title).filter((t) => t.length > 4);
  const allPoints = usable.flatMap((s) => s.points).filter((p) => p.length > 15 && p.length < 150);

  // 1. Questions d'association concept / chapitre à partir des slides riches
  usable.forEach((slide, idx) => {
    if (questions.length >= 5) return;
    const candidatePoint = slide.points.find((p) => p.length >= 18 && p.length <= 150);
    if (!candidatePoint) return;

    const otherTitles = allTitles.filter((t) => t !== slide.title);
    const otherPoints = allPoints.filter((p) => p !== candidatePoint && !slide.points.includes(p));

    if (idx % 2 === 0 && otherPoints.length >= 2) {
      const distractors = otherPoints.slice(0, 2);
      const options = [
        candidatePoint,
        ...distractors,
        'Aucune de ces affirmations ne figure dans le module',
      ];
      questions.push({
        type: 'qcm_single',
        question: `Selon le module « ${slide.title} », quel point clé est exact ?`,
        options,
        correct: 0,
      });
    } else if (otherTitles.length >= 2) {
      const distractors = otherTitles.slice(0, 2);
      const options = [
        slide.title,
        ...distractors,
        'Introduction générale hors programme',
      ];
      questions.push({
        type: 'qcm_single',
        question: `Dans quelle section du cours aborde-t-on : « ${candidatePoint.slice(0, 95)}${candidatePoint.length > 95 ? '...' : ''} » ?`,
        options,
        correct: 0,
      });
    }
  });

  // Complète jusqu'à 3 questions minimum pour garantir une vraie validation par score (%)
  if (questions.length < 3 && usable.length > 0) {
    const themesFromSlides = usable.slice(0, 3).map((s) => s.title);
    questions.push({
      type: 'qcm_single',
      question: `Quel est l'objectif principal du parcours « ${courseTitle || usable[0].title} » ?`,
      options: [
        `Maîtriser les notions clés : ${themesFromSlides.join(', ')}`,
        'Archiver uniquement les documents sans mise en pratique',
        'Ignorer les procédures de suivi opérationnel',
      ],
      correct: 0,
    });
  }

  if (questions.length < 3) {
    questions.push({
      type: 'qcm_single',
      question: `Avez-vous pris connaissance de l'ensemble des ${slides.length} étape(s) de ce support ?`,
      options: [
        'Oui, tous les points clés et bonnes pratiques ont été assimilés',
        'Non, lecture partielle uniquement',
      ],
      correct: 0,
    });
  }

  return questions.slice(0, 6);
}

export async function parsePresentationOrPdf(
  file: File
): Promise<ExtractedDocumentCourse> {
  const lowerName = file.name.toLowerCase();
  let sourceType: 'pdf' | 'pptx' | 'ppt' = 'pdf';
  let slides: ExtractedSlide[] = [];

  if (lowerName.endsWith('.pdf')) {
    sourceType = 'pdf';
    slides = await extractPdfSlides(file);
  } else if (lowerName.endsWith('.pptx')) {
    sourceType = 'pptx';
    slides = await extractPptxSlides(file);
  } else if (lowerName.endsWith('.ppt')) {
    sourceType = 'ppt';
    slides = await extractLegacyPptSlides(file);
  } else {
    throw new Error('Format non supporté. Importez un fichier .pdf, .pptx ou .ppt.');
  }

  const fileFallbackTitle = cleanFileNameToTitle(file.name) || 'Formation Connecteo';
  const firstMeaningfulTitle =
    slides[0]?.title && !/^Page \d+$|^Diapositive \d+$/i.test(slides[0].title)
      ? slides[0].title
      : fileFallbackTitle;

  const suggestedTitle =
    firstMeaningfulTitle.length <= 75 ? firstMeaningfulTitle : fileFallbackTitle;

  const fullText = slides
    .map((s) => `${s.title} ${s.points.join(' ')}`)
    .join(' ');
  const suggestedTheme = detectThemeFromContent(`${suggestedTitle} ${fullText}`);

  const firstSummaryPoints = slides
    .slice(0, 2)
    .flatMap((s) => s.points)
    .filter((p) => p.length > 15)
    .slice(0, 2);

  const suggestedDescription =
    firstSummaryPoints.length > 0
      ? firstSummaryPoints.join(' — ').slice(0, 220)
      : `Formation interactive issue de ${file.name} (${slides.length} chapitres) avec quiz de validation.`;

  const suggestedSyllabus = slides
    .map((s) => s.title)
    .filter((t) => Boolean(t))
    .slice(0, 8);

  const suggestedDuree = estimateCourseDuration(slides.length);
  const proposedQuiz = generateQuizProposals(slides, suggestedTitle);

  return {
    sourceType,
    fileName: file.name,
    suggestedTitle,
    suggestedDescription,
    suggestedTheme,
    suggestedDuree,
    suggestedSyllabus,
    slides,
    proposedQuiz,
  };
}

export function buildInteractiveCourseHtml(params: {
  title: string;
  description: string;
  theme: CourseTheme;
  niveau: number;
  duree: string;
  accentColor: string;
  format: InteractiveFormat;
  slides: ExtractedSlide[];
  quiz: QuizQuestion[];
}): string {
  const {
    title,
    description,
    theme,
    niveau,
    duree,
    accentColor,
    format,
    slides,
    quiz,
  } = params;

  const safeColor = /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#00afa9';
  const payloadJson = safeJsonForInlineScript({
    format,
    slides: slides.map((s) => ({
      index: s.index,
      title: s.title,
      points: s.points,
      notes: s.notes || '',
    })),
    quiz: quiz.map((q) => ({
      type: q.type,
      question: q.question,
      options: q.options,
      correct: q.correct,
    })),
  });

  const formatLabel =
    format === 'slides'
      ? 'Diaporama interactif'
      : format === 'tabs'
      ? 'Parcours par modules'
      : 'Fiches mémo interactives';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta name="course:theme" content="${escapeHtml(theme)}" />
  <meta name="course:niveau" content="${niveau}" />
  <meta name="course:duree" content="${escapeHtml(duree)}" />
  <meta name="course:color" content="${safeColor}" />
  <meta name="course:syllabus" content="${escapeHtml(slides.map((s) => s.title).slice(0, 8).join(' | '))}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --primary: ${safeColor};
      --primary-dark: #087d7a;
      --sapphire: #096475;
      --ink: #172b36;
      --muted: #66757a;
      --bg: #f6f9fa;
      --line: #e5ecee;
      --pale: #e8f8f6;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.55;
    }
    h1, h2, h3 {
      font-family: 'Manrope', system-ui, sans-serif;
      margin: 0;
    }
    .shell {
      max-width: 1080px;
      margin: 0 auto;
      padding: 28px 20px 56px;
    }
    .hero {
      background: linear-gradient(135deg, var(--primary), #096475);
      color: #fff;
      border-radius: 16px;
      padding: 28px 32px;
      margin-bottom: 22px;
      box-shadow: 0 10px 30px rgba(9, 100, 117, 0.14);
    }
    .hero-meta {
      font-size: 12px;
      font-weight: 700;
      opacity: 0.9;
      letter-spacing: 0.4px;
      margin-bottom: 8px;
    }
    .hero h1 {
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.4px;
    }
    .hero p {
      margin: 10px 0 0;
      font-size: 14px;
      opacity: 0.94;
      max-width: 760px;
    }
    .progress-bar-wrap {
      margin-top: 18px;
      background: rgba(255,255,255,0.22);
      border-radius: 999px;
      height: 8px;
      overflow: hidden;
    }
    .progress-bar-fill {
      height: 100%;
      width: 0%;
      background: #fff;
      border-radius: 999px;
      transition: width 220ms ease;
    }
    .progress-label {
      margin-top: 8px;
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      opacity: 0.95;
      font-variant-numeric: tabular-nums;
    }
    .panel {
      background: #fff;
      border: 1px solid var(--line);
      border-radius: 14px;
      box-shadow: 0 6px 24px rgba(23, 43, 54, 0.04);
      padding: 24px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      height: 40px;
      padding: 0 18px;
      border-radius: 9px;
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      border: 1px solid transparent;
      cursor: pointer;
      transition: background 150ms ease, border-color 150ms ease;
      white-space: nowrap;
    }
    .btn-primary {
      background: var(--primary);
      color: #fff;
    }
    .btn-primary:hover { background: var(--primary-dark); }
    .btn-secondary {
      background: #fff;
      border-color: var(--line);
      color: var(--ink);
    }
    .btn-secondary:hover { background: var(--bg); }
    .btn-soft {
      background: var(--pale);
      border-color: #cde9e6;
      color: var(--primary-dark);
    }
    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .tabs-layout {
      display: grid;
      grid-template-columns: 280px 1fr;
      gap: 20px;
      align-items: start;
    }
    @media (max-width: 820px) {
      .tabs-layout { grid-template-columns: 1fr; }
    }
    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .nav-btn {
      width: 100%;
      text-align: left;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .nav-btn.active {
      background: var(--pale);
      color: var(--primary-dark);
      border-color: #c8eae7;
    }
    .nav-btn:hover:not(.active) {
      background: #f8fbfb;
      color: var(--ink);
    }
    .check-mark {
      font-size: 12px;
      font-weight: 800;
      color: #16a34a;
    }
    .slide-kicker {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: var(--primary-dark);
      margin-bottom: 6px;
    }
    .slide-title {
      font-size: 21px;
      font-weight: 800;
      color: var(--ink);
      margin-bottom: 14px;
    }
    .points-list {
      margin: 0;
      padding-left: 20px;
      display: grid;
      gap: 10px;
      color: #324650;
      font-size: 14.5px;
    }
    .notes-box {
      margin-top: 18px;
      padding: 14px 16px;
      border-radius: 10px;
      background: #f8fbfb;
      border: 1px solid var(--line);
      font-size: 13px;
      color: var(--muted);
    }
    .acc-item {
      border: 1px solid var(--line);
      border-radius: 12px;
      background: #fff;
      overflow: hidden;
      margin-bottom: 12px;
    }
    .acc-trigger {
      width: 100%;
      padding: 16px 20px;
      background: #fff;
      border: 0;
      text-align: left;
      font-family: 'Manrope', sans-serif;
      font-size: 15px;
      font-weight: 700;
      color: var(--ink);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .acc-trigger:hover { background: #f8fbfb; }
    .acc-body {
      padding: 0 20px 18px;
      border-top: 1px solid #f0f4f5;
    }
    .quiz-section {
      margin-top: 24px;
    }
    .quiz-card {
      padding: 18px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: #fbfdfd;
      margin-bottom: 14px;
    }
    .quiz-q {
      font-weight: 700;
      font-size: 14.5px;
      margin-bottom: 12px;
      color: var(--ink);
    }
    .quiz-opt {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 9px;
      border: 1px solid var(--line);
      background: #fff;
      margin-bottom: 8px;
      cursor: pointer;
      font-size: 13.5px;
      transition: border-color 140ms ease, background 140ms ease;
    }
    .quiz-opt:hover { border-color: var(--primary); background: #f5fbfb; }
    .quiz-opt input { margin-top: 3px; accent-color: var(--primary); }
    .result-banner {
      margin-top: 16px;
      padding: 16px 20px;
      border-radius: 12px;
      border: 1px solid #bce5e2;
      background: var(--pale);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .result-score {
      font-family: 'Manrope', sans-serif;
      font-size: 22px;
      font-weight: 800;
      color: var(--sapphire);
      font-variant-numeric: tabular-nums;
    }
    .feedback-ok { color: #15803d; font-size: 12.5px; font-weight: 700; margin-top: 6px; }
    .feedback-ko { color: #b91c1c; font-size: 12.5px; font-weight: 700; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="shell">
    <header class="hero">
      <div class="hero-meta">CONNECTEO LEARNING · ${escapeHtml(theme)} · Niveau ${niveau} · ${escapeHtml(duree)} · ${escapeHtml(formatLabel)}</div>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(description)}</p>
      <div class="progress-bar-wrap">
        <div class="progress-bar-fill" id="progress-fill"></div>
      </div>
      <div class="progress-label">
        <span id="progress-text">Exploration du parcours</span>
        <span id="progress-pct">0%</span>
      </div>
    </header>

    <div id="course-stage"></div>

    <section class="panel quiz-section" id="quiz-container"></section>
  </div>

  <script>
    const COURSE_DATA = ${payloadJson};
    const visited = new Set([0]);
    let currentIndex = 0;
    let openAccordions = new Set([0]);
    const userAnswers = {};
    let lastQuizScore = null;

    function escapeDom(str) {
      const div = document.createElement('div');
      div.textContent = str == null ? '' : String(str);
      return div.innerHTML;
    }

    function updateProgress() {
      const totalSteps = Math.max(1, COURSE_DATA.slides.length + (COURSE_DATA.quiz.length > 0 ? 1 : 0));
      const completedSteps = visited.size + (lastQuizScore !== null ? 1 : 0);
      const pct = Math.min(100, Math.round((completedSteps / totalSteps) * 100));
      document.getElementById('progress-fill').style.width = pct + '%';
      document.getElementById('progress-pct').textContent = pct + '%';
      document.getElementById('progress-text').textContent =
        visited.size + ' / ' + COURSE_DATA.slides.length + ' chapitre(s) consulté(s)' +
        (lastQuizScore !== null ? ' · Quiz validé (' + lastQuizScore + '%)' : '');
    }

    function renderSlideContent(slide) {
      const pts = (slide.points || []).map((p) => '<li>' + escapeDom(p) + '</li>').join('');
      const notes = slide.notes
        ? '<div class="notes-box"><strong>Points de repère formateur :</strong> ' + escapeDom(slide.notes) + '</div>'
        : '';
      return '<div class="slide-kicker">Chapitre ' + slide.index + ' / ' + COURSE_DATA.slides.length + '</div>' +
        '<h2 class="slide-title">' + escapeDom(slide.title) + '</h2>' +
        '<ul class="points-list">' + pts + '</ul>' + notes;
    }

    function renderStage() {
      const stage = document.getElementById('course-stage');
      const slides = COURSE_DATA.slides;

      if (COURSE_DATA.format === 'slides') {
        const s = slides[currentIndex];
        const prevDisabled = currentIndex === 0 ? 'disabled' : '';
        const isLast = currentIndex === slides.length - 1;
        stage.innerHTML =
          '<div class="panel">' +
            renderSlideContent(s) +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:24px;padding-top:18px;border-top:1px solid var(--line);flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-secondary" ' + prevDisabled + ' onclick="goSlide(' + (currentIndex - 1) + ')">← Précédent</button>' +
              '<span style="font-size:12px;font-weight:700;color:var(--muted);">Diapositive ' + (currentIndex + 1) + ' sur ' + slides.length + '</span>' +
              (isLast
                ? '<button type="button" class="btn btn-primary" onclick="scrollToQuiz()">Passer au quiz de validation ↓</button>'
                : '<button type="button" class="btn btn-primary" onclick="goSlide(' + (currentIndex + 1) + ')">Suivant →</button>') +
            '</div>' +
          '</div>';
      } else if (COURSE_DATA.format === 'tabs') {
        const s = slides[currentIndex];
        const navHtml = slides.map((item, idx) => {
          const isActive = idx === currentIndex;
          const isSeen = visited.has(idx);
          return '<button type="button" class="nav-btn ' + (isActive ? 'active' : '') + '" onclick="goSlide(' + idx + ')">' +
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + (idx + 1) + '. ' + escapeDom(item.title) + '</span>' +
            (isSeen ? '<span class="check-mark">✓</span>' : '') +
          '</button>';
        }).join('');

        stage.innerHTML =
          '<div class="tabs-layout">' +
            '<aside class="panel" style="padding:14px;">' +
              '<div class="slide-kicker" style="padding:4px 8px;">Sommaire du cours</div>' +
              '<div class="nav-list">' + navHtml + '</div>' +
            '</aside>' +
            '<div class="panel">' +
              renderSlideContent(s) +
              '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:24px;padding-top:16px;border-top:1px solid var(--line);">' +
                (currentIndex < slides.length - 1
                  ? '<button type="button" class="btn btn-primary" onclick="goSlide(' + (currentIndex + 1) + ')">Module suivant →</button>'
                  : '<button type="button" class="btn btn-primary" onclick="scrollToQuiz()">Accéder au quiz de validation ↓</button>') +
              '</div>' +
            '</div>' +
          '</div>';
      } else {
        // Format Accordéons & Fiches mémo
        const accHtml = slides.map((item, idx) => {
          const isOpen = openAccordions.has(idx);
          const isSeen = visited.has(idx);
          return '<div class="acc-item">' +
            '<button type="button" class="acc-trigger" onclick="toggleAccordion(' + idx + ')">' +
              '<span>' + (idx + 1) + '. ' + escapeDom(item.title) + '</span>' +
              '<span style="font-size:12px;color:' + (isSeen ? '#16a34a' : 'var(--primary-dark)') + ';font-weight:700;">' +
                (isOpen ? 'Réduire ▲' : (isSeen ? 'Lu ✓ · Ouvrir ▼' : 'Consulter ▼')) +
              '</span>' +
            '</button>' +
            (isOpen ? '<div class="acc-body">' + renderSlideContent(item) + '</div>' : '') +
          '</div>';
        }).join('');
        stage.innerHTML = '<div>' + accHtml + '</div>';
      }

      updateProgress();
    }

    function goSlide(idx) {
      if (idx < 0 || idx >= COURSE_DATA.slides.length) return;
      currentIndex = idx;
      visited.add(idx);
      renderStage();
    }

    function toggleAccordion(idx) {
      if (openAccordions.has(idx)) {
        openAccordions.delete(idx);
      } else {
        openAccordions.add(idx);
        visited.add(idx);
      }
      renderStage();
    }

    function scrollToQuiz() {
      const el = document.getElementById('quiz-container');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }

    function selectAnswer(qIdx, optIdx) {
      userAnswers[qIdx] = optIdx;
    }

    function renderQuiz() {
      const container = document.getElementById('quiz-container');
      const quiz = COURSE_DATA.quiz || [];
      if (quiz.length === 0) {
        container.innerHTML =
          '<h2 class="slide-title">Validation du module</h2>' +
          '<p style="color:var(--muted);font-size:14px;">Cliquez ci-dessous pour enregistrer votre complétion.</p>' +
          '<button type="button" class="btn btn-primary" onclick="notifyParent(100)">Valider le module (100%)</button>';
        return;
      }

      const cards = quiz.map((q, qIdx) => {
        const optsHtml = (q.options || []).map((opt, optIdx) => {
          const checked = userAnswers[qIdx] === optIdx ? 'checked' : '';
          return '<label class="quiz-opt">' +
            '<input type="radio" name="q_' + qIdx + '" value="' + optIdx + '" ' + checked + ' onchange="selectAnswer(' + qIdx + ',' + optIdx + ')" />' +
            '<span>' + escapeDom(opt) + '</span>' +
          '</label>';
        }).join('');

        let feedback = '';
        if (lastQuizScore !== null) {
          const isOk = Number(userAnswers[qIdx]) === Number(q.correct);
          feedback = isOk
            ? '<div class="feedback-ok">✓ Bonne réponse</div>'
            : '<div class="feedback-ko">✕ Réponse attendue : ' + escapeDom((q.options || [])[Number(q.correct)] || '') + '</div>';
        }

        return '<div class="quiz-card">' +
          '<div class="quiz-q">' + (qIdx + 1) + '. ' + escapeDom(q.question) + '</div>' +
          optsHtml +
          feedback +
        '</div>';
      }).join('');

      const resultHtml = lastQuizScore !== null
        ? '<div class="result-banner">' +
            '<div>' +
              '<div style="font-size:12px;font-weight:700;color:var(--primary-dark);">RÉSULTAT DU QUIZ DE VALIDATION</div>' +
              '<div class="result-score">' + lastQuizScore + '% de réussite</div>' +
              '<div style="font-size:12px;color:var(--muted);">Ce score a été transmis à votre tableau de bord apprenant.</div>' +
            '</div>' +
            '<button type="button" class="btn btn-soft" onclick="submitQuiz()">Recalculer / Enregistrer (' + lastQuizScore + '%)</button>' +
          '</div>'
        : '';

      container.innerHTML =
        '<div class="slide-kicker">Évaluation finale</div>' +
        '<h2 class="slide-title">Quiz de validation des acquis</h2>' +
        cards +
        '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-primary" onclick="submitQuiz()">Valider mes réponses et obtenir mon score</button>' +
        '</div>' +
        resultHtml;
    }

    function submitQuiz() {
      const quiz = COURSE_DATA.quiz || [];
      let ok = 0;
      quiz.forEach((q, idx) => {
        if (userAnswers[idx] !== undefined && Number(userAnswers[idx]) === Number(q.correct)) {
          ok++;
        }
      });
      const pct = quiz.length > 0 ? Math.round((ok / quiz.length) * 100) : 100;
      lastQuizScore = pct;
      COURSE_DATA.slides.forEach((_, idx) => visited.add(idx));
      renderStage();
      renderQuiz();
      notifyParent(pct);
    }

    function notifyParent(score) {
      window.parent.postMessage({ type: 'COURSE_COMPLETED', score: score }, '*');
    }

    renderStage();
    renderQuiz();
  </script>
</body>
</html>`;
}
