import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import type {
  CourseBrandMode,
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

export interface ExtractedTextOverlayItem {
  x: number;
  y: number;
  w: number;
  fs: number;
  angle: number;
  text: string;
}

export interface ExtractedVideo {
  id: string;
  title: string;
  fileName: string;
  kind: 'embedded' | 'external';
  mimeType: string;
  src: string;
  sizeBytes?: number;
  posterDataUrl?: string;
}

export interface ExtractedSlide {
  index: number;
  title: string;
  points: string[];
  rawText: string;
  wordCount: number;
  notes?: string;
  pageImageDataUrl?: string;
  pageWidth?: number;
  pageHeight?: number;
  textOverlay?: ExtractedTextOverlayItem[];
  embeddedImages?: string[];
  videos?: ExtractedVideo[];
}

export interface ExtractedDocumentCourse {
  sourceType: 'pdf' | 'pptx' | 'ppt';
  fileName: string;
  suggestedTitle: string;
  suggestedDescription: string;
  suggestedTheme: CourseTheme;
  suggestedDuree: string;
  suggestedSyllabus: string[];
  totalWords: number;
  totalVideos: number;
  videoWarnings?: string[];
  detectedBrandColor: string;
  detectedSecondaryColor: string;
  detectedLogos: string[];
  slides: ExtractedSlide[];
  proposedQuiz: QuizQuestion[];
}

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

const SAFE_DATA_VIDEO_RE =
  /^data:video\/(mp4|webm|ogg|quicktime|x-ms-wmv|x-msvideo|x-matroska);base64,[A-Za-z0-9+/=]+$/i;

const MAX_INLINE_VIDEO_BYTES = 35 * 1024 * 1024;

function sanitizeSafeImageUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return SAFE_DATA_IMAGE_RE.test(url) ? url : undefined;
}

function sanitizeExternalHttpUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function sanitizeSafeVideoUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (trimmed.toLowerCase().startsWith('data:video/')) {
    return SAFE_DATA_VIDEO_RE.test(trimmed) ? trimmed : undefined;
  }
  return sanitizeExternalHttpUrl(trimmed);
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

function countWords(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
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

/**
 * Conserve 100% des lignes extraites sans aucune troncature (.slice).
 * Ne supprime aucun mot ni caractère significatif.
 */
function buildCompletePageStructure(
  lines: string[],
  fallbackLabel: string
): { title: string; points: string[]; rawText: string } {
  const cleanLines = lines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  const rawText = cleanLines.join('\n');

  if (cleanLines.length === 0) {
    return {
      title: fallbackLabel,
      points: [],
      rawText: '',
    };
  }

  const first = cleanLines[0];
  if (first.length <= 105 && cleanLines.length > 1) {
    return {
      title: first,
      points: cleanLines.slice(1),
      rawText,
    };
  }

  if (first.length <= 105 && cleanLines.length === 1) {
    return {
      title: first,
      points: [first],
      rawText,
    };
  }

  const sentenceEnd = first.search(/[.!?]\s/);
  const shortTitle =
    sentenceEnd > 10 && sentenceEnd < 85
      ? first.slice(0, sentenceEnd)
      : `${first.slice(0, 72)}...`;

  return {
    title: shortTitle,
    points: cleanLines,
    rawText,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function darkenHex(hex: string, factor = 0.72): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#096475';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return rgbToHex(r * factor, g * factor, b * factor);
}

function detectDominantBrandColors(
  canvas: HTMLCanvasElement
): { primary: string; secondary: string } {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { primary: '#00afa9', secondary: '#096475' };
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const buckets = new Map<
      string,
      { count: number; rSum: number; gSum: number; bSum: number; sat: number }
    >();

    const step = 6;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const a = data[idx + 3];
        if (a < 180) continue;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        // Exclut blanc, quasi-noir et gris neutres
        if (max > 238 && min > 220) continue;
        if (max < 35) continue;
        if (delta < 28) continue;

        const qr = Math.round(r / 24) * 24;
        const qg = Math.round(g / 24) * 24;
        const qb = Math.round(b / 24) * 24;
        const key = `${qr}-${qg}-${qb}`;
        const existing = buckets.get(key) || {
          count: 0,
          rSum: 0,
          gSum: 0,
          bSum: 0,
          sat: delta,
        };
        // Favorise légèrement la zone haute (en-tête / bandeau charte graphique)
        const weight = y < height * 0.25 ? 2 : 1;
        existing.count += weight;
        existing.rSum += r * weight;
        existing.gSum += g * weight;
        existing.bSum += b * weight;
        buckets.set(key, existing);
      }
    }

    const sorted = Array.from(buckets.values()).sort(
      (a, b) => b.count * (1 + b.sat / 255) - a.count * (1 + a.sat / 255)
    );

    if (sorted.length === 0) {
      return { primary: '#00afa9', secondary: '#096475' };
    }

    const top = sorted[0];
    const primary = rgbToHex(
      top.rSum / top.count,
      top.gSum / top.count,
      top.bSum / top.count
    );

    const secondaryEntry = sorted.find((b) => {
      const dr = Math.abs(b.rSum / b.count - top.rSum / top.count);
      const dg = Math.abs(b.gSum / b.count - top.gSum / top.count);
      const db = Math.abs(b.bSum / b.count - top.bSum / top.count);
      return dr + dg + db > 110;
    });

    const secondary = secondaryEntry
      ? rgbToHex(
          secondaryEntry.rSum / secondaryEntry.count,
          secondaryEntry.gSum / secondaryEntry.count,
          secondaryEntry.bSum / secondaryEntry.count
        )
      : darkenHex(primary, 0.68);

    return { primary, secondary };
  } catch {
    return { primary: '#00afa9', secondary: '#096475' };
  }
}

interface RawPositionedItem {
  vx: number;
  vy: number;
  vw: number;
  fs: number;
  angle: number;
  str: string;
}

function clusterLinesInReadingOrder(items: RawPositionedItem[]): string[] {
  if (items.length === 0) return [];

  // Tri vertical d'abord puis horizontal
  const sorted = [...items].sort((a, b) => {
    if (Math.abs(a.vy - b.vy) > Math.max(4, Math.min(a.fs, b.fs) * 0.45)) {
      return a.vy - b.vy;
    }
    return a.vx - b.vx;
  });

  const rows: RawPositionedItem[][] = [];
  sorted.forEach((item) => {
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([item]);
      return;
    }
    const avgY = lastRow.reduce((acc, r) => acc + r.vy, 0) / lastRow.length;
    const avgFs = lastRow.reduce((acc, r) => acc + r.fs, 0) / lastRow.length;
    const tol = Math.max(4, Math.min(item.fs, avgFs) * 0.48);
    if (Math.abs(item.vy - avgY) <= tol) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  });

  const lines: string[] = [];
  rows.forEach((row) => {
    row.sort((a, b) => a.vx - b.vx);
    let line = '';
    let prev: RawPositionedItem | null = null;
    row.forEach((curr) => {
      const piece = curr.str;
      if (!prev) {
        line = piece;
      } else {
        const gap = curr.vx - (prev.vx + prev.vw);
        const minFs = Math.max(6, Math.min(prev.fs, curr.fs));
        const hasEdgeSpace = /\s$/.test(line) || /^\s/.test(piece);
        if (hasEdgeSpace) {
          line += piece;
        } else if (gap > minFs * 2.2) {
          line += '   ' + piece;
        } else if (gap >= minFs * 0.14) {
          line += ' ' + piece;
        } else {
          // Items contigus sans espace : ne coupe pas le mot
          line += piece;
        }
      }
      prev = curr;
    });
    const clean = line.replace(/\s+/g, ' ').trim();
    if (clean.length > 0) {
      lines.push(clean);
    }
  });

  return lines;
}

