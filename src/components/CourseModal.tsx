import React, { useEffect, useState } from 'react';
import {
  X,
  Upload,
  Download,
  Plus,
  Trash2,
  FileCode2,
  Layers,
  Presentation,
  RefreshCw,
  Palette,
  ChevronDown,
  ChevronUp,
  Video,
  Bell,
  Mail,
  Tag,
} from 'lucide-react';
import type {
  Course,
  CourseBrandMode,
  CourseModule,
  CourseNotificationSettings,
  CourseTheme,
  CourseType,
  InteractiveFormat,
  QuizQuestion,
  VisibilityMode,
  CourseQuizSettings,
} from '../types';
import {
  generateSampleHtmlCourse,
  parseCourseFromHtml,
  type ParsedHtmlCourse,
} from '../lib/htmlCourseParser';
import {
  buildInteractiveCourseHtml,
  generateQuizProposals,
  parsePresentationOrPdf,
  type ExtractedSlide,
} from '../lib/documentToInteractiveCourse';
import { saveCourseResilient } from '../lib/supabase';
import { addCustomTheme, getAvailableThemes } from '../lib/customThemes';
import {
  DEFAULT_COURSE_NOTIFICATION_SETTINGS,
  normalizeCourseNotificationSettings,
} from '../lib/managerWorkflow';
import { DEFAULT_QUIZ_SETTINGS, normalizeQuizSettings } from '../lib/lmsEnhancements';

interface CourseModalProps {
  open: boolean;
  editingCourse: Course | null;
  existingCourses?: Course[];
  createdByName: string;
  onClose: () => void;
  onSaved: (savedCourse: Course | null, action: 'save' | 'save_quit' | 'publish' | 'publish_assign') => Promise<void>;
}

const VISIBILITY_LABELS: Record<VisibilityMode, string> = {
  assigned_only: 'Affectation uniquement',
  auto_enrollment_with_validation: 'Auto-inscription avec validation',
  unlock_by_progression: 'Déblocage par progression',
  mandatory: 'Obligatoire avec date limite',
};

