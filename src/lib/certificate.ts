import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { formatDurationSeconds } from './platformTimeTracker';

export function buildCertificateVerificationCode(params: {
  learnerName: string;
  courseTitle: string;
  completedAt?: string | null;
  courseId?: number;
}): string {
  const seedStr = `${params.learnerName}|${params.courseTitle}|${params.courseId || 0}|${
    params.completedAt || ''
  }`;
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const year = new Date().getFullYear();
  return `CONN-${year}-${hex.slice(0, 6)}`;
}

async function loadConnecteoLogoPng(): Promise<{
  dataUrl: string;
  width: number;
  height: number;
} | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('logo load failed'));
      img.src = '/logo.svg';
    });

    const w = 640;
    const h = 150;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  } catch {
    return null;
  }
}

export function downloadCourseCertificatePng(params: {
  learnerName: string;
  courseTitle: string;
  theme: string;
  score?: number | null;
  completedAt?: string | null;
}): void {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 840;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#096475';
  ctx.lineWidth = 12;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);

  ctx.strokeStyle = '#00afa9';
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);

  ctx.fillStyle = '#edf7f6';
  ctx.fillRect(50, 50, canvas.width - 100, 120);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#096475';
  ctx.font = 'bold 20px Mada, sans-serif';
  ctx.fillText('CONNECTEO FORMATION', canvas.width / 2, 102);

  ctx.fillStyle = '#00afa9';
  ctx.font = 'bold 14px Mada, sans-serif';
  ctx.fillText('ATTESTATION DE RÉUSSITE PÉDAGOGIQUE', canvas.width / 2, 134);

  ctx.fillStyle = '#096475';
  ctx.font = '900 44px Mada, sans-serif';
  ctx.fillText('CERTIFICAT DE FORMATION', canvas.width / 2, 255);

  ctx.fillStyle = '#68767a';
  ctx.font = '500 22px Mada, sans-serif';
  ctx.fillText('Décerné à', canvas.width / 2, 320);

  ctx.fillStyle = '#00afa9';
  ctx.font = '900 42px Mada, sans-serif';
  ctx.fillText(params.learnerName || 'Collaborateur', canvas.width / 2, 382);

  ctx.strokeStyle = '#dce7e9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(320, 415);
  ctx.lineTo(880, 415);
  ctx.stroke();

  ctx.fillStyle = '#243238';
  ctx.font = '500 22px Mada, sans-serif';
  ctx.fillText('pour avoir suivi et validé avec succès le module :', canvas.width / 2, 470);

  ctx.fillStyle = '#096475';
  ctx.font = 'bold 30px Mada, sans-serif';
  ctx.fillText(params.courseTitle, canvas.width / 2, 522);

  ctx.fillStyle = '#5d6c71';
  ctx.font = '600 19px Mada, sans-serif';
  const scoreLabel =
    typeof params.score === 'number' ? ` · Score obtenu : ${params.score}%` : '';
  ctx.fillText(`Thématique : ${params.theme}${scoreLabel}`, canvas.width / 2, 568);

  const dateObj = params.completedAt ? new Date(params.completedAt) : new Date();
  const dateText = Number.isNaN(dateObj.getTime())
    ? new Date().toLocaleDateString('fr-FR')
    : dateObj.toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      });

  ctx.fillStyle = '#68767a';
  ctx.font = '600 18px Mada, sans-serif';
  ctx.fillText(`Délivré le ${dateText}`, canvas.width / 2, 650);

  ctx.strokeStyle = '#096475';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(470, 725);
  ctx.lineTo(730, 725);
  ctx.stroke();

  ctx.fillStyle = '#096475';
  ctx.font = 'bold 16px Mada, sans-serif';
  ctx.fillText('Direction Formation & Talents · Connecteo', canvas.width / 2, 755);

  const link = document.createElement('a');
  const safeName = (params.courseTitle || 'formation')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40);
  link.download = `Certificat_${safeName}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export async function downloadCourseCertificatePdf(params: {
  learnerName: string;
  courseTitle: string;
  theme: string;
  courseId?: number;
  score?: number | null;
  completedAt?: string | null;
  duree?: string | null;
  companyName?: string | null;
  bu?: string | null;
  matricule?: string | null;
  isCursus?: boolean;
  modulesSummary?: string;
}): Promise<{ verificationCode: string }> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth(); // 297
  const pageH = doc.internal.pageSize.getHeight(); // 210

  const dateObj = params.completedAt ? new Date(params.completedAt) : new Date();
  const dateText = Number.isNaN(dateObj.getTime())
    ? new Date().toLocaleDateString('fr-FR')
    : dateObj.toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      });

  const verificationCode = buildCertificateVerificationCode({
    learnerName: params.learnerName,
    courseTitle: params.courseTitle,
    completedAt: params.completedAt,
    courseId: params.courseId,
  });

  const qrPayload = [
    `CONNECTEO LEARNING — CERTIFICAT OFFICIEL`,
    `Code : ${verificationCode}`,
    `Apprenant : ${params.learnerName}`,
    params.companyName ? `Société : ${params.companyName}` : params.bu ? `BU : ${params.bu}` : '',
    `${params.isCursus ? 'Cursus' : 'Formation'} : ${params.courseTitle}`,
    typeof params.score === 'number' ? `Score : ${params.score}%` : '',
    `Date : ${dateText}`,
  ]
    .filter(Boolean)
    .join('\n');

  const [logoPng, qrDataUrl] = await Promise.all([
    loadConnecteoLogoPng(),
    QRCode.toDataURL(qrPayload, {
      width: 240,
      margin: 1,
      color: { dark: '#096475', light: '#ffffff' },
    }).catch(() => null),
  ]);

  // Fond blanc & cadres doubles Connecteo
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, pageH, 'F');

  doc.setDrawColor(9, 100, 117);
  doc.setLineWidth(2.4);
  doc.rect(8, 8, pageW - 16, pageH - 16);

  doc.setDrawColor(0, 175, 169);
  doc.setLineWidth(0.8);
  doc.rect(12.5, 12.5, pageW - 25, pageH - 25);

  // Bandeau d'en-tête Connecteo (fond #0d3a46 pour faire ressortir le logo Connecteo)
  doc.setFillColor(13, 58, 70);
  doc.rect(13, 13, pageW - 26, 34, 'F');

  if (logoPng) {
    // Logo Connecteo centré/à gauche dans le bandeau
    const targetH = 19;
    const targetW = (logoPng.width / logoPng.height) * targetH;
    doc.addImage(logoPng.dataUrl, 'PNG', 22, 20.5, targetW, targetH);
  } else {
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.text('CONNECTEO LEARNING', 22, 33);
  }

  // Titre du bandeau côté droit
  doc.setTextColor(180, 238, 235);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('ATTESTATION OFFICIELLE DE RÉUSSITE', pageW - 22, 27, { align: 'right' });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`N° de vérification : ${verificationCode}`, pageW - 22, 35, { align: 'right' });

  // Corps principal
  doc.setTextColor(9, 100, 117);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(25);
  doc.text(
    params.isCursus ? 'CERTIFICAT DE PARCOURS MULTI-MODULES' : 'CERTIFICAT DE FORMATION',
    pageW / 2,
    66,
    { align: 'center' }
  );

  doc.setTextColor(113, 129, 138);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.text('Est fièrement décerné à', pageW / 2, 78, { align: 'center' });

  // Nom de l'apprenant
  doc.setTextColor(0, 145, 140);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text(params.learnerName || 'Apprenant', pageW / 2, 92, { align: 'center' });

  // Informations entreprise / matricule / BU
  const subParts = [
    params.companyName ? `Société : ${params.companyName}` : null,
    params.bu ? `BU : ${params.bu}` : null,
    params.matricule ? `Matricule : ${params.matricule}` : null,
  ].filter(Boolean);
  if (subParts.length > 0) {
    doc.setTextColor(93, 108, 113);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text(subParts.join('  ·  '), pageW / 2, 100, { align: 'center' });
  }

  doc.setDrawColor(218, 230, 232);
  doc.setLineWidth(0.5);
  doc.line(70, 106, pageW - 70, 106);

  doc.setTextColor(36, 50, 56);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.text(
    params.isCursus
      ? 'pour avoir complété et validé l’ensemble du cursus pédagogique :'
      : 'pour avoir suivi et validé avec succès la formation :',
    pageW / 2,
    116,
    { align: 'center' }
  );

  doc.setTextColor(9, 100, 117);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  const titleLines = doc.splitTextToSize(params.courseTitle || 'Formation Connecteo', pageW - 85);
  doc.text(titleLines, pageW / 2, 127, { align: 'center' });

  const afterTitleY = 127 + (titleLines.length - 1) * 7 + 9;
  doc.setTextColor(93, 108, 113);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);

  const metaParts = [
    `Thématique : ${params.theme || 'Connecteo'}`,
    params.duree ? `Durée : ${params.duree}` : null,
    typeof params.score === 'number' ? `Score final : ${params.score}%` : null,
  ].filter(Boolean);
  doc.text(metaParts.join('   |   '), pageW / 2, afterTitleY, { align: 'center' });

  if (params.modulesSummary) {
    doc.setFontSize(9.5);
    const modLines = doc.splitTextToSize(params.modulesSummary, pageW - 100);
    doc.text(modLines.slice(0, 2), pageW / 2, afterTitleY + 7, { align: 'center' });
  }

  // Pied de certificat : Date + Signature Connecteo + QR Code vérifiable
  doc.setTextColor(75, 98, 109);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`Délivré le ${dateText}`, 26, pageH - 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Plateforme Connecteo Learning LMS', 26, pageH - 30);
  doc.text(`Réf. certificat : ${verificationCode}`, 26, pageH - 24);

  // Signature centrale
  doc.setDrawColor(9, 100, 117);
  doc.setLineWidth(0.5);
  doc.line(pageW / 2 - 38, pageH - 31, pageW / 2 + 38, pageH - 31);
  doc.setTextColor(9, 100, 117);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Direction Formation & Talents · Connecteo', pageW / 2, pageH - 24, {
    align: 'center',
  });

  // QR Code en bas à droite
  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', pageW - 49, pageH - 49, 28, 28);
    doc.setFontSize(7.5);
    doc.setTextColor(93, 108, 113);
    doc.text('Vérification QR', pageW - 35, pageH - 18, { align: 'center' });
  }

  const safeName = (params.courseTitle || 'formation')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40);
  doc.save(`Certificat_Connecteo_${safeName}.pdf`);

  return { verificationCode };
}

export interface AttendanceRowItem {
  courseTitle: string;
  theme: string;
  duree: string;
  statusLabel: string;
  score: number | null;
  completedAt: string | null;
  timeSpentSeconds?: number;
}

export async function downloadAttendanceSheetPdf(params: {
  learnerName: string;
  username: string;
  matricule?: string | null;
  userType?: 'interne' | 'externe';
  companyName?: string | null;
  bu?: string | null;
  fonction?: string | null;
  accessWindowLabel?: string;
  totalPlatformSeconds: number;
  rows: AttendanceRowItem[];
}): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth(); // 210
  const pageH = doc.internal.pageSize.getHeight(); // 297

  const verificationCode = buildCertificateVerificationCode({
    learnerName: params.learnerName,
    courseTitle: `EMARGEMENT_${params.username}`,
    completedAt: new Date().toISOString().slice(0, 10),
  });

  const qrPayload = [
    'CONNECTEO LEARNING — FEUILLE D’ÉMARGEMENT',
    `Code : ${verificationCode}`,
    `Apprenant : ${params.learnerName} (@${params.username})`,
    params.companyName ? `Société : ${params.companyName}` : '',
    `Temps plateforme : ${formatDurationSeconds(params.totalPlatformSeconds)}`,
    `Modules suivis : ${params.rows.length}`,
  ]
    .filter(Boolean)
    .join('\n');

  const [logoPng, qrDataUrl] = await Promise.all([
    loadConnecteoLogoPng(),
    QRCode.toDataURL(qrPayload, {
      width: 200,
      margin: 1,
      color: { dark: '#096475', light: '#ffffff' },
    }).catch(() => null),
  ]);

  // En-tête officiel avec logo Connecteo
  doc.setFillColor(13, 58, 70);
  doc.rect(0, 0, pageW, 34, 'F');

  if (logoPng) {
    const targetH = 16;
    const targetW = (logoPng.width / logoPng.height) * targetH;
    doc.addImage(logoPng.dataUrl, 'PNG', 14, 9, targetW, targetH);
  } else {
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text('CONNECTEO LEARNING', 14, 21);
  }

  doc.setTextColor(180, 238, 235);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('FEUILLE D’ÉMARGEMENT & ATTESTATION DE PRÉSENCE', pageW - 14, 15, {
    align: 'right',
  });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Éditée le ${new Date().toLocaleDateString('fr-FR')} · Réf. ${verificationCode}`, pageW - 14, 23, {
    align: 'right',
  });

  // Fiche apprenant
  doc.setFillColor(246, 249, 250);
  doc.setDrawColor(218, 230, 232);
  doc.roundedRect(14, 42, pageW - 28, 38, 2, 2, 'FD');

  doc.setTextColor(9, 100, 117);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('IDENTIFICATION DU PARTICIPANT', 19, 50);

  doc.setTextColor(23, 43, 54);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Nom complet : ${params.learnerName} (@${params.username})`, 19, 58);
  doc.text(
    `Type : ${params.userType === 'externe' ? 'Externe' : 'Interne'} · ${
      params.userType === 'externe'
        ? `Société : ${params.companyName || 'Non renseignée'}`
        : `BU : ${params.bu || 'Connecteo'}`
    }`,
    19,
    64.5
  );
  doc.text(
    `Matricule : ${params.matricule || '—'} · Fonction : ${params.fonction || '—'}`,
    19,
    71
  );
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Temps d'occupation total mesuré sur la plateforme : ${formatDurationSeconds(
      params.totalPlatformSeconds
    )}${params.accessWindowLabel ? ` · Accès : ${params.accessWindowLabel}` : ''}`,
    19,
    77
  );

  // Tableau des formations suivies / validées
  let y = 92;
  doc.setTextColor(9, 100, 117);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('RELEVÉ DE PRÉSENCE & RÉALISATIONS PÉDAGOGIQUES', 14, y);
  y += 6;

  // En-tête tableau
  doc.setFillColor(9, 100, 117);
  doc.rect(14, y, pageW - 28, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text('Formation', 17, y + 5.5);
  doc.text('Durée', 102, y + 5.5);
  doc.text('Statut', 124, y + 5.5);
  doc.text('Score', 152, y + 5.5);
  doc.text('Date validation', 170, y + 5.5);
  y += 8;

  const displayRows = params.rows.slice(0, 18);
  doc.setFont('helvetica', 'normal');
  if (displayRows.length === 0) {
    doc.setTextColor(113, 129, 138);
    doc.text('Aucune session assignée ou suivie enregistrée à ce jour.', 17, y + 7);
    y += 14;
  } else {
    displayRows.forEach((row, idx) => {
      if (y > pageH - 65) return;
      if (idx % 2 === 0) {
        doc.setFillColor(249, 252, 252);
        doc.rect(14, y, pageW - 28, 8, 'F');
      }
      doc.setDrawColor(232, 239, 241);
      doc.line(14, y + 8, pageW - 14, y + 8);

      doc.setTextColor(23, 43, 54);
      doc.setFontSize(8.5);
      doc.text(row.courseTitle.slice(0, 44), 17, y + 5.5);
      doc.text((row.duree || '—').slice(0, 12), 102, y + 5.5);
      doc.text(row.statusLabel.slice(0, 14), 124, y + 5.5);
      doc.text(typeof row.score === 'number' ? `${row.score}%` : '—', 152, y + 5.5);
      doc.text(
        row.completedAt ? new Date(row.completedAt).toLocaleDateString('fr-FR') : '—',
        170,
        y + 5.5
      );
      y += 8;
    });
  }

  // Bloc signatures & cachet QR en bas
  const sigY = Math.max(y + 16, pageH - 58);
  doc.setDrawColor(200, 216, 220);
  doc.roundedRect(14, sigY, 78, 34, 2, 2);
  doc.roundedRect(98, sigY, 74, 34, 2, 2);

  doc.setTextColor(9, 100, 117);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Signature / Validation Connecteo Learning', 18, sigY + 7);
  doc.text('Attestation numérique certifiée', 102, sigY + 7);

  doc.setTextColor(93, 108, 113);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Direction Formation & Talents', 18, sigY + 14);
  doc.text('Document généré automatiquement', 18, sigY + 28);

  doc.text(`Réf : ${verificationCode}`, 102, sigY + 14);
  doc.text(`Date : ${new Date().toLocaleDateString('fr-FR')}`, 102, sigY + 21);

  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', pageW - 34, sigY + 2, 22, 22);
    doc.setFontSize(6.5);
    doc.text('Vérif. QR', pageW - 23, sigY + 28, { align: 'center' });
  }

  const safeUser = (params.username || 'apprenant').replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`Emargement_Connecteo_${safeUser}.pdf`);
}
