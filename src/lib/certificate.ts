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

  // Fond blanc épuré
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Bordure Connecteo double
  ctx.strokeStyle = '#096475';
  ctx.lineWidth = 12;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);

  ctx.strokeStyle = '#00afa9';
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);

  // Bandeau supérieur sobre
  ctx.fillStyle = '#edf7f6';
  ctx.fillRect(50, 50, canvas.width - 100, 120);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#096475';
  ctx.font = 'bold 20px Mada, sans-serif';
  ctx.fillText('CONNECTEO FORMATION', canvas.width / 2, 102);

  ctx.fillStyle = '#00afa9';
  ctx.font = 'bold 14px Mada, sans-serif';
  ctx.fillText('ATTESTATION DE RÉUSSITE PÉDAGOGIQUE', canvas.width / 2, 134);

  // Titre principal
  ctx.fillStyle = '#096475';
  ctx.font = '900 44px Mada, sans-serif';
  ctx.fillText('CERTIFICAT DE FORMATION', canvas.width / 2, 255);

  ctx.fillStyle = '#68767a';
  ctx.font = '500 22px Mada, sans-serif';
  ctx.fillText('Décerné à', canvas.width / 2, 320);

  // Nom de l'apprenant
  ctx.fillStyle = '#00afa9';
  ctx.font = '900 42px Mada, sans-serif';
  ctx.fillText(params.learnerName || 'Collaborateur', canvas.width / 2, 382);

  // Ligne de séparation
  ctx.strokeStyle = '#dce7e9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(320, 415);
  ctx.lineTo(880, 415);
  ctx.stroke();

  // Détails du cours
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

  // Date & Signature
  const dateObj = params.completedAt ? new Date(params.completedAt) : new Date();
  const dateText = Number.isNaN(dateObj.getTime())
    ? new Date().toLocaleDateString('fr-FR')
    : dateObj.toLocaleDateString('fr-FR');

  ctx.fillStyle = '#68767a';
  ctx.font = '500 18px Mada, sans-serif';
  ctx.fillText(`Délivré le ${dateText}`, canvas.width / 2, 665);

  ctx.fillStyle = '#096475';
  ctx.font = 'bold 16px Mada, sans-serif';
  ctx.fillText('Direction Formation · Connecteo', canvas.width / 2, 735);

  const link = document.createElement('a');
  const safeTitle = params.courseTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
  link.download = `Certificat_${safeTitle}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
