import React, { useState } from 'react';
import { X, Check, Mail, UserCheck, Bell, Send, RotateCcw, AlertTriangle } from 'lucide-react';
import type { CourseReassignmentRecord, EnrollmentRequest, Profile, UserRole } from '../types';
import {
  buildOutlook365ComposeHref,
  getNotificationLogs,
  normalizeCourseNotificationSettings,
  parseEmailList,
} from '../lib/managerWorkflow';

interface NotificationPanelProps {
  open: boolean;
  loading: boolean;
  requests: EnrollmentRequest[];
  reassignments?: CourseReassignmentRecord[];
  currentUserRole?: UserRole;
  profiles?: Profile[];
  onClose: () => void;
  onAction: (request: EnrollmentRequest, action: 'accept' | 'refuse') => Promise<void>;
  onReassignCourse?: (record: CourseReassignmentRecord) => Promise<void>;
}

export const NotificationPanel: React.FC<NotificationPanelProps> = ({
  open,
  loading,
  requests,
  reassignments = [],
  currentUserRole = 'admin',
  profiles = [],
  onClose,
  onAction,
  onReassignCourse,
}) => {
  const [reassigningKey, setReassigningKey] = useState<string | null>(null);

  if (!open) return null;

  const logs = getNotificationLogs().slice(0, 6);
  const isManager = currentUserRole === 'manager';
  const pendingReassignments = isManager
    ? []
    : reassignments.filter((r) => r.status === 'reassignment_required');
  const totalBadge = requests.length + pendingReassignments.length;

  const buildRequestMailto = (req: EnrollmentRequest) => {
    const prof = req.profiles || {};
    const course = req.courses || {};
    const settings = normalizeCourseNotificationSettings(course.notification_settings);
    const managerPending = req.manager_status === 'pending';

    const recipients = new Set<string>();
    if (managerPending) {
      const mgr = profiles.find(
        (p) =>
          (req.manager_id && p.id === req.manager_id) ||
          (req.manager_username && p.username === req.manager_username)
      );
      if (mgr?.email && mgr.email.includes('@')) recipients.add(mgr.email);
    } else {
      profiles
        .filter((p) => {
          const r = (p.role || '').toLowerCase();
          return r === 'formateur' || r === 'admin';
        })
        .forEach((p) => {
          if (p.email && p.email.includes('@')) recipients.add(p.email);
        });
    }
    parseEmailList(settings.extraEmails).forEach((e) => recipients.add(e));

    const stageLabel = managerPending
      ? 'Étape 1 : Validation Manager attendue'
      : 'Étape 2 : Validation Formateur attendue';

    return buildOutlook365ComposeHref({
      recipients: Array.from(recipients),
      subject: `[Connecteo Learning] ${stageLabel} · ${course.title || 'Formation'}`,
      body: [
        'Bonjour,',
        '',
        `Relance / notification pour la demande d'inscription :`,
        `- Apprenant : ${prof.full_name || 'Apprenant'}${prof.bu ? ` (${prof.bu})` : ''}`,
        `- Formation : ${course.title || 'Formation'}`,
        req.manager_name ? `- Manager direct : ${req.manager_name}` : '',
        req.reason ? `- Motif : "${req.reason}"` : '',
        '',
        'Merci de valider ou refuser cette demande depuis Connecteo Learning.',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  };

  const buildReassignMailto = (rec: CourseReassignmentRecord) => {
    const learnerProf = profiles.find(
      (p) => p.id === rec.userId || (rec.username && p.username === rec.username)
    );
    const email =
      rec.learnerEmail ||
      learnerProf?.email ||
      (rec.username && rec.username.includes('@') ? rec.username : '');
    return buildOutlook365ComposeHref({
      recipients: email ? [email] : [],
      subject: `[Connecteo Learning] Réaffectation de votre formation : ${rec.courseTitle}`,
      body: [
        `Bonjour ${rec.learnerName},`,
        '',
        `Suite à vos ${rec.attemptsFailed}/${rec.maxAttempts} tentatives sur le module "${rec.courseTitle}" (dernier score : ${rec.lastScore ?? 0}%, seuil requis : ${rec.passingScore}%), votre formateur va procéder à la réaffectation de votre parcours.`,
        '',
        'Vous disposerez ensuite de 2 nouvelles tentatives pour valider votre attestation.',
        '',
        'Cordialement,',
        'L’équipe Connecteo Learning',
      ].join('\n'),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0d272c]/40 backdrop-blur-[2px]">
      <div className="w-full max-w-md bg-white h-full border-l border-[#dce7e9] flex flex-col shadow-xl">
        <div className="px-6 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb]">
          <div>
            <h3 className="text-base font-bold text-[#096475]">
              Notifications &amp; validations
            </h3>
            <p className="text-xs text-[#6f7d81] tabular-nums">
              {totalBadge} action(s) en attente ·{' '}
              {isManager
                ? 'Validation Manager (Étape 1)'
                : `${requests.length} inscription(s) · ${pendingReassignments.length} réaffectation(s)`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le panneau"
            className="h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!isManager && pendingReassignments.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#b81d24]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Réaffectations requises (2/2 échecs · {pendingReassignments.length})</span>
              </div>

              {pendingReassignments.map((rec) => {
                const isBusy = reassigningKey === rec.key;
                return (
                  <div
                    key={rec.key}
                    className="p-4 rounded-xl border border-[#f4c6c8] bg-[#fff8f8] space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#fdecec] text-[#b81d24] text-[10px] font-extrabold">
                            Réaffectation requise · {rec.attemptsFailed}/{rec.maxAttempts} échecs
                          </span>
                          {rec.reassignmentCount > 0 && (
                            <span className="px-2 py-0.5 rounded bg-[#fff2e2] text-[#9b5b10] text-[10px] font-bold">
                              Déjà réaffecté {rec.reassignmentCount}×
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-bold text-[#172b36] mt-1.5">
                          {rec.courseTitle}
                        </h4>
                        <p className="text-xs text-[#5d6c71] mt-0.5">
                          {rec.learnerName}
                          {rec.learnerBu ? ` · ${rec.learnerBu}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="text-[11px] text-[#7c2328] bg-white border border-[#f2d0cd] rounded-lg px-3 py-2 tabular-nums">
                      Dernier score : <strong>{rec.lastScore ?? 0}%</strong> (seuil :{' '}
                      <strong>{rec.passingScore}%</strong>). Le cours est verrouillé jusqu&apos;à
                      réaffectation formateur.
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onReassignCourse && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setReassigningKey(rec.key);
                            try {
                              await onReassignCourse(rec);
                            } finally {
                              setReassigningKey(null);
                            }
                          }}
                          className="flex-1 min-w-[160px] h-9 px-3 rounded-lg bg-[#00afa9] hover:bg-[#096475] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            {isBusy ? 'Réaffectation...' : 'Réaffecter le cours (2 essais)'}
                          </span>
                        </button>
                      )}
                      <a
                        href={buildReassignMailto(rec)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Prévenir l'apprenant via Outlook 365"
                        className="h-9 px-2.5 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d7f1ee] text-[#087c78] text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Outlook 365</span>
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-3">
            {pendingReassignments.length > 0 && (
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#71818a]">
                Demandes d&apos;inscription ({requests.length})
              </div>
            )}

            {loading ? (
              <p className="text-sm text-[#6f7d81] text-center py-8">
                Chargement des demandes...
              </p>
            ) : requests.length === 0 ? (
              <p className="text-sm text-[#6f7d81] text-center py-8">
                {isManager
                  ? 'Aucune demande de votre équipe en attente de validation.'
                  : "Aucune demande d'inscription en attente."}
              </p>
            ) : (
              requests.map((req) => {
                const prof = req.profiles || {};
                const course = req.courses || {};
                const settings = normalizeCourseNotificationSettings(
                  course.notification_settings
                );
                const managerDone =
                  req.manager_status === 'approved' || req.manager_status === 'skipped';
                const waitingForManager = req.manager_status === 'pending';

                const acceptLabel = isManager
                  ? settings.requireTrainerValidation
                    ? 'Valider (transmettre au Formateur)'
                    : 'Valider définitivement'
                  : waitingForManager
                  ? 'Valider & inscrire (Admin/Formateur)'
                  : 'Valider & inscrire';

                const mailtoHref = buildRequestMailto(req);

                return (
                  <div
                    key={req.id}
                    className="p-4 rounded-xl border border-[#dce7e9] bg-[#fbfdfd] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-[#096475]">
                          {course.title || 'Cours inconnu'}
                        </h4>
                        <p className="text-xs text-[#6f7d81] mt-1">
                          {prof.full_name || 'Apprenant inconnu'}
                          {prof.matricule ? ` · Matricule ${prof.matricule}` : ''}
                          {prof.bu ? ` · ${prof.bu}` : ''}
                          {prof.fonction ? ` · ${prof.fonction}` : ''}
                        </p>
                      </div>
                    </div>

                    {/* Étape du workflow Manager -> Formateur */}
                    <div className="p-2.5 rounded-lg bg-white border border-[#e5ecee] text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#172b36] inline-flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5 text-[#087c78]" />
                          <span>
                            {req.manager_name
                              ? `Manager : ${req.manager_name}`
                              : 'Aucun manager direct assigné'}
                          </span>
                        </span>
                        <span
                          className={`font-bold ${
                            waitingForManager ? 'text-[#bc7545]' : 'text-[#26845c]'
                          }`}
                        >
                          {req.manager_status === 'approved'
                            ? 'Validé Manager'
                            : req.manager_status === 'skipped'
                            ? 'Étape directe'
                            : 'Attente Manager'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[#6f7d81]">
                        <span>Validation Formateur :</span>
                        <span className="font-semibold text-[#096475]">
                          {managerDone
                            ? 'Prêt pour validation finale'
                            : 'Après accord manager'}
                        </span>
                      </div>
                      {req.notification_channel && (
                        <div className="text-[10px] text-[#71818a]">
                          Canaux : {req.notification_channel}
                        </div>
                      )}
                    </div>

                    {req.reason && (
                      <p className="text-sm text-[#243238] bg-white border border-[#e5eeee] rounded-lg px-3 py-2 italic">
                        &ldquo;{req.reason}&rdquo;
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onAction(req, 'accept')}
                        className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{acceptLabel}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAction(req, 'refuse')}
                        className="h-9 px-3 rounded-lg border border-[#e3b8b4] bg-white hover:bg-[#fdf2f2] text-[#c0392b] text-xs font-bold transition-colors cursor-pointer"
                      >
                        Refuser
                      </button>
                      {settings.notifyByEmail && (
                        <a
                          href={mailtoHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Ouvrir Outlook 365 Web pour notifier"
                          className="h-9 px-2.5 rounded-lg border border-[#d6ecea] bg-[#e8f8f6] hover:bg-[#d7f1ee] text-[#087c78] text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Outlook 365</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Historique des notifications déclenchées */}
          {logs.length > 0 && (
            <div className="pt-4 border-t border-[#e5eeee] space-y-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#71818a]">
                <Bell className="w-3.5 h-3.5 text-[#087c78]" />
                <span>Journal récent des notifications</span>
              </div>
              <div className="space-y-2">
                {logs.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-lg border border-[#e5ecee] bg-[#f8fbfb] text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#172b36] truncate">
                        {item.learnerName} · {item.courseTitle}
                      </span>
                      <span className="text-[10px] font-mono-tabular text-[#71818a] shrink-0">
                        {new Date(item.createdAt).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    {item.stage === 'reassignment_required' && (
                      <div className="text-[10px] font-bold text-[#b81d24]">
                        Réaffectation requise (2/2 échecs)
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[#5d6c71]">
                      <span>
                        {item.channels.join(' · ') || 'Plateforme'}
                        {item.recipients.length > 0
                          ? ` (${item.recipients.join(', ')})`
                          : ''}
                      </span>
                      {(item.outlookWebHref || item.mailtoHref) && (
                        <a
                          href={item.outlookWebHref || item.mailtoHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#087c78] font-bold hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          <Send className="w-3 h-3" />
                          <span>Outlook 365</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