export const CourseModal: React.FC<CourseModalProps> = ({
  open,
  editingCourse,
  existingCourses = [],
  createdByName,
  onClose,
  onSaved,
}) => {
  const [mode, setMode] = useState<'manual' | 'html' | 'doc'>('manual');
  const [editId, setEditId] = useState<number | null>(null);

  // Metadata fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [theme, setTheme] = useState<CourseTheme>('Management');
  const [availableThemes, setAvailableThemes] = useState<string[]>(() =>
    getAvailableThemes(existingCourses)
  );
  const [addingTheme, setAddingTheme] = useState(false);
  const [newThemeInput, setNewThemeInput] = useState('');
  const [niveau, setNiveau] = useState<number>(1);
  const [duree, setDuree] = useState('');
  const [type, setType] = useState<CourseType>('obligatoire');
  const [autoInscription, setAutoInscription] = useState(true);
  const [color, setColor] = useState('#00afa9');
  const [syllabusText, setSyllabusText] = useState('');
  const [visibilityMode, setVisibilityMode] = useState<VisibilityMode>(
    'auto_enrollment_with_validation'
  );
  const [availabilityDate, setAvailabilityDate] = useState('');
  const [deadline, setDeadline] = useState('');
  const [prerequisiteCourseId, setPrerequisiteCourseId] = useState<string>('');
  const [notifSettings, setNotifSettings] = useState<CourseNotificationSettings>(
    DEFAULT_COURSE_NOTIFICATION_SETTINGS
  );
  const [quizSettings, setQuizSettings] = useState<CourseQuizSettings>(
    DEFAULT_QUIZ_SETTINGS
  );

  // Manual modules
  const [modules, setModules] = useState<CourseModule[]>([]);

  // HTML import state
  const [htmlContent, setHtmlContent] = useState<string | null>(null);
  const [htmlFileName, setHtmlFileName] = useState<string>('');
  const [parsedPreview, setParsedPreview] = useState<ParsedHtmlCourse | null>(null);
  const [allowOverride, setAllowOverride] = useState(false);

  // PPT / PDF import & conversion state
  const [docFileName, setDocFileName] = useState('');
  const [docParsing, setDocParsing] = useState(false);
  const [docFormat, setDocFormat] = useState<InteractiveFormat>('slides');
  const [docBrandMode, setDocBrandMode] = useState<CourseBrandMode>('original');
  const [docIncludeLogos, setDocIncludeLogos] = useState(true);
  const [docBrandColors, setDocBrandColors] = useState<{
    primary: string;
    secondary: string;
  }>({ primary: '#00afa9', secondary: '#096475' });
  const [docLogos, setDocLogos] = useState<string[]>([]);
  const [docTotalWords, setDocTotalWords] = useState(0);
  const [docTotalVideos, setDocTotalVideos] = useState(0);
  const [docVideoWarnings, setDocVideoWarnings] = useState<string[]>([]);
  const [expandedDocSlideIdx, setExpandedDocSlideIdx] = useState<number | null>(null);
  const [docSlides, setDocSlides] = useState<ExtractedSlide[]>([]);
  const [docQuizProposals, setDocQuizProposals] = useState<
    Array<QuizQuestion & { enabled: boolean }>
  >([]);

  // Feedback
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setInfoMsg('');
    setAllowOverride(false);
    setDocFileName('');
    setDocParsing(false);
    setDocSlides([]);
    setDocQuizProposals([]);
    setDocFormat('slides');
    setDocBrandMode('original');
    setDocIncludeLogos(true);
    setDocBrandColors({ primary: '#00afa9', secondary: '#096475' });
    setDocLogos([]);
    setDocTotalWords(0);
    setDocTotalVideos(0);
    setDocVideoWarnings([]);
    setExpandedDocSlideIdx(null);

    setAvailableThemes(getAvailableThemes(existingCourses));
    setAddingTheme(false);
    setNewThemeInput('');

    if (editingCourse) {
      setEditId(editingCourse.id);
      setTitle(editingCourse.title || '');
      setDescription(editingCourse.description || '');
      const initialTheme = (editingCourse.theme || 'Management').trim();
      setTheme(initialTheme);
      if (initialTheme) {
        const res = addCustomTheme(initialTheme);
        setAvailableThemes(getAvailableThemes(existingCourses, res.themes));
      }
      setNiveau(editingCourse.niveau || 1);
      setDuree(editingCourse.duree || '');
      setType(editingCourse.type || 'obligatoire');
      setAutoInscription(
        editingCourse.auto_inscription !== undefined
          ? Boolean(editingCourse.auto_inscription)
          : Boolean(editingCourse.autoInscription)
      );
      setColor(editingCourse.color || '#00afa9');
      setSyllabusText(
        Array.isArray(editingCourse.syllabus) ? editingCourse.syllabus.join('\n') : ''
      );
      setVisibilityMode(editingCourse.visibility_mode || 'assigned_only');
      setAvailabilityDate(
        editingCourse.availability_date ? editingCourse.availability_date.slice(0, 10) : ''
      );
      setDeadline(editingCourse.deadline ? editingCourse.deadline.slice(0, 10) : '');
      setPrerequisiteCourseId(
        editingCourse.prerequisite_course_id
          ? String(editingCourse.prerequisite_course_id)
          : ''
      );
      setNotifSettings(
        normalizeCourseNotificationSettings(editingCourse.notification_settings)
      );
      setQuizSettings(normalizeQuizSettings(editingCourse.quiz_settings));
      setModules(
        editingCourse.modules ? JSON.parse(JSON.stringify(editingCourse.modules)) : []
      );
      setHtmlContent(editingCourse.html_content || null);
      setHtmlFileName(editingCourse.html_content ? 'Fichier HTML existant en base' : '');

      if (editingCourse.html_content && (!editingCourse.modules || editingCourse.modules.length === 0)) {
        setMode('html');
        setParsedPreview(parseCourseFromHtml(editingCourse.html_content, `${editingCourse.title}.html`));
      } else {
        setMode('manual');
        setParsedPreview(null);
      }
    } else {
      setEditId(null);
      setTitle('');
      setDescription('');
      setTheme('Management');
      setNiveau(1);
      setDuree('');
      setType('obligatoire');
      setAutoInscription(true);
      setColor('#00afa9');
      setSyllabusText('');
      setVisibilityMode('auto_enrollment_with_validation');
      setAvailabilityDate('');
      setDeadline('');
      setPrerequisiteCourseId('');
      setNotifSettings(DEFAULT_COURSE_NOTIFICATION_SETTINGS);
      setQuizSettings(DEFAULT_QUIZ_SETTINGS);
      setModules([]);
      setHtmlContent(null);
      setHtmlFileName('');
      setParsedPreview(null);
      setMode('manual');
    }
  }, [open, editingCourse, existingCourses]);

  if (!open) return null;

  const handleAddTheme = () => {
    const trimmed = newThemeInput.trim();
    if (!trimmed) return;
    const { added, themes } = addCustomTheme(trimmed);
    const merged = getAvailableThemes(existingCourses, themes);
    setAvailableThemes(merged);
    if (added) {
      setTheme(added);
    }
    setNewThemeInput('');
    setAddingTheme(false);
    setInfoMsg(`Thématique "${added || trimmed}" ajoutée et sélectionnée.`);
  };

  const handleHtmlFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    try {
      const content = await file.text();
      const parsed = parseCourseFromHtml(content, file.name);
      setHtmlContent(content);
      setHtmlFileName(file.name);
      setParsedPreview(parsed);

      // Auto-remplit tous les champs sans obliger l'utilisateur à les saisir
      setTitle(parsed.title);
      setDescription(parsed.description);
      if (parsed.theme) {
        const res = addCustomTheme(parsed.theme);
        setAvailableThemes(getAvailableThemes(existingCourses, res.themes));
        setTheme(res.added || parsed.theme);
      }
      setNiveau(parsed.niveau);
      setDuree(parsed.duree);
      setType(parsed.type);
      setVisibilityMode(parsed.visibility_mode);
      setAutoInscription(parsed.auto_inscription);
      setColor(parsed.color);
      setSyllabusText(parsed.syllabus.join('\n'));
      setAvailabilityDate(parsed.availability_date || '');
      setInfoMsg(`Métadonnées extraites automatiquement depuis "${file.name}".`);
    } catch {
      setErrorMsg('Impossible de lire ce fichier HTML.');
    }
  };

  const handleDownloadSampleHtml = () => {
    const sample = generateSampleHtmlCourse();
    const blob = new Blob([sample], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modele-cours-connecteo.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDocFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setInfoMsg('');
    setDocParsing(true);
    try {
      const extracted = await parsePresentationOrPdf(file);
      setDocFileName(extracted.fileName);
      setDocSlides(extracted.slides);
      setDocTotalWords(extracted.totalWords);
      setDocTotalVideos(extracted.totalVideos);
      setDocVideoWarnings(extracted.videoWarnings || []);
      setDocBrandColors({
        primary: extracted.detectedBrandColor,
        secondary: extracted.detectedSecondaryColor,
      });
      setDocLogos(extracted.detectedLogos);
      setExpandedDocSlideIdx(0);
      setDocQuizProposals(
        extracted.proposedQuiz.map((q) => ({ ...q, enabled: true }))
      );

      setTitle(extracted.suggestedTitle);
      setDescription(extracted.suggestedDescription);
      setTheme(extracted.suggestedTheme);
      setDuree(extracted.suggestedDuree);
      setSyllabusText(extracted.suggestedSyllabus.join('\n'));
      setColor(
        docBrandMode === 'original' ? extracted.detectedBrandColor : '#00afa9'
      );

      setInfoMsg(
        `Document "${extracted.fileName}" converti intégralement : ${extracted.slides.length} page(s), ${extracted.totalWords} mot(s) extraits${
          extracted.totalVideos > 0 ? `, ${extracted.totalVideos} vidéo(s) intégrée(s)` : ''
        } et ${extracted.proposedQuiz.length} question(s) de quiz proposées.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de convertir ce fichier PPT ou PDF.'
      );
    } finally {
      setDocParsing(false);
    }
  };

  const handleRegenerateDocQuiz = () => {
    if (docSlides.length === 0) return;
    const regenerated = generateQuizProposals(docSlides, title || docFileName);
    setDocQuizProposals(regenerated.map((q) => ({ ...q, enabled: true })));
  };

  const handleAddDocQuizQuestion = () => {
    setDocQuizProposals((prev) => [
      ...prev,
      {
        type: 'qcm_single',
        question: 'Nouvelle question de validation',
        options: ['Bonne réponse', 'Autre proposition'],
        correct: 0,
        enabled: true,
      },
    ]);
  };

  // Modules manipulation helpers
  const addSection = () =>
    setModules((prev) => [...prev, { type: 'section', title: '', content: '' }]);
  const addVideo = () =>
    setModules((prev) => [...prev, { type: 'video', url: '' }]);
  const addQuiz = () =>
    setModules((prev) => [...prev, { type: 'quiz', questions: [] }]);

  const removeModule = (idx: number) =>
    setModules((prev) => prev.filter((_, i) => i !== idx));

  const updateModule = (idx: number, patch: Partial<CourseModule>) =>
    setModules((prev) => prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)));

  const addQuestion = (mIdx: number) => {
    const nextQ: QuizQuestion = {
      type: 'qcm_single',
      question: '',
      options: ['', ''],
      correct: 0,
    };
    setModules((prev) =>
      prev.map((m, i) =>
        i === mIdx ? { ...m, questions: [...(m.questions || []), nextQ] } : m
      )
    );
  };

  const updateQuestion = (mIdx: number, qIdx: number, patch: Partial<QuizQuestion>) => {
    setModules((prev) =>
      prev.map((m, i) => {
        if (i !== mIdx) return m;
        const questions = (m.questions || []).map((q, j) =>
          j === qIdx ? { ...q, ...patch } : q
        );
        return { ...m, questions };
      })
    );
  };

  const removeQuestion = (mIdx: number, qIdx: number) => {
    setModules((prev) =>
      prev.map((m, i) =>
        i === mIdx
          ? { ...m, questions: (m.questions || []).filter((_, j) => j !== qIdx) }
          : m
      )
    );
  };

  const handleSave = async (
    action: 'save' | 'save_quit' | 'publish' | 'publish_assign'
  ) => {
    setErrorMsg('');
    setInfoMsg('');

    if (mode === 'html' && !htmlContent) {
      setErrorMsg('Veuillez sélectionner un fichier HTML pour créer le cours.');
      return;
    }

    if (mode === 'doc' && docSlides.length === 0) {
      setErrorMsg('Veuillez importer un fichier PPT, PPTX ou PDF à convertir.');
      return;
    }

    const finalTitle = title.trim();
    const finalDescription = description.trim();
    const finalDuree = duree.trim();

    if (mode === 'manual' && (!finalTitle || !finalDescription || !finalDuree)) {
      setErrorMsg('Veuillez renseigner le titre, la description et la durée du cours.');
      return;
    }

    let generatedDocHtml: string | null = null;
    if (mode === 'doc') {
      const activeQuiz: QuizQuestion[] = docQuizProposals
        .filter((q) => q.enabled && q.question.trim())
        .map(({ type: qType, question, options, correct }) => ({
          type: qType,
          question: question.trim(),
          options: options.map((o) => o.trim()).filter(Boolean),
          correct,
        }));

      generatedDocHtml = buildInteractiveCourseHtml({
        title: finalTitle || 'Formation interactive Connecteo',
        description: finalDescription || 'Parcours interactif converti avec quiz de validation.',
        theme,
        niveau: Number(niveau) || 1,
        duree: finalDuree || '30 min',
        accentColor:
          docBrandMode === 'original' ? docBrandColors.primary : color,
        format: docFormat,
        brandMode: docBrandMode,
        brandSecondaryColor: docBrandColors.secondary,
        logos: docLogos,
        includeLogos: docIncludeLogos,
        slides: docSlides,
        quiz: activeQuiz,
      });
    }

    setSaving(true);
    const status = action === 'save' || action === 'save_quit' ? 'draft' : 'published';

    const payload: Record<string, unknown> = {
      title: finalTitle || 'Module interactif Connecteo',
      description: finalDescription || 'Module interactif Connecteo',
      theme,
      niveau: Number(niveau) || 1,
      duree: finalDuree || '30 min',
      type,
      auto_inscription: autoInscription,
      color,
      syllabus: syllabusText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      modules: mode === 'html' || mode === 'doc' ? [] : modules,
      status,
      visibility_mode: visibilityMode,
      availability_date: availabilityDate || null,
      deadline: visibilityMode === 'mandatory' && deadline ? deadline : null,
      prerequisite_course_id:
        visibilityMode === 'unlock_by_progression' && prerequisiteCourseId
          ? Number(prerequisiteCourseId)
          : null,
      notification_settings:
        visibilityMode === 'auto_enrollment_with_validation'
          ? normalizeCourseNotificationSettings(notifSettings)
          : null,
      quiz_settings: normalizeQuizSettings(quizSettings),
    };

    if (mode === 'doc' && generatedDocHtml) {
      payload.html_content = generatedDocHtml;
    } else if (mode === 'html' && htmlContent) {
      payload.html_content = htmlContent;
    } else if (mode === 'manual' && !htmlContent) {
      payload.html_content = null;
    }

    if (!editId) {
      payload.assigned = false;
      payload.created_by = createdByName || 'Admin';
    }

    const { data, error } = await saveCourseResilient(payload, editId);
    setSaving(false);

    if (error) {
      const heavyHint =
        mode === 'doc' && docTotalVideos > 0
          ? ' (Si votre présentation contient une vidéo très volumineuse, essayez de la compresser ou de la lier via une URL YouTube/Vimeo).'
          : '';
      setErrorMsg(`Erreur lors de l'enregistrement : ${error}${heavyHint}`);
      return;
    }

    if (action === 'save' && data?.id) {
      setEditId(data.id);
      setInfoMsg(`Brouillon enregistré à ${new Date().toLocaleTimeString('fr-FR')}.`);
    }

    await onSaved(data, action);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d272c]/50 backdrop-blur-[3px] p-4">
      <div className="w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl border border-[#dce7e9] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e5eeee] flex items-center justify-between bg-[#f8fbfb]">
          <div>
            <h3 className="text-lg font-bold text-[#096475]">
              {editId ? `Modifier le cours : ${title || 'Sans titre'}` : 'Nouveau cours'}
            </h3>
            <p className="text-xs text-[#6f7d81]">
              Création manuelle, import HTML autonome ou conversion interactive PPT / PDF avec quiz.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="h-9 w-9 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-[#46575c] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-6 pt-4 pb-2 border-b border-[#edf3f4] bg-white">
          <div className="inline-flex flex-wrap p-1 rounded-lg bg-[#eef4f5] border border-[#dce7e9] gap-1">
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`px-4 py-2 rounded-md text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'manual'
                  ? 'bg-white text-[#096475] shadow-xs'
                  : 'text-[#66757a] hover:text-[#243238]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Création manuelle</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('doc')}
              className={`px-4 py-2 rounded-md text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'doc'
                  ? 'bg-white text-[#096475] shadow-xs'
                  : 'text-[#66757a] hover:text-[#243238]'
              }`}
            >
              <Presentation className="w-3.5 h-3.5" />
              <span>Import PPT / PDF interactif</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('html')}
              className={`px-4 py-2 rounded-md text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'html'
                  ? 'bg-white text-[#096475] shadow-xs'
                  : 'text-[#66757a] hover:text-[#243238]'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Import cours HTML</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-[#fdf2f2] border border-[#f5c6cb] text-sm font-semibold text-[#c0392b]">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="p-3.5 rounded-lg bg-[#edf8f7] border border-[#bce5e2] text-sm font-semibold text-[#096475]">
              {infoMsg}
            </div>
          )}

          {/* MODE IMPORT PPT / PDF INTERACTIF */}
          {mode === 'doc' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-dashed border-[#00afa9] bg-[#f6fbfb] p-6 space-y-4">
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-[#096475]">
                    Convertir un support PowerPoint (.pptx, .ppt) ou PDF en cours interactif complet
                  </h4>
                  <p className="text-xs text-[#5d6c71]">
                    Chaque page, chaque mot et chaque vidéo intégrée ou liée sont repris dans le cours HTML interactif (100% sélectionnable et lisible sur la plateforme), avec choix de conserver la charte graphique et les logos du support ou d&apos;appliquer la charte Connecteo.
                  </p>
                </div>

                <label className="flex items-center justify-center gap-2.5 h-12 px-4 rounded-lg border border-[#cfe0e2] bg-white hover:border-[#00afa9] text-sm font-semibold text-[#096475] cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" />
                  <span>
                    {docParsing
                      ? 'Extraction intégrale des pages, textes, vidéos, couleurs et logos...'
                      : docFileName
                      ? `Support converti : ${docFileName} (${docSlides.length} page(s) · ${docTotalWords} mots${
                          docTotalVideos > 0 ? ` · ${docTotalVideos} vidéo(s)` : ''
                        })`
                      : 'Sélectionner un fichier .pptx, .ppt ou .pdf'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.pptx,.ppt"
                    disabled={docParsing}
                    className="hidden"
                    onChange={(e) => {
                      void handleDocFileSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>

                {/* Choix de la charte graphique & logos */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#243238] flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-[#087d7a]" />
                    <span>Charte graphique &amp; logos du cours</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDocBrandMode('original');
                        setColor(docBrandColors.primary);
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        docBrandMode === 'original'
                          ? 'bg-[#e8f8f6] border-[#00afa9] text-[#096475]'
                          : 'bg-white border-[#dce7e9] text-[#46575c] hover:border-[#00afa9]'
                      }`}
                    >
                      <p className="text-xs font-bold">
                        Conserver la charte graphique &amp; logos du document
                      </p>
                      <p className="text-[11px] opacity-80 mt-0.5 leading-snug">
                        Reprend fidèlement chaque page du PDF (couleurs, mise en page, logos) avec texte intégral cliquable et copiable par-dessus.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDocBrandMode('connecteo');
                        setColor('#00afa9');
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        docBrandMode === 'connecteo'
                          ? 'bg-[#e8f8f6] border-[#00afa9] text-[#096475]'
                          : 'bg-white border-[#dce7e9] text-[#46575c] hover:border-[#00afa9]'
                      }`}
                    >
                      <p className="text-xs font-bold">
                        Appliquer la charte Connecteo Learning
                      </p>
                      <p className="text-[11px] opacity-80 mt-0.5 leading-snug">
                        Restitue 100% des mots et paragraphes de chaque page dans le style épuré Connecteo (#00afa9).
                      </p>
                    </button>
                  </div>

                  {docBrandMode === 'connecteo' && docLogos.length > 0 && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#096475] pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={docIncludeLogos}
                        onChange={(e) => setDocIncludeLogos(e.target.checked)}
                        className="accent-[#00afa9]"
                      />
                      <span>Conserver malgré tout les logos détectés dans l&apos;en-tête</span>
                    </label>
                  )}
                </div>

                {/* Choix du format d'interactivité */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#243238]">
                    Format de navigation interactive
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'slides',
                          label: 'Diaporama interactif',
                          desc: 'Navigation page par page avec barre de progression',
                        },
                        {
                          id: 'tabs',
                          label: 'Modules par onglets',
                          desc: 'Sommaire latéral cliquable et validation par page',
                        },
                        {
                          id: 'accordion',
                          label: 'Fiches dépliables',
                          desc: 'Accordéons par page avec suivi de lecture',
                        },
                      ] as const
                    ).map((fmt) => {
                      const active = docFormat === fmt.id;
                      return (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setDocFormat(fmt.id)}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#e8f8f6] border-[#00afa9] text-[#096475]'
                              : 'bg-white border-[#dce7e9] text-[#46575c] hover:border-[#00afa9]'
                          }`}
                        >
                          <p className="text-xs font-bold">{fmt.label}</p>
                          <p className="text-[11px] opacity-80 mt-0.5 leading-snug">
                            {fmt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {docSlides.length > 0 && (
                <>
                  {/* Aperçu des pages extraites (100% du texte + logos/couleurs détectés) */}
                  <div className="rounded-xl border border-[#dce7e9] bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf3f4] pb-3">
                      <div>
                        <h4 className="text-sm font-bold text-[#096475]">
                          Contenu intégral extrait ({docSlides.length} page(s) · {docTotalWords} mot(s)
                          {docTotalVideos > 0 ? ` · ${docTotalVideos} vidéo(s)` : ''})
                        </h4>
                        <p className="text-xs text-[#6f7d81]">
                          Durée estimée : {duree || '30 min'} · Thématique : {theme} · Cliquez sur une page pour vérifier le texte complet et lire les vidéos
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#096475] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowOverride}
                          onChange={(e) => setAllowOverride(e.target.checked)}
                          className="accent-[#00afa9]"
                        />
                        <span>Ajuster titre / thématique / visibilité / notifications</span>
                      </label>
                    </div>

                    {docVideoWarnings.length > 0 && (
                      <div className="p-3 rounded-lg bg-[#fff8eb] border border-[#f5d598] text-xs font-medium text-[#8a5300] space-y-1">
                        {docVideoWarnings.map((w, wIdx) => (
                          <p key={wIdx}>{w}</p>
                        ))}
                      </div>
                    )}

                    {/* Couleurs & logos détectés */}
                    <div className="flex flex-wrap items-center gap-4 text-xs bg-[#fbfdfd] border border-[#edf3f4] rounded-lg px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#5d6c71]">Palette détectée :</span>
                        <span
                          className="w-4 h-4 rounded border border-black/15 inline-block"
                          style={{ backgroundColor: docBrandColors.primary }}
                          title={docBrandColors.primary}
                        />
                        <span
                          className="w-4 h-4 rounded border border-black/15 inline-block"
                          style={{ backgroundColor: docBrandColors.secondary }}
                          title={docBrandColors.secondary}
                        />
                      </div>
                      {docLogos.length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-[#5d6c71]">
                            Logo(s) détecté(s) :
                          </span>
                          {docLogos.map((src, i) => (
                            <img
                              key={i}
                              src={src}
                              alt={`Logo ${i + 1}`}
                              className="h-7 max-w-[90px] object-contain rounded border border-[#dce7e9] bg-white px-1"
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[#f0f3f4] text-xs">
                      {docSlides.map((s, idx) => {
                        const isOpen = expandedDocSlideIdx === idx;
                        const slideVideosCount = s.videos?.length || 0;
                        return (
                          <div key={s.index} className="py-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDocSlideIdx(isOpen ? null : idx)
                              }
                              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer hover:text-[#087c78]"
                            >
                              <span className="font-semibold text-[#172b36]">
                                {s.index}. {s.title}
                              </span>
                              <span className="inline-flex items-center gap-2 text-[#71818a] shrink-0 tabular-nums">
                                {slideVideosCount > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#e8f8f6] text-[#096475] font-bold">
                                    <Video className="w-3 h-3" />
                                    <span>{slideVideosCount} vidéo{slideVideosCount > 1 ? 's' : ''}</span>
                                  </span>
                                )}
                                <span>{s.wordCount} mot(s)</span>
                                {isOpen ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </span>
                            </button>
                            {isOpen && (
                              <div className="mt-2 p-3 rounded-lg bg-[#f6f9fa] border border-[#e5ecee] space-y-2.5">
                                {s.pageImageDataUrl && (
                                  <img
                                    src={s.pageImageDataUrl}
                                    alt={`Aperçu page ${s.index}`}
                                    className="max-h-40 rounded border border-[#dce7e9] bg-white object-contain"
                                  />
                                )}
                                {s.videos && s.videos.length > 0 && (
                                  <div className="space-y-2">
                                    {s.videos.map((v) => (
                                      <div
                                        key={v.id}
                                        className="rounded-lg border border-[#d4e3e5] bg-white overflow-hidden"
                                      >
                                        <div className="px-3 py-1.5 bg-[#f2f9f9] border-b border-[#e5ecee] flex items-center justify-between gap-2 text-[11px] font-bold text-[#096475]">
                                          <span className="inline-flex items-center gap-1.5 truncate">
                                            <Video className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{v.fileName}</span>
                                          </span>
                                          {v.sizeBytes && (
                                            <span className="text-[#5d6c71] shrink-0">
                                              {v.sizeBytes >= 1024 * 1024
                                                ? `${(v.sizeBytes / (1024 * 1024)).toFixed(1)} Mo`
                                                : `${Math.max(1, Math.round(v.sizeBytes / 1024))} Ko`}
                                            </span>
                                          )}
                                        </div>
                                        {v.kind === 'embedded' ? (
                                          <video
                                            controls
                                            playsInline
                                            preload="metadata"
                                            poster={v.posterDataUrl}
                                            className="w-full max-h-56 bg-[#0d1c24]"
                                          >
                                            <source src={v.src} type={v.mimeType || 'video/mp4'} />
                                            {v.mimeType === 'video/quicktime' && (
                                              <source src={v.src} type="video/mp4" />
                                            )}
                                          </video>
                                        ) : (
                                          <div className="px-3 py-2 text-[11px] text-[#096475] break-all">
                                            Lien vidéo détecté :{' '}
                                            <a
                                              href={v.src}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="underline font-semibold"
                                            >
                                              {v.src}
                                            </a>
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                <pre className="whitespace-pre-wrap font-sans text-[11.5px] text-[#263942] leading-relaxed select-text">
                                  {s.rawText || s.points.join('\n')}
                                </pre>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Propositions de quiz de validation */}
                  <div className="rounded-xl border border-[#dce7e9] bg-[#fbfdfd] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold text-[#096475]">
                          Propositions de quiz de validation ({docQuizProposals.filter((q) => q.enabled).length} active(s))
                        </h4>
                        <p className="text-xs text-[#6f7d81]">
                          Chaque score obtenu sur ce quiz alimentera automatiquement le pourcentage sur le tableau de bord apprenant.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleRegenerateDocQuiz}
                          className="h-8 px-3 rounded-lg border border-[#d6ecea] bg-white hover:bg-[#e8f8f6] text-[#096475] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Régénérer</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleAddDocQuizQuestion}
                          className="h-8 px-3 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Question</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {docQuizProposals.map((q, qIdx) => (
                        <div
                          key={qIdx}
                          className={`p-3.5 rounded-lg border space-y-2.5 ${
                            q.enabled
                              ? 'bg-white border-[#dce7e9]'
                              : 'bg-[#f4f7f8] border-[#e5ecee] opacity-60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#172b36] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={q.enabled}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setDocQuizProposals((prev) =>
                                    prev.map((item, i) =>
                                      i === qIdx ? { ...item, enabled: checked } : item
                                    )
                                  );
                                }}
                                className="accent-[#00afa9]"
                              />
                              <span>Question {qIdx + 1}</span>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setDocQuizProposals((prev) =>
                                  prev.filter((_, i) => i !== qIdx)
                                )
                              }
                              className="text-xs text-[#c0392b] hover:underline cursor-pointer"
                            >
                              Supprimer
                            </button>
                          </div>

                          <input
                            type="text"
                            value={q.question}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDocQuizProposals((prev) =>
                                prev.map((item, i) =>
                                  i === qIdx ? { ...item, question: val } : item
                                )
                              );
                            }}
                            className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-xs font-semibold"
                          />

                          <div className="space-y-1.5">
                            {q.options.map((opt, optIdx) => (
                              <div key={optIdx} className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name={`doc-quiz-correct-${qIdx}`}
                                  checked={Number(q.correct) === optIdx}
                                  onChange={() => {
                                    setDocQuizProposals((prev) =>
                                      prev.map((item, i) =>
                                        i === qIdx ? { ...item, correct: optIdx } : item
                                      )
                                    );
                                  }}
                                  title="Bonne réponse"
                                  className="accent-[#00afa9]"
                                />
                                <input
                                  type="text"
                                  value={opt}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDocQuizProposals((prev) =>
                                      prev.map((item, i) => {
                                        if (i !== qIdx) return item;
                                        const nextOpts = [...item.options];
                                        nextOpts[optIdx] = val;
                                        return { ...item, options: nextOpts };
                                      })
                                    );
                                  }}
                                  className="flex-1 h-8 px-2.5 rounded border border-[#dce7e9] text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* MODE IMPORT HTML */}
          {mode === 'html' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-dashed border-[#00afa9] bg-[#f6fbfb] p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-[#096475]">
                      Importer un cours au format HTML
                    </h4>
                    <p className="text-xs text-[#5d6c71] max-w-xl">
                      Aucun formulaire manuel à remplir : le titre, la description, la thématique, le niveau, la durée, la visibilité et le syllabus sont lus directement depuis votre fichier HTML.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadSampleHtml}
                    className="px-3.5 py-2 rounded-lg border border-[#cce1e1] bg-white hover:bg-[#e4f5f4] text-xs font-bold text-[#096475] flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Modèle HTML</span>
                  </button>
                </div>

                <label className="mt-4 flex items-center justify-center gap-2.5 h-12 px-4 rounded-lg border border-[#cfe0e2] bg-white hover:border-[#00afa9] text-sm font-semibold text-[#096475] cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" />
                  <span>
                    {htmlFileName
                      ? `Fichier chargé : ${htmlFileName}`
                      : 'Sélectionner un fichier .html'}
                  </span>
                  <input
                    type="file"
                    accept=".html,.htm"
                    className="hidden"
                    onChange={(e) => handleHtmlFileSelected(e.target.files?.[0])}
                  />
                </label>
              </div>

              {parsedPreview && (
                <div className="rounded-xl border border-[#dce7e9] bg-[#fbfdfd] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-4 border-b border-[#edf3f4] pb-3">
                    <div>
                      <p className="text-xs font-semibold text-[#6f7d81]">
                        Informations extraites du fichier HTML
                      </p>
                      <h4 className="text-base font-bold text-[#096475] mt-0.5">
                        {title || parsedPreview.title}
                      </h4>
                    </div>
                    <span className="text-xs font-mono-tabular text-[#096475]">
                      {theme} · Niveau {niveau} · {duree}
                    </span>
                  </div>

                  <p className="text-sm text-[#46575c]">
                    {description || parsedPreview.description}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs text-[#5d6c71]">
                    <div>
                      <span className="font-bold text-[#243238]">Type :</span>{' '}
                      {type === 'obligatoire' ? 'Obligatoire' : 'Information'}
                    </div>
                    <div>
                      <span className="font-bold text-[#243238]">Visibilité :</span>{' '}
                      {VISIBILITY_LABELS[visibilityMode]}
                    </div>
                    <div>
                      <span className="font-bold text-[#243238]">Champs détectés :</span>{' '}
                      {parsedPreview.detectedFields.length > 0
                        ? parsedPreview.detectedFields.join(', ')
                        : 'Valeurs par défaut'}
                    </div>
                  </div>

                  {syllabusText.trim() && (
                    <div className="pt-2 border-t border-[#edf3f4]">
                      <p className="text-xs font-bold text-[#243238] mb-1">Syllabus détecté :</p>
                      <ul className="list-disc pl-5 text-xs text-[#46575c] space-y-0.5">
                        {syllabusText
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .map((pt, i) => (
                            <li key={i}>{pt}</li>
                          ))}
                      </ul>
                    </div>
                  )}

                  <div className="pt-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#096475] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowOverride}
                        onChange={(e) => setAllowOverride(e.target.checked)}
                        className="accent-[#00afa9]"
                      />
                      <span>Ajuster manuellement les métadonnées (optionnel)</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CHAMPS MÉTADONNÉES (Mode manuel OU ajustement optionnel en mode HTML / PPT-PDF) */}
          {(mode === 'manual' || allowOverride) && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Titre du cours {mode === 'manual' && '*'}
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex : Management de proximité"
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Durée {mode === 'manual' && '*'}
                  </label>
                  <input
                    type="text"
                    value={duree}
                    onChange={(e) => setDuree(e.target.value)}
                    placeholder="Ex : 2h ou 45 min"
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243238] mb-1">
                  Description {mode === 'manual' && '*'}
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Objectifs pédagogiques et contexte du cours..."
                  className="w-full p-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-bold text-[#243238]">Thématique</label>
                    <button
                      type="button"
                      onClick={() => setAddingTheme((v) => !v)}
                      className="text-[11px] font-bold text-[#087c78] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Tag className="w-3 h-3" />
                      <span>{addingTheme ? 'Fermer' : '+ Ajouter'}</span>
                    </button>
                  </div>
                  <select
                    value={theme}
                    onChange={(e) => setTheme(e.target.value as CourseTheme)}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  >
                    {availableThemes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  {addingTheme && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newThemeInput}
                        onChange={(e) => setNewThemeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTheme();
                          }
                        }}
                        placeholder="Nouvelle thématique..."
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-[#00afa9] text-xs bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddTheme}
                        className="h-8 px-2.5 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold shrink-0 cursor-pointer"
                      >
                        Ajouter
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">Niveau</label>
                  <select
                    value={niveau}
                    onChange={(e) => setNiveau(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        Niveau {n}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">Type</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as CourseType)}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  >
                    <option value="obligatoire">Obligatoire</option>
                    <option value="information">Information</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Mode de visibilité
                  </label>
                  <select
                    value={visibilityMode}
                    onChange={(e) => setVisibilityMode(e.target.value as VisibilityMode)}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  >
                    <option value="assigned_only">
                      Affectation uniquement (assigné par le formateur)
                    </option>
                    <option value="auto_enrollment_with_validation">
                      Auto-inscription avec validation
                    </option>
                    <option value="unlock_by_progression">
                      Déblocage par progression (montée en compétence)
                    </option>
                    <option value="mandatory">Obligatoire avec date limite</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Date de disponibilité (optionnel)
                  </label>
                  <input
                    type="date"
                    value={availabilityDate}
                    onChange={(e) => setAvailabilityDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  />
                </div>
              </div>

              {visibilityMode === 'unlock_by_progression' && (
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Cours préalable à valider pour débloquer
                  </label>
                  <select
                    value={prerequisiteCourseId}
                    onChange={(e) => setPrerequisiteCourseId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  >
                    <option value="">Sélectionner un cours préalable...</option>
                    {existingCourses
                      .filter((c) => c.id !== editId)
                      .map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.title} ({c.theme} · Niveau {c.niveau})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {visibilityMode === 'mandatory' && (
                <div>
                  <label className="block text-xs font-bold text-[#243238] mb-1">
                    Date limite de complétion (optionnel)
                  </label>
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#dce7e9] text-sm bg-white focus:outline-none focus:border-[#00afa9]"
                  />
                </div>
              )}

              {visibilityMode === 'auto_enrollment_with_validation' && (
                <div className="p-4 rounded-xl border border-[#cce1e1] bg-[#f7fbfb] space-y-3.5">
                  <div className="flex items-start gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-[#e8f8f6] text-[#087c78] flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4" />
                    </span>
                    <div>
                      <h4 className="text-xs font-extrabold text-[#096475]">
                        Validation Manager &amp; Formateur · Notifications des demandes
                      </h4>
                      <p className="text-[11px] text-[#64767e]">
                        Configurez le circuit d&apos;approbation et les canaux de notification lorsqu&apos;un apprenant demande à s&apos;inscrire.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex items-start gap-2 p-2.5 rounded-lg border border-[#dce7e9] bg-white text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notifSettings.requireManagerValidation}
                        onChange={(e) =>
                          setNotifSettings((prev) => ({
                            ...prev,
                            requireManagerValidation: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[#00afa9]"
                      />
                      <span>
                        <strong className="block text-[#172b36]">Validation Manager direct</strong>
                        <span className="text-[11px] text-[#64767e]">
                          Le manager assigné à l&apos;apprenant valide la demande en étape 1
                        </span>
                      </span>
                    </label>

                    <label className="flex items-start gap-2 p-2.5 rounded-lg border border-[#dce7e9] bg-white text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notifSettings.requireTrainerValidation}
                        onChange={(e) =>
                          setNotifSettings((prev) => ({
                            ...prev,
                            requireTrainerValidation: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[#00afa9]"
                      />
                      <span>
                        <strong className="block text-[#172b36]">Validation Formateur / Admin</strong>
                        <span className="text-[11px] text-[#64767e]">
                          Le formateur confirme l&apos;inscription finale après accord manager
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-bold text-[#243238]">
                      Canaux de notification à déclencher
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#243238] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notifSettings.notifyInApp}
                          onChange={(e) =>
                            setNotifSettings((prev) => ({
                              ...prev,
                              notifyInApp: e.target.checked,
                            }))
                          }
                          className="accent-[#00afa9]"
                        />
                        <span>Notification plateforme (cloche Manager &amp; Formateur)</span>
                      </label>

                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#243238] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notifSettings.notifyByEmail}
                          onChange={(e) =>
                            setNotifSettings((prev) => ({
                              ...prev,
                              notifyByEmail: e.target.checked,
                            }))
                          }
                          className="accent-[#00afa9]"
                        />
                        <Mail className="w-3.5 h-3.5 text-[#087c78]" />
                        <span>Notification par e-mail (Outlook 365 Web)</span>
                      </label>

                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#243238] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={notifSettings.notifyByWebhook}
                          onChange={(e) =>
                            setNotifSettings((prev) => ({
                              ...prev,
                              notifyByWebhook: e.target.checked,
                            }))
                          }
                          className="accent-[#00afa9]"
                        />
                        <span>Webhook externe (Teams / Slack / Make / API)</span>
                      </label>
                    </div>
                  </div>

                  {notifSettings.notifyByEmail && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#243238] mb-1">
                        Adresses e-mail complémentaires à notifier (optionnel, séparées par des virgules)
                      </label>
                      <input
                        type="text"
                        value={notifSettings.extraEmails || ''}
                        onChange={(e) =>
                          setNotifSettings((prev) => ({
                            ...prev,
                            extraEmails: e.target.value,
                          }))
                        }
                        placeholder="Ex : formation@connecteo.fr, rh@connecteo.fr"
                        className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs focus:outline-none focus:border-[#00afa9]"
                      />
                    </div>
                  )}

                  {notifSettings.notifyByWebhook && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#243238] mb-1">
                        URL du Webhook de notification (POST JSON)
                      </label>
                      <input
                        type="url"
                        value={notifSettings.webhookUrl || ''}
                        onChange={(e) =>
                          setNotifSettings((prev) => ({
                            ...prev,
                            webhookUrl: e.target.value,
                          }))
                        }
                        placeholder="https://hooks.slack.com/services/... ou Webhook Teams / Zapier"
                        className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs focus:outline-none focus:border-[#00afa9]"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#243238] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoInscription}
                    onChange={(e) => setAutoInscription(e.target.checked)}
                    className="accent-[#00afa9]"
                  />
                  <span>Autoriser l&apos;auto-inscription</span>
                </label>

                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold text-[#243238]">Couleur</label>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-10 h-9 rounded border border-[#dce7e9] p-0.5 bg-white cursor-pointer"
                  />
                </div>
              </div>

              {/* Paramètres d'évaluation : seuil de validation, tentatives, délai & mélange */}
              <div className="rounded-xl border border-[#d6e7e9] bg-[#f7fbfb] p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-[#096475]">
                    Règles de validation du quiz &amp; sécurité pédagogique
                  </h4>
                  <p className="text-[11px] text-[#64767e]">
                    Définissez la note minimale requise pour valider la formation, les tentatives autorisées et le mélange aléatoire.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#243238] mb-1">
                      Seuil de réussite (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      value={quizSettings.passingScore}
                      onChange={(e) =>
                        setQuizSettings((prev) => ({
                          ...prev,
                          passingScore: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#243238] mb-1">
                      Tentatives max (0 = illimité)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={quizSettings.maxAttempts}
                      onChange={(e) =>
                        setQuizSettings((prev) => ({
                          ...prev,
                          maxAttempts: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#243238] mb-1">
                      Délai avant réessai (min)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={quizSettings.retryCooldownMinutes}
                      onChange={(e) =>
                        setQuizSettings((prev) => ({
                          ...prev,
                          retryCooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-xs font-semibold"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#243238] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quizSettings.shuffleQuestions}
                      onChange={(e) =>
                        setQuizSettings((prev) => ({
                          ...prev,
                          shuffleQuestions: e.target.checked,
                        }))
                      }
                      className="accent-[#00afa9]"
                    />
                    <span>Mélanger l&apos;ordre des questions</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#243238] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quizSettings.shuffleOptions}
                      onChange={(e) =>
                        setQuizSettings((prev) => ({
                          ...prev,
                          shuffleOptions: e.target.checked,
                        }))
                      }
                      className="accent-[#00afa9]"
                    />
                    <span>Mélanger les options de réponse (QCM)</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#243238] mb-1">
                  Syllabus (un point par ligne)
                </label>
                <textarea
                  rows={3}
                  value={syllabusText}
                  onChange={(e) => setSyllabusText(e.target.value)}
                  placeholder={'Rôle et missions du manager\nLes styles de management'}
                  className="w-full p-3 rounded-lg border border-[#dce7e9] text-sm focus:outline-none focus:border-[#00afa9]"
                />
              </div>
            </div>
          )}

          {/* BUILDER MODULES MANUELS */}
          {mode === 'manual' && (
            <div className="pt-4 border-t border-[#e5eeee] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-[#096475]">Contenu pédagogique</h4>
                  <p className="text-xs text-[#6f7d81]">
                    Structurez le cours avec des sections texte, vidéos et quiz évalués.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={addSection}
                    className="px-3 py-1.5 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-xs font-bold text-[#096475] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Section</span>
                  </button>
                  <button
                    type="button"
                    onClick={addVideo}
                    className="px-3 py-1.5 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-xs font-bold text-[#096475] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Vidéo</span>
                  </button>
                  <button
                    type="button"
                    onClick={addQuiz}
                    className="px-3 py-1.5 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-xs font-bold text-[#096475] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Quiz</span>
                  </button>
                </div>
              </div>

              {modules.length === 0 ? (
                <p className="text-xs text-[#6f7d81] py-4 text-center border border-dashed border-[#dce7e9] rounded-xl">
                  Aucun module ajouté. Utilisez les boutons ci-dessus pour ajouter du contenu.
                </p>
              ) : (
                <div className="space-y-4">
                  {modules.map((mod, mIdx) => (
                    <div
                      key={mIdx}
                      className="p-4 rounded-xl border border-[#dce7e9] bg-[#f8fbfb] space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#096475]">
                          {mod.type === 'section'
                            ? `Module ${mIdx + 1} · Section texte`
                            : mod.type === 'video'
                            ? `Module ${mIdx + 1} · Vidéo`
                            : `Module ${mIdx + 1} · Quiz`}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeModule(mIdx)}
                          className="text-xs font-semibold text-[#c0392b] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Retirer</span>
                        </button>
                      </div>

                      {mod.type === 'section' && (
                        <div className="space-y-2.5">
                          <input
                            type="text"
                            value={mod.title || ''}
                            onChange={(e) => updateModule(mIdx, { title: e.target.value })}
                            placeholder="Titre de la section"
                            className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-sm"
                          />
                          <textarea
                            rows={3}
                            value={mod.content || ''}
                            onChange={(e) => updateModule(mIdx, { content: e.target.value })}
                            placeholder="Contenu de la section..."
                            className="w-full p-3 rounded-lg border border-[#dce7e9] bg-white text-sm"
                          />
                        </div>
                      )}

                      {mod.type === 'video' && (
                        <input
                          type="text"
                          value={mod.url || ''}
                          onChange={(e) => updateModule(mIdx, { url: e.target.value })}
                          placeholder="URL YouTube, Vimeo ou lien embed"
                          className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] bg-white text-sm"
                        />
                      )}

                      {mod.type === 'quiz' && (
                        <div className="space-y-3">
                          {(mod.questions || []).map((q, qIdx) => (
                            <div
                              key={qIdx}
                              className="p-3.5 rounded-lg border border-[#e3ecee] bg-white space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#243238]">
                                  Question {qIdx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeQuestion(mIdx, qIdx)}
                                  className="text-xs text-[#c0392b] hover:underline cursor-pointer"
                                >
                                  Supprimer
                                </button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <select
                                  value={q.type}
                                  onChange={(e) => {
                                    const nextType = e.target.value as QuizQuestion['type'];
                                    updateQuestion(mIdx, qIdx, {
                                      type: nextType,
                                      options: nextType === 'text' ? [] : q.options.length ? q.options : ['', ''],
                                      correct: nextType === 'qcm_multiple' ? [] : '',
                                    });
                                  }}
                                  className="h-9 px-2.5 rounded-lg border border-[#dce7e9] text-xs bg-white"
                                >
                                  <option value="qcm_single">QCM (choix unique)</option>
                                  <option value="qcm_multiple">QCM (choix multiple)</option>
                                  <option value="text">Réponse libre</option>
                                </select>

                                <input
                                  type="text"
                                  value={q.question}
                                  onChange={(e) =>
                                    updateQuestion(mIdx, qIdx, { question: e.target.value })
                                  }
                                  placeholder="Intitulé de la question"
                                  className="sm:col-span-2 h-9 px-3 rounded-lg border border-[#dce7e9] text-xs"
                                />
                              </div>

                              {q.type !== 'text' ? (
                                <div className="space-y-2 pt-1">
                                  {q.options.map((opt, optIdx) => (
                                    <div key={optIdx} className="flex items-center gap-2">
                                      <input
                                        type={q.type === 'qcm_single' ? 'radio' : 'checkbox'}
                                        name={`correct-${mIdx}-${qIdx}`}
                                        checked={
                                          q.type === 'qcm_single'
                                            ? String(q.correct) === String(optIdx)
                                            : Array.isArray(q.correct) && q.correct.includes(optIdx)
                                        }
                                        onChange={() => {
                                          if (q.type === 'qcm_single') {
                                            updateQuestion(mIdx, qIdx, { correct: optIdx });
                                          } else {
                                            const prev = Array.isArray(q.correct) ? q.correct : [];
                                            const next = prev.includes(optIdx)
                                              ? prev.filter((x) => x !== optIdx)
                                              : [...prev, optIdx];
                                            updateQuestion(mIdx, qIdx, { correct: next });
                                          }
                                        }}
                                        title="Marquer comme bonne réponse"
                                        className="accent-[#00afa9]"
                                      />
                                      <input
                                        type="text"
                                        value={opt}
                                        onChange={(e) => {
                                          const nextOpts = [...q.options];
                                          nextOpts[optIdx] = e.target.value;
                                          updateQuestion(mIdx, qIdx, { options: nextOpts });
                                        }}
                                        placeholder={`Option ${optIdx + 1}`}
                                        className="flex-1 h-8 px-2.5 rounded border border-[#dce7e9] text-xs"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextOpts = q.options.filter((_, idx) => idx !== optIdx);
                                          updateQuestion(mIdx, qIdx, { options: nextOpts });
                                        }}
                                        className="text-xs px-2 py-1 text-[#66757a] hover:text-[#c0392b] cursor-pointer"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateQuestion(mIdx, qIdx, { options: [...q.options, ''] })
                                    }
                                    className="text-xs font-semibold text-[#096475] hover:underline cursor-pointer"
                                  >
                                    + Ajouter une option
                                  </button>
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  value={String(q.correct || '')}
                                  onChange={(e) =>
                                    updateQuestion(mIdx, qIdx, { correct: e.target.value })
                                  }
                                  placeholder="Réponse attendue"
                                  className="w-full h-9 px-3 rounded-lg border border-[#dce7e9] text-xs"
                                />
                              )}
                            </div>
                          ))}

                          <button
                            type="button"
                            onClick={() => addQuestion(mIdx)}
                            className="px-3 py-1.5 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-xs font-bold text-[#096475] cursor-pointer"
                          >
                            + Ajouter une question
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#e5eeee] bg-[#f8fbfb] flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-10 px-4 rounded-lg border border-[#dce7e9] bg-white hover:bg-[#f4f7f8] text-xs font-bold text-[#46575c] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('save')}
            className="h-10 px-4 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-xs font-bold text-[#096475] cursor-pointer"
          >
            Enregistrer brouillon
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('save_quit')}
            className="h-10 px-4 rounded-lg border border-[#d6ecea] bg-[#edf7f6] hover:bg-[#dff2f0] text-xs font-bold text-[#096475] cursor-pointer"
          >
            Enregistrer et quitter
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('publish')}
            className="h-10 px-4 rounded-lg bg-[#00afa9] hover:bg-[#096475] text-white text-xs font-bold cursor-pointer"
          >
            {saving ? 'Enregistrement...' : 'Publier'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('publish_assign')}
            className="h-10 px-4 rounded-lg bg-[#096475] hover:bg-[#064a57] text-white text-xs font-bold cursor-pointer"
          >
            Publier et affecter
          </button>
        </div>
      </div>
    </div>
  );
};