function pdfObjImageToDataUrl(
  imgObj: Record<string, unknown>,
  maxW = 480,
  maxH = 260
): string | null {
  try {
    const w = Number(imgObj.width || 0);
    const h = Number(imgObj.height || 0);
    if (w < 36 || h < 18 || w > 3000 || h > 3000) return null;

    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, maxW / w, maxH / h);
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(h * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (imgObj.bitmap && typeof ImageBitmap !== 'undefined' && imgObj.bitmap instanceof ImageBitmap) {
      ctx.drawImage(imgObj.bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/png');
      return sanitizeSafeImageUrl(url) || null;
    }

    const raw = imgObj.data as Uint8ClampedArray | Uint8Array | undefined;
    if (!raw || raw.length === 0) return null;

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return null;
    const imgData = srcCtx.createImageData(w, h);
    const pxCount = w * h;

    if (raw.length === pxCount * 4) {
      imgData.data.set(raw);
    } else if (raw.length === pxCount * 3) {
      for (let i = 0, j = 0; i < raw.length; i += 3, j += 4) {
        imgData.data[j] = raw[i];
        imgData.data[j + 1] = raw[i + 1];
        imgData.data[j + 2] = raw[i + 2];
        imgData.data[j + 3] = 255;
      }
    } else if (raw.length === pxCount) {
      for (let i = 0, j = 0; i < raw.length; i++, j += 4) {
        imgData.data[j] = raw[i];
        imgData.data[j + 1] = raw[i];
        imgData.data[j + 2] = raw[i];
        imgData.data[j + 3] = 255;
      }
    } else {
      return null;
    }

    srcCtx.putImageData(imgData, 0, 0);
    ctx.drawImage(srcCanvas, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/png');
    return sanitizeSafeImageUrl(url) || null;
  } catch {
    return null;
  }
}

async function extractPdfLogosFromPage(
  page: pdfjsLib.PDFPageProxy,
  pageViewportWidth: number,
  pageViewportHeight: number
): Promise<string[]> {
  const logos: string[] = [];
  const seenSig = new Set<string>();
  try {
    const opList = await page.getOperatorList();
    const ops = pdfjsLib.OPS;
    for (let i = 0; i < opList.fnArray.length && logos.length < 4; i++) {
      const fn = opList.fnArray[i];
      if (fn !== ops.paintImageXObject && fn !== ops.paintImageXObjectRepeat) continue;
      const objName = opList.argsArray[i]?.[0];
      if (typeof objName !== 'string') continue;

      let imgObj: unknown = null;
      if (page.objs.has(objName)) {
        imgObj = page.objs.get(objName);
      } else if (page.commonObjs.has(objName)) {
        imgObj = page.commonObjs.get(objName);
      }
      if (!imgObj || typeof imgObj !== 'object') continue;

      const rec = imgObj as Record<string, unknown>;
      const w = Number(rec.width || 0);
      const h = Number(rec.height || 0);
      // Exclut les images pleine page (fonds) ou micro-artefacts
      const areaRatio = (w * h) / Math.max(1, pageViewportWidth * pageViewportHeight);
      if (areaRatio > 0.52) continue;

      const url = pdfObjImageToDataUrl(rec);
      if (url && !seenSig.has(url.slice(0, 120) + url.length)) {
        seenSig.add(url.slice(0, 120) + url.length);
        logos.push(url);
      }
    }
  } catch {
    // Fallback silencieux : les logos restent de toute façon visibles dans le rendu pageImageDataUrl
  }
  return logos;
}

async function extractPdfContent(file: File): Promise<{
  slides: ExtractedSlide[];
  detectedBrandColor: string;
  detectedSecondaryColor: string;
  detectedLogos: string[];
}> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const slides: ExtractedSlide[] = [];

  const numPages = pdf.numPages;
  const targetWidth = numPages > 30 ? 760 : numPages > 16 ? 880 : 1020;
  const jpegQuality = numPages > 25 ? 0.72 : 0.82;

  let detectedBrandColor = '#00afa9';
  let detectedSecondaryColor = '#096475';
  const detectedLogos: string[] = [];
  const seenLogos = new Set<string>();

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const renderScale = Math.min(2.0, Math.max(0.8, targetWidth / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale: renderScale });

    // 1. Rendu fidèle sur canvas (conserve la charte, couleurs, mise en page et tous les logos du PDF)
    let pageImageDataUrl: string | undefined;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({
          canvas,
          viewport,
          background: '#ffffff',
        }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
        pageImageDataUrl = sanitizeSafeImageUrl(dataUrl);

        if (pageNum === 1) {
          const colors = detectDominantBrandColors(canvas);
          detectedBrandColor = colors.primary;
          detectedSecondaryColor = colors.secondary;
        }
      }
    } catch {
      pageImageDataUrl = undefined;
    }

    // Extraction optionnelle de logos raster des 2 premières pages pour l'en-tête
    if (pageNum <= 2) {
      const pageLogos = await extractPdfLogosFromPage(page, viewport.width, viewport.height);
      pageLogos.forEach((l) => {
        if (!seenLogos.has(l) && detectedLogos.length < 3) {
          seenLogos.add(l);
          detectedLogos.push(l);
        }
      });
    }

    // 2. Extraction 100% intégrale du texte + coordonnées exactes pour calque SVG copiable
    const content = await page.getTextContent();
    const positionedItems: RawPositionedItem[] = [];
    const textOverlay: ExtractedTextOverlayItem[] = [];

    content.items.forEach((rawItem) => {
      if (!('str' in rawItem) || typeof rawItem.str !== 'string') return;
      const str = rawItem.str;
      if (str.trim().length === 0) return;

      const tr = pdfjsLib.Util.transform(
        viewport.transform,
        Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0]
      );
      const ta = Number(tr[0] || 0);
      const tb = Number(tr[1] || 0);
      const tc = Number(tr[2] || 0);
      const td = Number(tr[3] || 0);
      const tx = Number(tr[4] || 0);
      const ty = Number(tr[5] || 0);

      const fs = Math.max(6, Math.hypot(tc, td) || Math.hypot(ta, tb) || 11);
      const vw = Math.max(1, Number(rawItem.width || 0) * renderScale);
      const angle = Math.abs(tb) > 0.05 ? Math.round((Math.atan2(tb, ta) * 180) / Math.PI * 10) / 10 : 0;

      positionedItems.push({
        vx: tx,
        vy: ty,
        vw,
        fs,
        angle,
        str,
      });

      textOverlay.push({
        x: Math.round(tx * 10) / 10,
        y: Math.round(ty * 10) / 10,
        w: Math.round(vw * 10) / 10,
        fs: Math.round(fs * 10) / 10,
        angle,
        text: str,
      });
    });

    const lines = clusterLinesInReadingOrder(positionedItems);
    const { title, points, rawText } = buildCompletePageStructure(
      lines,
      `Page ${pageNum}`
    );

    slides.push({
      index: pageNum,
      title: title || `Page ${pageNum}`,
      points: points.length > 0 ? points : ['Page visuelle sans texte détecté.'],
      rawText,
      wordCount: countWords(rawText),
      pageImageDataUrl,
      pageWidth: Math.round(viewport.width),
      pageHeight: Math.round(viewport.height),
      textOverlay,
    });
  }

  return {
    slides,
    detectedBrandColor,
    detectedSecondaryColor,
    detectedLogos,
  };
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

function resolvePptxMediaMime(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

function resolvePptxVideoMime(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.ogv') || lower.endsWith('.ogg')) return 'video/ogg';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.wmv')) return 'video/x-ms-wmv';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  return null;
}

function normalizePptxTargetPath(target: string): string {
  const cleaned = target.replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.startsWith('ppt/')) return cleaned;
  if (cleaned.startsWith('../')) return `ppt/${cleaned.replace(/^(\.\.\/)+/, '')}`;
  if (cleaned.startsWith('media/')) return `ppt/${cleaned}`;
  return `ppt/slides/${cleaned}`;
}

function isExternalVideoUrl(url: string): boolean {
  const safe = sanitizeExternalHttpUrl(url);
  if (!safe) return false;
  return /(?:youtube\.com\/(?:watch|embed|shorts)|youtu\.be\/|vimeo\.com\/|dailymotion\.com\/|dai\.ly\/|\.(?:mp4|m4v|webm|mov|ogv)(?:[?#]|$))/i.test(
    safe
  );
}

function base64ByteLength(base64: string): number {
  const clean = base64.replace(/=+$/, '');
  return Math.floor((clean.length * 3) / 4);
}

function formatVideoFileLabel(pathOrUrl: string, fallback: string): string {
  try {
    const withoutQuery = pathOrUrl.split('?')[0].split('#')[0];
    const parts = withoutQuery.split('/').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last.length > 0 && last.length <= 90) {
      return decodeURIComponent(last);
    }
  } catch {
    // ignore
  }
  return fallback;
}

async function readPptxMediaDataUrl(zip: JSZip, targetPath: string): Promise<string | null> {
  const normalized = normalizePptxTargetPath(targetPath);
  const entry = zip.files[normalized] || zip.files[targetPath.replace(/^\/+/, '')];
  if (!entry) return null;
  const mime = resolvePptxMediaMime(entry.name);
  if (!mime) return null;
  try {
    const base64 = await entry.async('base64');
    const url = `data:${mime};base64,${base64}`;
    return sanitizeSafeImageUrl(url) || null;
  } catch {
    return null;
  }
}

async function readPptxVideoFromZip(
  zip: JSZip,
  targetPath: string,
  videoIdx: number,
  posterDataUrl?: string
): Promise<{ video: ExtractedVideo | null; warning?: string; matchedPath?: string }> {
  const normalized = normalizePptxTargetPath(targetPath);
  const entry = zip.files[normalized] || zip.files[targetPath.replace(/^\/+/, '')];
  if (!entry) return { video: null };
  const mime = resolvePptxVideoMime(entry.name);
  if (!mime) return { video: null };

  const fileName = formatVideoFileLabel(entry.name, `video-${videoIdx}.mp4`);
  try {
    const base64 = await entry.async('base64');
    const sizeBytes = base64ByteLength(base64);
    if (sizeBytes > MAX_INLINE_VIDEO_BYTES) {
      const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
      return {
        video: null,
        matchedPath: entry.name,
        warning: `La vidéo "${fileName}" (${mb} Mo) dépasse la limite de 35 Mo pour l'intégration HTML directe.`,
      };
    }

    const dataUrl = `data:${mime};base64,${base64}`;
    const safeSrc = sanitizeSafeVideoUrl(dataUrl);
    if (!safeSrc) return { video: null, matchedPath: entry.name };

    return {
      matchedPath: entry.name,
      video: {
        id: `vid-${videoIdx}-${fileName}`,
        title: cleanFileNameToTitle(fileName) || `Vidéo ${videoIdx}`,
        fileName,
        kind: 'embedded',
        mimeType: mime,
        src: safeSrc,
        sizeBytes,
        posterDataUrl: sanitizeSafeImageUrl(posterDataUrl),
      },
    };
  } catch {
    return {
      video: null,
      matchedPath: entry.name,
      warning: `Impossible de lire la vidéo intégrée "${fileName}".`,
    };
  }
}

function extractVideoPosterRelMap(slideXml: string): Map<string, string> {
  const videoRelToPosterRel = new Map<string, string>();
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(slideXml, 'application/xml');
    const pics = Array.from(doc.getElementsByTagName('*')).filter(
      (el) => el.localName === 'pic'
    );
    pics.forEach((pic) => {
      const allChildren = Array.from(pic.getElementsByTagName('*'));
      let videoRelId: string | null = null;
      let posterRelId: string | null = null;

      allChildren.forEach((node) => {
        if (node.localName === 'videoFile' || node.localName === 'media') {
          const linkId =
            node.getAttribute('r:link') ||
            node.getAttribute('r:embed') ||
            node.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'link'
            ) ||
            node.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed'
            );
          if (linkId) videoRelId = linkId;
        }
        if (node.localName === 'blip') {
          const embedId =
            node.getAttribute('r:embed') ||
            node.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed'
            );
          if (embedId && !posterRelId) posterRelId = embedId;
        }
      });

      if (videoRelId && posterRelId) {
        videoRelToPosterRel.set(videoRelId, posterRelId);
      }
    });
  } catch {
    // ignore
  }
  return videoRelToPosterRel;
}

async function extractPptxContent(file: File): Promise<{
  slides: ExtractedSlide[];
  detectedBrandColor: string;
  detectedSecondaryColor: string;
  detectedLogos: string[];
  videoWarnings: string[];
}> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  // Couleurs du thème PowerPoint si présentes
  let detectedBrandColor = '#00afa9';
  let detectedSecondaryColor = '#096475';
  const themeEntry = zip.files['ppt/theme/theme1.xml'];
  if (themeEntry) {
    try {
      const themeXml = await themeEntry.async('text');
      const parser = new DOMParser();
      const doc = parser.parseFromString(themeXml, 'application/xml');
      const getClr = (tag: string): string | null => {
        const node = Array.from(doc.getElementsByTagName('*')).find((el) => el.localName === tag);
        const srgb = node?.getElementsByTagName('*');
        if (!srgb) return null;
        for (const el of Array.from(srgb)) {
          if (el.localName === 'srgbClr') {
            const val = el.getAttribute('val');
            if (val && /^[0-9a-fA-F]{6}$/.test(val)) return `#${val.toLowerCase()}`;
          }
        }
        return null;
      };
      const accent1 = getClr('accent1');
      const accent2 = getClr('accent2') || getClr('dk1');
      if (accent1) detectedBrandColor = accent1;
      if (accent2 && accent2 !== accent1) detectedSecondaryColor = accent2;
      else detectedSecondaryColor = darkenHex(detectedBrandColor, 0.7);
    } catch {
      // ignore
    }
  }

  // Logos depuis le slideMaster
  const detectedLogos: string[] = [];
  const masterRelFiles = Object.keys(zip.files).filter((n) =>
    /^ppt\/slideMasters\/_rels\/slideMaster\d+\.xml\.rels$/i.test(n)
  );
  for (const relPath of masterRelFiles) {
    try {
      const relXml = await zip.files[relPath].async('text');
      const parser = new DOMParser();
      const doc = parser.parseFromString(relXml, 'application/xml');
      const rels = Array.from(doc.getElementsByTagName('Relationship'));
      for (const rel of rels) {
        const target = rel.getAttribute('Target') || '';
        if (target.includes('../media/')) {
          const mediaPath = normalizePptxTargetPath(target);
          const dataUrl = await readPptxMediaDataUrl(zip, mediaPath);
          if (dataUrl && !detectedLogos.includes(dataUrl) && detectedLogos.length < 3) {
            detectedLogos.push(dataUrl);
          }
        }
      }
    } catch {
      // ignore
    }
  }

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
  const matchedVideoPaths = new Set<string>();
  const videoWarnings: string[] = [];
  let globalVideoCounter = 0;

  for (let i = 0; i < slideFiles.length; i++) {
    const path = slideFiles[i];
    const slideNum = parseInt(path.match(/slide(\d+)\.xml/i)?.[1] || String(i + 1), 10);
    const xml = await zip.files[path].async('text');
    const paragraphs = extractXmlParagraphs(xml);
    const videoPosterRelMap = extractVideoPosterRelMap(xml);

    let notesText = '';
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    if (zip.files[notesPath]) {
      const notesXml = await zip.files[notesPath].async('text');
      const notesParas = extractXmlParagraphs(notesXml).filter((n) => !/^\d+$/.test(n));
      notesText = notesParas.join(' ');
    }

    const slideImages: string[] = [];
    const slideVideos: ExtractedVideo[] = [];
    const seenVideoSrc = new Set<string>();
    const posterRelIdsUsed = new Set<string>(videoPosterRelMap.values());
    const relById = new Map<string, { target: string; type: string; targetMode: string }>();

    const slideRelPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    if (zip.files[slideRelPath]) {
      try {
        const relXml = await zip.files[slideRelPath].async('text');
        const parser = new DOMParser();
        const doc = parser.parseFromString(relXml, 'application/xml');
        const rels = Array.from(doc.getElementsByTagName('Relationship'));

        for (const rel of rels) {
          const id = rel.getAttribute('Id') || '';
          const target = rel.getAttribute('Target') || '';
          const type = rel.getAttribute('Type') || '';
          const targetMode = rel.getAttribute('TargetMode') || '';
          if (id) {
            relById.set(id, { target, type, targetMode });
          }
        }

        for (const rel of rels) {
          const id = rel.getAttribute('Id') || '';
          const target = rel.getAttribute('Target') || '';
          const type = (rel.getAttribute('Type') || '').toLowerCase();
          const targetMode = (rel.getAttribute('TargetMode') || '').toLowerCase();

          // 1. Vidéo intégrée dans ppt/media/
          const isVideoRelType = type.endsWith('/video') || type.endsWith('/media');
          const hasVideoExtension = resolvePptxVideoMime(target) !== null;

          if (targetMode !== 'external' && (hasVideoExtension || (isVideoRelType && target.includes('media/')))) {
            const posterRelId = videoPosterRelMap.get(id);
            let posterDataUrl: string | undefined;
            if (posterRelId && relById.has(posterRelId)) {
              const posterTarget = relById.get(posterRelId)!.target;
              posterDataUrl = (await readPptxMediaDataUrl(zip, posterTarget)) || undefined;
            }
            const nextIdx = globalVideoCounter + 1;
            const res = await readPptxVideoFromZip(zip, target, nextIdx, posterDataUrl);
            if (res.matchedPath) matchedVideoPaths.add(res.matchedPath);
            if (res.warning && !videoWarnings.includes(res.warning)) {
              videoWarnings.push(res.warning);
            }
            if (res.video && !seenVideoSrc.has(res.video.src)) {
              globalVideoCounter++;
              seenVideoSrc.add(res.video.src);
              slideVideos.push(res.video);
            }
            continue;
          }

          // 2. Vidéo externe (YouTube, Vimeo, Dailymotion, MP4 distant...)
          if (
            targetMode === 'external' &&
            (isVideoRelType || isExternalVideoUrl(target))
          ) {
            const safeExternal = sanitizeExternalHttpUrl(target);
            if (safeExternal && !seenVideoSrc.has(safeExternal)) {
              const posterRelId = videoPosterRelMap.get(id);
              let posterDataUrl: string | undefined;
              if (posterRelId && relById.has(posterRelId)) {
                const posterTarget = relById.get(posterRelId)!.target;
                posterDataUrl = (await readPptxMediaDataUrl(zip, posterTarget)) || undefined;
              }
              globalVideoCounter++;
              seenVideoSrc.add(safeExternal);
              const fileName = formatVideoFileLabel(safeExternal, `Vidéo externe ${globalVideoCounter}`);
              slideVideos.push({
                id: `vid-ext-${globalVideoCounter}`,
                title: `Vidéo intégrée ${slideVideos.length + 1}`,
                fileName,
                kind: 'external',
                mimeType: 'text/html',
                src: safeExternal,
                posterDataUrl,
              });
            }
            continue;
          }

          // 3. Images standard de la diapositive (hors miniature de vidéo)
          if (target.includes('../media/') && slideImages.length < 3 && !posterRelIdsUsed.has(id)) {
            const mediaPath = normalizePptxTargetPath(target);
            const dataUrl = await readPptxMediaDataUrl(zip, mediaPath);
            if (dataUrl) {
              slideImages.push(dataUrl);
              if (i === 0 && detectedLogos.length < 3 && !detectedLogos.includes(dataUrl)) {
                detectedLogos.push(dataUrl);
              }
            }
          }
        }
      } catch {
        // ignore
      }
    }

    const { title, points, rawText } = buildCompletePageStructure(
      paragraphs,
      `Diapositive ${i + 1}`
    );

    const combinedText = [rawText, notesText].filter(Boolean).join('\n');
    slides.push({
      index: i + 1,
      title: title || `Diapositive ${i + 1}`,
      points:
        points.length > 0
          ? points
          : notesText
          ? [notesText]
          : slideVideos.length > 0
          ? ['Diapositive contenant une séquence vidéo pédagogique.']
          : ['Support de présentation.'],
      rawText: combinedText,
      wordCount: countWords(combinedText),
      notes: notesText || undefined,
      embeddedImages: slideImages.length > 0 ? slideImages : undefined,
      videos: slideVideos.length > 0 ? slideVideos : undefined,
    });
  }

  // Balayage de secours : si des vidéos existent dans ppt/media/ mais n'étaient pas reliées via slideN.xml.rels
  const unmatchedMediaVideos = Object.keys(zip.files)
    .filter((name) => /^ppt\/media\//i.test(name) && resolvePptxVideoMime(name) !== null && !matchedVideoPaths.has(name))
    .sort();

  if (unmatchedMediaVideos.length > 0 && slides.length > 0) {
    for (const mediaName of unmatchedMediaVideos) {
      const nextIdx = globalVideoCounter + 1;
      const res = await readPptxVideoFromZip(zip, mediaName, nextIdx);
      if (res.warning && !videoWarnings.includes(res.warning)) {
        videoWarnings.push(res.warning);
      }
      if (res.video) {
        globalVideoCounter++;
        const firstSlide = slides[0];
        firstSlide.videos = [...(firstSlide.videos || []), res.video];
      }
    }
  }

  return {
    slides,
    detectedBrandColor,
    detectedSecondaryColor,
    detectedLogos,
    videoWarnings,
  };
}

async function extractLegacyPptSlides(file: File): Promise<{
  slides: ExtractedSlide[];
  detectedBrandColor: string;
  detectedSecondaryColor: string;
  detectedLogos: string[];
  videoWarnings: string[];
}> {
  try {
    return await extractPptxContent(file);
  } catch {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const rawUtf8 = decoder.decode(bytes);

    // Détecte d'éventuelles URL vidéo (YouTube, Vimeo, MP4...) dans le flux binaire .ppt
    const urlMatches = rawUtf8.match(/https?:\/\/[^\s"'<>\\^`|{}\[\]]+/gi) || [];
    const externalVideos: ExtractedVideo[] = [];
    const seenUrls = new Set<string>();
    urlMatches.forEach((rawUrl) => {
      const safe = sanitizeExternalHttpUrl(rawUrl);
      if (safe && isExternalVideoUrl(safe) && !seenUrls.has(safe)) {
        seenUrls.add(safe);
        externalVideos.push({
          id: `ppt-vid-${externalVideos.length + 1}`,
          title: `Vidéo détectée ${externalVideos.length + 1}`,
          fileName: formatVideoFileLabel(safe, `video-${externalVideos.length + 1}`),
          kind: 'external',
          mimeType: 'text/html',
          src: safe,
        });
      }
    });

    const cleaned = rawUtf8
      .replace(/[^\x20-\x7E\u00C0-\u017F\n]/g, ' ')
      .split(/\s{3,}|\n+/)
      .map((s) => s.trim())
      .filter(
        (s) =>
          s.length >= 4 &&
          /[a-zA-ZÀ-ÿ0-9]{2,}/.test(s) &&
          !/(Microsoft|PowerPoint|Root Entry|Arial|Calibri)/i.test(s)
      );

    const unique = Array.from(new Set(cleaned));
    if (unique.length === 0 && externalVideos.length === 0) {
      throw new Error(
        'Ce fichier .ppt binaire est protégé ou ne contient pas de texte extractible. Enregistrez-le en .pptx ou .pdf depuis PowerPoint.'
      );
    }

    const slides: ExtractedSlide[] = [];
    for (let i = 0; i < unique.length; i += 6) {
      const chunk = unique.slice(i, i + 6);
      const rawText = chunk.join('\n');
      slides.push({
        index: slides.length + 1,
        title: chunk[0].slice(0, 90),
        points: chunk.slice(1).length > 0 ? chunk.slice(1) : [chunk[0]],
        rawText,
        wordCount: countWords(rawText),
      });
    }
    if (slides.length === 0 && externalVideos.length > 0) {
      slides.push({
        index: 1,
        title: 'Support vidéo',
        points: ['Séquence vidéo extraite de la présentation.'],
        rawText: 'Support vidéo',
        wordCount: 2,
      });
    }
    if (externalVideos.length > 0 && slides.length > 0) {
      slides[0].videos = externalVideos;
    }

    const videoWarnings: string[] = [];
    if (externalVideos.length === 0) {
      videoWarnings.push(
        'Format .ppt ancien détecté : si votre présentation contient des fichiers vidéo embarqués, enregistrez-la en .pptx depuis PowerPoint pour les inclure automatiquement.'
      );
    }

    return {
      slides,
      detectedBrandColor: '#00afa9',
      detectedSecondaryColor: '#096475',
      detectedLogos: [],
      videoWarnings,
    };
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
      !s.points[0].startsWith('Page visuelle sans texte') &&
      !s.points[0].startsWith('Support de présentation')
  );

  const questions: QuizQuestion[] = [];
  const allTitles = usable.map((s) => s.title).filter((t) => t.length > 4);
  const allPoints = usable
    .flatMap((s) => s.points)
    .filter((p) => p.length > 18 && p.length < 160);

  usable.forEach((slide, idx) => {
    if (questions.length >= 5) return;
    const candidatePoint = slide.points.find((p) => p.length >= 18 && p.length <= 160);
    if (!candidatePoint) return;

    const otherTitles = allTitles.filter((t) => t !== slide.title);
    const otherPoints = allPoints.filter(
      (p) => p !== candidatePoint && !slide.points.includes(p)
    );

    if (idx % 2 === 0 && otherPoints.length >= 2) {
      const distractors = otherPoints.slice(0, 2);
      questions.push({
        type: 'qcm_single',
        question: `Selon la section « ${slide.title} », quel élément est exact ?`,
        options: [
          candidatePoint,
          ...distractors,
          'Aucune de ces affirmations ne figure dans le support',
        ],
        correct: 0,
      });
    } else if (otherTitles.length >= 2) {
      const distractors = otherTitles.slice(0, 2);
      questions.push({
        type: 'qcm_single',
        question: `À quelle page ou section appartient l'information suivante : « ${candidatePoint.slice(
          0,
          100
        )}${candidatePoint.length > 100 ? '...' : ''} » ?`,
        options: [slide.title, ...distractors, 'Annexe hors programme'],
        correct: 0,
      });
    }
  });

  if (questions.length < 3 && usable.length > 0) {
    const themesFromSlides = usable.slice(0, 3).map((s) => s.title);
    questions.push({
      type: 'qcm_single',
      question: `Quel est l'objectif principal du parcours « ${courseTitle || usable[0].title} » ?`,
      options: [
        `Maîtriser les notions clés : ${themesFromSlides.join(', ')}`,
        'Archiver uniquement les documents sans mise en pratique',
        'Ignorer les procédures opérationnelles décrites',
      ],
      correct: 0,
    });
  }

  if (questions.length < 3) {
    questions.push({
      type: 'qcm_single',
      question: `Avez-vous consulté l'intégralité des ${slides.length} page(s) de ce support ?`,
      options: [
        'Oui, chaque page et l’ensemble du contenu ont été assimilés',
        'Non, consultation partielle uniquement',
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
  let result: {
    slides: ExtractedSlide[];
    detectedBrandColor: string;
    detectedSecondaryColor: string;
    detectedLogos: string[];
    videoWarnings?: string[];
  };

  if (lowerName.endsWith('.pdf')) {
    sourceType = 'pdf';
    result = await extractPdfContent(file);
  } else if (lowerName.endsWith('.pptx')) {
    sourceType = 'pptx';
    result = await extractPptxContent(file);
  } else if (lowerName.endsWith('.ppt')) {
    sourceType = 'ppt';
    result = await extractLegacyPptSlides(file);
  } else {
    throw new Error('Format non supporté. Importez un fichier .pdf, .pptx ou .ppt.');
  }

  const {
    slides,
    detectedBrandColor,
    detectedSecondaryColor,
    detectedLogos,
    videoWarnings = [],
  } = result;
  const totalWords = slides.reduce((acc, s) => acc + (s.wordCount || 0), 0);
  const totalVideos = slides.reduce((acc, s) => acc + (s.videos?.length || 0), 0);

  const fileFallbackTitle = cleanFileNameToTitle(file.name) || 'Formation Connecteo';
  const firstMeaningfulTitle =
    slides[0]?.title && !/^Page \d+$|^Diapositive \d+$/i.test(slides[0].title)
      ? slides[0].title
      : fileFallbackTitle;

  const suggestedTitle =
    firstMeaningfulTitle.length <= 75 ? firstMeaningfulTitle : fileFallbackTitle;

  const fullText = slides.map((s) => `${s.title} ${s.rawText}`).join(' ');
  const suggestedTheme = detectThemeFromContent(`${suggestedTitle} ${fullText}`);

  const firstSummaryPoints = slides
    .slice(0, 2)
    .flatMap((s) => s.points)
    .filter((p) => p.length > 15)
    .slice(0, 2);

  const suggestedDescription =
    firstSummaryPoints.length > 0
      ? firstSummaryPoints.join(' — ').slice(0, 220)
      : `Support interactif complet issu de ${file.name} (${slides.length} page(s), ${totalWords} mots${
          totalVideos > 0 ? `, ${totalVideos} vidéo(s)` : ''
        }).`;

  const suggestedSyllabus = slides
    .map((s) => s.title)
    .filter(Boolean)
    .slice(0, 10);

  const suggestedDuree = estimateCourseDuration(slides.length + totalVideos);
  const proposedQuiz = generateQuizProposals(slides, suggestedTitle);

  return {
    sourceType,
    fileName: file.name,
    suggestedTitle,
    suggestedDescription,
    suggestedTheme,
    suggestedDuree,
    suggestedSyllabus,
    totalWords,
    totalVideos,
    videoWarnings: videoWarnings.length > 0 ? videoWarnings : undefined,
    detectedBrandColor,
    detectedSecondaryColor,
    detectedLogos,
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
  brandMode?: CourseBrandMode;
  brandSecondaryColor?: string;
  logos?: string[];
  includeLogos?: boolean;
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
    brandMode = 'original',
    brandSecondaryColor = '#096475',
    logos = [],
    includeLogos = true,
    slides,
    quiz,
  } = params;

  const isOriginalBrand = brandMode === 'original';
  const safePrimary =
    /^#[0-9a-fA-F]{6}$/.test(accentColor)
      ? accentColor
      : '#00afa9';
  const safeSecondary =
    isOriginalBrand && /^#[0-9a-fA-F]{6}$/.test(brandSecondaryColor)
      ? brandSecondaryColor
      : isOriginalBrand
      ? darkenHex(safePrimary, 0.72)
      : '#096475';

  const safeLogos = (isOriginalBrand || includeLogos)
    ? logos.map((l) => sanitizeSafeImageUrl(l)).filter((l): l is string => Boolean(l))
    : [];

  const payloadJson = safeJsonForInlineScript({
    format,
    brandMode,
    logos: safeLogos,
    slides: slides.map((s) => ({
      index: s.index,
      title: s.title,
      points: s.points,
      rawText: s.rawText,
      wordCount: s.wordCount,
      notes: s.notes || '',
      pageImageDataUrl: isOriginalBrand || Boolean(s.pageImageDataUrl)
        ? sanitizeSafeImageUrl(s.pageImageDataUrl)
        : undefined,
      pageWidth: s.pageWidth || 900,
      pageHeight: s.pageHeight || 600,
      textOverlay: s.textOverlay || [],
      embeddedImages: (isOriginalBrand || includeLogos)
        ? (s.embeddedImages || [])
            .map((im) => sanitizeSafeImageUrl(im))
            .filter((im): im is string => Boolean(im))
        : [],
      videos: (s.videos || [])
        .map((v) => {
          const safeSrc = sanitizeSafeVideoUrl(v.src);
          if (!safeSrc) return null;
          return {
            id: v.id,
            title: v.title,
            fileName: v.fileName,
            kind: v.kind,
            mimeType: v.mimeType,
            src: safeSrc,
            sizeBytes: v.sizeBytes,
            posterDataUrl: sanitizeSafeImageUrl(v.posterDataUrl),
          };
        })
        .filter((v): v is NonNullable<typeof v> => v !== null),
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

  const brandBadgeLabel = isOriginalBrand
    ? 'Charte & logos du document conservés'
    : 'Connecteo Learning';

  const logosHeaderHtml =
    safeLogos.length > 0
      ? `<div class="hero-logos">${safeLogos
          .map(
            (src, idx) =>
              `<img src="${src}" alt="Logo document ${idx + 1}" class="hero-logo-img" />`
          )
          .join('')}</div>`
      : '';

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
  <meta name="course:color" content="${safePrimary}" />
  <meta name="course:syllabus" content="${escapeHtml(slides.map((s) => s.title).slice(0, 10).join(' | '))}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --primary: ${safePrimary};
      --primary-dark: ${safeSecondary};
      --sapphire: ${safeSecondary};
      --ink: #172b36;
      --muted: #5d6c71;
      --bg: #f6f9fa;
      --line: #e5ecee;
      --pale: rgba(0, 175, 169, 0.08);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.58;
    }
    h1, h2, h3 {
      font-family: 'Manrope', system-ui, sans-serif;
      margin: 0;
    }
    .shell {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 18px 56px;
    }
    .hero {
      background: linear-gradient(135deg, var(--primary), var(--primary-dark));
      color: #fff;
      border-radius: 16px;
      padding: 24px 28px;
      margin-bottom: 20px;
      box-shadow: 0 10px 30px rgba(23, 43, 54, 0.14);
    }
    .hero-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .hero-logos {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .hero-logo-img {
      max-height: 44px;
      max-width: 160px;
      object-fit: contain;
      background: rgba(255,255,255,0.95);
      border-radius: 8px;
      padding: 5px 8px;
    }
    .hero-meta {
      font-size: 11.5px;
      font-weight: 700;
      opacity: 0.92;
      letter-spacing: 0.4px;
      margin-bottom: 6px;
    }
    .hero h1 {
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.35px;
    }
    .hero p {
      margin: 8px 0 0;
      font-size: 13.5px;
      opacity: 0.95;
      max-width: 780px;
    }
    .progress-bar-wrap {
      margin-top: 16px;
      background: rgba(255,255,255,0.24);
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
      margin-top: 7px;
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
      padding: 22px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      height: 38px;
      padding: 0 16px;
      border-radius: 9px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      border: 1px solid transparent;
      cursor: pointer;
      transition: opacity 150ms ease, background 150ms ease, border-color 150ms ease;
      white-space: nowrap;
    }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-primary:hover { opacity: 0.92; }
    .btn-secondary { background: #fff; border-color: var(--line); color: var(--ink); }
    .btn-secondary:hover { background: var(--bg); }
    .btn-soft { background: #eef6f6; border-color: #cfe4e2; color: var(--primary-dark); }
    .btn-soft:hover { background: #e2f1f0; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .tabs-layout {
      display: grid;
      grid-template-columns: 270px 1fr;
      gap: 18px;
      align-items: start;
    }
    @media (max-width: 860px) {
      .tabs-layout { grid-template-columns: 1fr; }
    }
    .nav-list { display: flex; flex-direction: column; gap: 5px; max-height: 540px; overflow-y: auto; }
    .nav-btn {
      width: 100%;
      text-align: left;
      padding: 9px 11px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .nav-btn.active {
      background: #eef7f7;
      color: var(--primary-dark);
      border-color: #c8eae7;
    }
    .nav-btn:hover:not(.active) { background: #f8fbfb; color: var(--ink); }
    .check-mark { font-size: 12px; font-weight: 800; color: #16a34a; }
    .slide-kicker {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: var(--primary-dark);
      margin-bottom: 5px;
    }
    .slide-title {
      font-size: 20px;
      font-weight: 800;
      color: var(--ink);
      margin-bottom: 12px;
    }
    .toolbar-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 14px;
    }
    .pdf-page-sheet {
      position: relative;
      width: 100%;
      max-width: 920px;
      margin: 0 auto 14px;
      border: 1px solid #d7e2e4;
      border-radius: 10px;
      overflow: hidden;
      background: #fff;
      box-shadow: 0 4px 18px rgba(23, 43, 54, 0.08);
    }
    .pdf-page-sheet img {
      display: block;
      width: 100%;
      height: auto;
      pointer-events: none;
      user-select: none;
    }
    .pdf-text-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      user-select: text;
      -webkit-user-select: text;
      cursor: text;
    }
    .pdf-text-layer text {
      fill: transparent;
      user-select: text;
      -webkit-user-select: text;
    }
    .pdf-text-layer text::selection {
      background: rgba(0, 175, 169, 0.32);
      fill: transparent;
    }
    .fulltext-box {
      margin-top: 12px;
      padding: 16px 18px;
      border-radius: 10px;
      border: 1px solid var(--line);
      background: #fbfdfd;
      user-select: text;
      -webkit-user-select: text;
    }
    .fulltext-line {
      margin: 0 0 8px;
      font-size: 14px;
      color: #263942;
      line-height: 1.62;
    }
    .fulltext-line:last-child { margin-bottom: 0; }
    .slide-media-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 14px;
    }
    .slide-media-img {
      max-height: 220px;
      max-width: 100%;
      border-radius: 8px;
      border: 1px solid var(--line);
      background: #fff;
      object-fit: contain;
    }
    .slide-videos-wrap {
      display: flex;
      flex-direction: column;
      gap: 14px;
      margin-bottom: 16px;
    }
    .video-card {
      border: 1px solid #d4e3e5;
      border-radius: 12px;
      overflow: hidden;
      background: #ffffff;
      box-shadow: 0 4px 14px rgba(23, 43, 54, 0.05);
    }
    .video-card-head {
      padding: 10px 14px;
      background: #f5fbfb;
      border-bottom: 1px solid #e5ecee;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .video-card-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--ink);
    }
    .video-card-meta {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--muted);
    }
    .video-player {
      display: block;
      width: 100%;
      max-height: 480px;
      background: #0d1c24;
      outline: none;
    }
    .video-iframe-wrap {
      position: relative;
      width: 100%;
      padding-top: 56.25%;
      background: #0d1c24;
    }
    .video-iframe-wrap iframe {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
    }
    .video-card-foot {
      padding: 8px 14px;
      background: #fbfdfd;
      border-top: 1px solid #eef3f4;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--muted);
    }
    .video-action-link {
      color: var(--primary-dark);
      font-weight: 700;
      text-decoration: none;
    }
    .video-action-link:hover { text-decoration: underline; }
    .notes-box {
      margin-top: 14px;
      padding: 12px 15px;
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
      padding: 15px 18px;
      background: #fff;
      border: 0;
      text-align: left;
      font-family: 'Manrope', sans-serif;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--ink);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .acc-trigger:hover { background: #f8fbfb; }
    .acc-body { padding: 4px 18px 18px; border-top: 1px solid #f0f4f5; }
    .quiz-section { margin-top: 22px; }
    .quiz-card {
      padding: 16px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: #fbfdfd;
      margin-bottom: 12px;
    }
    .quiz-q { font-weight: 700; font-size: 14px; margin-bottom: 10px; color: var(--ink); }
    .quiz-opt {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 9px 12px;
      border-radius: 9px;
      border: 1px solid var(--line);
      background: #fff;
      margin-bottom: 7px;
      cursor: pointer;
      font-size: 13.5px;
    }
    .quiz-opt:hover { border-color: var(--primary); background: #f5fbfb; }
    .quiz-opt input { margin-top: 3px; accent-color: var(--primary); }
    .result-banner {
      margin-top: 16px;
      padding: 16px 20px;
      border-radius: 12px;
      border: 1px solid #bce5e2;
      background: #eef7f7;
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
      <div class="hero-top">
        <div style="flex:1;min-width:240px;">
          <div class="hero-meta">${escapeHtml(brandBadgeLabel)} · ${escapeHtml(theme)} · Niveau ${niveau} · ${escapeHtml(duree)} · ${escapeHtml(formatLabel)}</div>
          <h1>${escapeHtml(title)}</h1>
        </div>
        ${logosHeaderHtml}
      </div>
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
    const openAccordions = new Set([0]);
    const showTranscriptMap = {};
    const showPdfPreviewMap = {};
    const copiedState = {};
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
        visited.size + ' / ' + COURSE_DATA.slides.length + ' page(s) consultée(s)' +
        (lastQuizScore !== null ? ' · Quiz validé (' + lastQuizScore + '%)' : '');
    }

    function buildSlideDom(slide, idx) {
      const wrap = document.createElement('div');

      const kicker = document.createElement('div');
      kicker.className = 'slide-kicker';
      kicker.textContent = 'Page ' + slide.index + ' / ' + COURSE_DATA.slides.length + (slide.wordCount ? ' · ' + slide.wordCount + ' mots' : '');
      wrap.appendChild(kicker);

      const h2 = document.createElement('h2');
      h2.className = 'slide-title';
      h2.textContent = slide.title || ('Page ' + slide.index);
      wrap.appendChild(h2);

      // Barre d'outils (copier tout le texte / basculer texte ou aperçu PDF)
      const toolbar = document.createElement('div');
      toolbar.className = 'toolbar-row';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-soft';
      copyBtn.textContent = copiedState[idx] ? 'Texte de la page copié ✓' : 'Copier tout le texte de cette page';
      copyBtn.onclick = function () { copyPageText(idx); };
      toolbar.appendChild(copyBtn);

      if (slide.pageImageDataUrl) {
        if (COURSE_DATA.brandMode === 'original') {
          const toggleTextBtn = document.createElement('button');
          toggleTextBtn.type = 'button';
          toggleTextBtn.className = 'btn btn-secondary';
          toggleTextBtn.textContent = showTranscriptMap[idx]
            ? 'Masquer la transcription texte'
            : 'Afficher le texte intégral (' + (slide.wordCount || 0) + ' mots)';
          toggleTextBtn.onclick = function () {
            showTranscriptMap[idx] = !showTranscriptMap[idx];
            renderStage();
          };
          toolbar.appendChild(toggleTextBtn);
        } else {
          const toggleImgBtn = document.createElement('button');
          toggleImgBtn.type = 'button';
          toggleImgBtn.className = 'btn btn-secondary';
          toggleImgBtn.textContent = showPdfPreviewMap[idx]
            ? 'Masquer la page PDF originale'
            : 'Voir la page PDF originale (logos & mise en page)';
          toggleImgBtn.onclick = function () {
            showPdfPreviewMap[idx] = !showPdfPreviewMap[idx];
            renderStage();
          };
          toolbar.appendChild(toggleImgBtn);
        }
      }
      wrap.appendChild(toolbar);

      // Affichage PDF fidèle + calque texte SVG copiable mot à mot
      const shouldShowVisualPdf = Boolean(
        slide.pageImageDataUrl &&
        (COURSE_DATA.brandMode === 'original' || showPdfPreviewMap[idx])
      );

      if (shouldShowVisualPdf) {
        const sheet = document.createElement('div');
        sheet.className = 'pdf-page-sheet';

        const img = document.createElement('img');
        img.src = slide.pageImageDataUrl;
        img.alt = 'Page ' + slide.index;
        sheet.appendChild(img);

        if (Array.isArray(slide.textOverlay) && slide.textOverlay.length > 0) {
          const svgNS = 'http://www.w3.org/2000/svg';
          const svg = document.createElementNS(svgNS, 'svg');
          svg.setAttribute('viewBox', '0 0 ' + (slide.pageWidth || 900) + ' ' + (slide.pageHeight || 600));
          svg.setAttribute('class', 'pdf-text-layer');

          slide.textOverlay.forEach(function (item) {
            const textEl = document.createElementNS(svgNS, 'text');
            textEl.setAttribute('x', String(item.x));
            textEl.setAttribute('y', String(item.y));
            textEl.setAttribute('font-size', String(item.fs));
            if (item.w > 1) {
              textEl.setAttribute('textLength', String(item.w));
              textEl.setAttribute('lengthAdjust', 'spacingAndGlyphs');
            }
            if (item.angle) {
              textEl.setAttribute('transform', 'rotate(' + item.angle + ' ' + item.x + ' ' + item.y + ')');
            }
            textEl.style.fontFamily = 'sans-serif';
            textEl.textContent = item.text;
            svg.appendChild(textEl);
          });
          sheet.appendChild(svg);
        }

        wrap.appendChild(sheet);
      }

      // Vidéos extraites de la diapositive PowerPoint (intégrées ou liens externes)
      if (Array.isArray(slide.videos) && slide.videos.length > 0) {
        const videosWrap = document.createElement('div');
        videosWrap.className = 'slide-videos-wrap';

        slide.videos.forEach(function (vid, vIdx) {
          const card = document.createElement('div');
          card.className = 'video-card';

          const head = document.createElement('div');
          head.className = 'video-card-head';
          const vTitle = document.createElement('span');
          vTitle.className = 'video-card-title';
          vTitle.textContent = vid.title || ('Vidéo ' + (vIdx + 1));
          const vMeta = document.createElement('span');
          vMeta.className = 'video-card-meta';
          vMeta.textContent = vid.kind === 'embedded'
            ? ('Vidéo intégrée' + (vid.sizeBytes ? ' · ' + formatBytes(vid.sizeBytes) : ''))
            : 'Vidéo en ligne';
          head.appendChild(vTitle);
          head.appendChild(vMeta);
          card.appendChild(head);

          const embedUrl = vid.kind === 'external' ? toEmbedVideoUrl(vid.src) : null;
          const isDirectExternalVideo = vid.kind === 'external' && /\.(mp4|m4v|webm|mov|ogv)(?:[?#]|$)/i.test(vid.src || '');

          if (vid.kind === 'embedded' || isDirectExternalVideo) {
            const videoEl = document.createElement('video');
            videoEl.className = 'video-player';
            videoEl.controls = true;
            videoEl.playsInline = true;
            videoEl.preload = 'metadata';
            if (vid.posterDataUrl) {
              videoEl.poster = vid.posterDataUrl;
            }

            const srcPrimary = document.createElement('source');
            srcPrimary.src = vid.src;
            srcPrimary.type = vid.mimeType || 'video/mp4';
            videoEl.appendChild(srcPrimary);

            // Fallback video/mp4 pour les fichiers .mov (H.264) sous Chrome/Edge
            if (vid.mimeType === 'video/quicktime') {
              const srcMp4 = document.createElement('source');
              srcMp4.src = vid.src;
              srcMp4.type = 'video/mp4';
              videoEl.appendChild(srcMp4);
            }

            videoEl.addEventListener('play', function () {
              pauseOtherVideos(videoEl);
              visited.add(idx);
              updateProgress();
            });
            videoEl.addEventListener('ended', function () {
              visited.add(idx);
              updateProgress();
            });
            card.appendChild(videoEl);

            const foot = document.createElement('div');
            foot.className = 'video-card-foot';
            const fnSpan = document.createElement('span');
            fnSpan.textContent = vid.fileName || 'Séquence vidéo';
            foot.appendChild(fnSpan);

            const dl = document.createElement('a');
            dl.className = 'video-action-link';
            dl.href = vid.src;
            dl.download = vid.fileName || ('video-' + (vIdx + 1) + '.mp4');
            dl.textContent = 'Télécharger la vidéo';
            foot.appendChild(dl);
            card.appendChild(foot);
          } else if (embedUrl) {
            const frameWrap = document.createElement('div');
            frameWrap.className = 'video-iframe-wrap';
            const ifr = document.createElement('iframe');
            ifr.src = embedUrl;
            ifr.title = vid.title || ('Vidéo ' + (vIdx + 1));
            ifr.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
            ifr.allowFullscreen = true;
            frameWrap.appendChild(ifr);
            card.appendChild(frameWrap);

            const foot = document.createElement('div');
            foot.className = 'video-card-foot';
            const lbl = document.createElement('span');
            lbl.textContent = 'Lecteur vidéo intégré';
            foot.appendChild(lbl);
            const extLink = document.createElement('a');
            extLink.className = 'video-action-link';
            extLink.href = vid.src;
            extLink.target = '_blank';
            extLink.rel = 'noopener noreferrer';
            extLink.textContent = 'Ouvrir dans un nouvel onglet';
            foot.appendChild(extLink);
            card.appendChild(foot);
          } else {
            const foot = document.createElement('div');
            foot.className = 'video-card-foot';
            const lbl = document.createElement('span');
            lbl.textContent = vid.src;
            foot.appendChild(lbl);
            const extLink = document.createElement('a');
            extLink.className = 'video-action-link';
            extLink.href = vid.src;
            extLink.target = '_blank';
            extLink.rel = 'noopener noreferrer';
            extLink.textContent = 'Lire la vidéo externe →';
            foot.appendChild(extLink);
            card.appendChild(foot);
          }

          videosWrap.appendChild(card);
        });

        wrap.appendChild(videosWrap);
      }

      // Images extraites des slides PowerPoint si présentes
      if (Array.isArray(slide.embeddedImages) && slide.embeddedImages.length > 0) {
        const mediaGrid = document.createElement('div');
        mediaGrid.className = 'slide-media-grid';
        slide.embeddedImages.forEach(function (src, imIdx) {
          const im = document.createElement('img');
          im.src = src;
          im.alt = 'Visuel diapositive ' + slide.index + ' - ' + (imIdx + 1);
          im.className = 'slide-media-img';
          mediaGrid.appendChild(im);
        });
        wrap.appendChild(mediaGrid);
      }

      // Contenu texte 100% intégral (toujours visible en mode Connecteo / PPT, ou dépliable en mode PDF Original)
      const shouldShowFullText =
        !slide.pageImageDataUrl ||
        COURSE_DATA.brandMode !== 'original' ||
        Boolean(showTranscriptMap[idx]);

      if (shouldShowFullText) {
        const box = document.createElement('div');
        box.className = 'fulltext-box';
        const lines = (slide.rawText || '').split('\\n').filter(Boolean);
        if (lines.length === 0) {
          const p = document.createElement('p');
          p.className = 'fulltext-line';
          p.textContent = 'Page visuelle (aucun texte brut supplémentaire).';
          box.appendChild(p);
        } else {
          lines.forEach(function (lineText) {
            const p = document.createElement('p');
            p.className = 'fulltext-line';
            p.textContent = lineText;
            box.appendChild(p);
          });
        }
        wrap.appendChild(box);
      }

      if (slide.notes) {
        const notes = document.createElement('div');
        notes.className = 'notes-box';
        const strong = document.createElement('strong');
        strong.textContent = 'Notes du présentateur : ';
        notes.appendChild(strong);
        notes.appendChild(document.createTextNode(slide.notes));
        wrap.appendChild(notes);
      }

      return wrap;
    }

    function copyPageText(idx) {
      const slide = COURSE_DATA.slides[idx];
      if (!slide) return;
      const textToCopy = slide.rawText || ([slide.title].concat(slide.points || []).join('\\n'));
      const done = function () {
        copiedState[idx] = true;
        renderStage();
        setTimeout(function () {
          copiedState[idx] = false;
          renderStage();
        }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(textToCopy).then(done).catch(function () {
          fallbackCopy(textToCopy);
          done();
        });
      } else {
        fallbackCopy(textToCopy);
        done();
      }
    }

    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    }

    function renderStage() {
      const stage = document.getElementById('course-stage');
      stage.innerHTML = '';
      const slides = COURSE_DATA.slides;
      if (!slides || slides.length === 0) return;

      if (COURSE_DATA.format === 'slides') {
        const panel = document.createElement('div');
        panel.className = 'panel';
        panel.appendChild(buildSlideDom(slides[currentIndex], currentIndex));

        const footer = document.createElement('div');
        footer.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:20px;padding-top:16px;border-top:1px solid var(--line);flex-wrap:wrap;';

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'btn btn-secondary';
        prevBtn.disabled = currentIndex === 0;
        prevBtn.textContent = '← Précédent';
        prevBtn.onclick = function () { goSlide(currentIndex - 1); };
        footer.appendChild(prevBtn);

        const counter = document.createElement('span');
        counter.style.cssText = 'font-size:12px;font-weight:700;color:var(--muted);';
        counter.textContent = 'Page ' + (currentIndex + 1) + ' sur ' + slides.length;
        footer.appendChild(counter);

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'btn btn-primary';
        if (currentIndex === slides.length - 1) {
          nextBtn.textContent = 'Passer au quiz de validation ↓';
          nextBtn.onclick = scrollToQuiz;
        } else {
          nextBtn.textContent = 'Suivant →';
          nextBtn.onclick = function () { goSlide(currentIndex + 1); };
        }
        footer.appendChild(nextBtn);
        panel.appendChild(footer);
        stage.appendChild(panel);
      } else if (COURSE_DATA.format === 'tabs') {
        const layout = document.createElement('div');
        layout.className = 'tabs-layout';

        const aside = document.createElement('aside');
        aside.className = 'panel';
        aside.style.padding = '14px';
        const kicker = document.createElement('div');
        kicker.className = 'slide-kicker';
        kicker.style.padding = '4px 8px';
        kicker.textContent = 'Sommaire (' + slides.length + ' pages)';
        aside.appendChild(kicker);

        const navList = document.createElement('div');
        navList.className = 'nav-list';
        slides.forEach(function (item, idx) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'nav-btn' + (idx === currentIndex ? ' active' : '');
          btn.onclick = function () { goSlide(idx); };

          const lbl = document.createElement('span');
          lbl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          lbl.textContent = (idx + 1) + '. ' + (item.title || ('Page ' + (idx + 1)));
          btn.appendChild(lbl);

          if (visited.has(idx)) {
            const chk = document.createElement('span');
            chk.className = 'check-mark';
            chk.textContent = '✓';
            btn.appendChild(chk);
          }
          navList.appendChild(btn);
        });
        aside.appendChild(navList);
        layout.appendChild(aside);

        const panel = document.createElement('div');
        panel.className = 'panel';
        panel.appendChild(buildSlideDom(slides[currentIndex], currentIndex));

        const footer = document.createElement('div');
        footer.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;margin-top:20px;padding-top:16px;border-top:1px solid var(--line);';
        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'btn btn-primary';
        if (currentIndex < slides.length - 1) {
          nextBtn.textContent = 'Page suivante →';
          nextBtn.onclick = function () { goSlide(currentIndex + 1); };
        } else {
          nextBtn.textContent = 'Accéder au quiz de validation ↓';
          nextBtn.onclick = scrollToQuiz;
        }
        footer.appendChild(nextBtn);
        panel.appendChild(footer);
        layout.appendChild(panel);
        stage.appendChild(layout);
      } else {
        const list = document.createElement('div');
        slides.forEach(function (item, idx) {
          const isOpen = openAccordions.has(idx);
          const isSeen = visited.has(idx);

          const acc = document.createElement('div');
          acc.className = 'acc-item';

          const trig = document.createElement('button');
          trig.type = 'button';
          trig.className = 'acc-trigger';
          trig.onclick = function () { toggleAccordion(idx); };

          const titleSpan = document.createElement('span');
          titleSpan.textContent = (idx + 1) + '. ' + (item.title || ('Page ' + (idx + 1)));
          trig.appendChild(titleSpan);

          const stateSpan = document.createElement('span');
          stateSpan.style.cssText = 'font-size:12px;font-weight:700;color:' + (isSeen ? '#16a34a' : 'var(--primary-dark)');
          stateSpan.textContent = isOpen ? 'Réduire ▲' : (isSeen ? 'Lu ✓ · Ouvrir ▼' : 'Consulter ▼');
          trig.appendChild(stateSpan);
          acc.appendChild(trig);

          if (isOpen) {
            const body = document.createElement('div');
            body.className = 'acc-body';
            body.appendChild(buildSlideDom(item, idx));
            acc.appendChild(body);
          }
          list.appendChild(acc);
        });
        stage.appendChild(list);
      }

      updateProgress();
    }

    function formatBytes(bytes) {
      if (!bytes || bytes <= 0) return '';
      if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
      return Math.max(1, Math.round(bytes / 1024)) + ' Ko';
    }

    function toEmbedVideoUrl(url) {
      if (!url) return null;
      var yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/i);
      if (yt) return 'https://www.youtube.com/embed/' + yt[1];
      var vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
      if (vm) return 'https://player.vimeo.com/video/' + vm[1];
      var dm = url.match(/(?:dailymotion\.com\/video\/|dai\.ly\/)([a-zA-Z0-9]+)/i);
      if (dm) return 'https://www.dailymotion.com/embed/video/' + dm[1];
      return null;
    }

    function pauseAllVideos() {
      var vids = document.querySelectorAll('video');
      vids.forEach(function (v) {
        try { v.pause(); } catch (e) {}
      });
    }

    function pauseOtherVideos(currentEl) {
      var vids = document.querySelectorAll('video');
      vids.forEach(function (v) {
        if (v !== currentEl) {
          try { v.pause(); } catch (e) {}
        }
      });
    }

    function goSlide(idx) {
      if (idx < 0 || idx >= COURSE_DATA.slides.length) return;
      pauseAllVideos();
      currentIndex = idx;
      visited.add(idx);
      renderStage();
    }

    function toggleAccordion(idx) {
      pauseAllVideos();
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
