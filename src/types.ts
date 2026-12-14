export type UserRole = 'admin' | 'formateur' | 'manager' | 'apprenant';
export type UserCategory = 'interne' | 'externe';

export type InteractiveFormat = 'slides' | 'tabs' | 'accordion';
export type CourseBrandMode = 'original' | 'connecteo';

export interface UserSession {
  username: string;
  name: string;
  role: UserRole;
  email?: string | null;
  manager_id?: string | null;
  manager_username?: string | null;
  user_type?: UserCategory;
  company_name?: string | null;
  access_start_date?: string | null;
  access_end_date?: string | null;
  extension_days?: number | null;
  extension_until?: string | null;
  extension_reason?: string | null;
  time_spent_seconds?: number | null;
  last_active_at?: string | null;
}

export type CourseTheme = string;

export type CourseType = 'obligatoire' | 'information';

export type CourseStatus = 'draft' | 'editing' | 'published';

export type VisibilityMode =
  | 'assigned_only'
  | 'auto_enrollment_with_validation'
  | 'unlock_by_progression'
  | 'mandatory';

export interface CourseNotificationSettings {
  requireManagerValidation: boolean;
  requireTrainerValidation: boolean;
  notifyInApp: boolean;
  notifyByEmail: boolean;
  notifyByWebhook: boolean;
  webhookUrl?: string;
  extraEmails?: string;
}

export interface CourseQuizSettings {
  passingScore: number; // 0..100 (défaut 70%)
  maxAttempts: number; // défaut 2 tentatives avant réaffectation formateur
  retryCooldownMinutes: number; // 0 = immédiat, sinon minutes d'attente
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

export interface QuizQuestion {
  type: 'qcm_single' | 'qcm_multiple' | 'text';
  question: string;
  options: string[];
  correct: string | number | number[];
}

export interface CourseModule {
  type: 'section' | 'video' | 'quiz';
  title?: string;
  content?: string;
  url?: string;
  questions?: QuizQuestion[];
}

export interface Course {
  id: number;
  title: string;
  description: string;
  theme: string;
  niveau: number;
  duree: string;
  type: CourseType;
  auto_inscription?: boolean;
  autoInscription?: boolean;
  color: string;
  syllabus?: string[];
  modules?: CourseModule[];
  status?: CourseStatus;
  visibility_mode?: VisibilityMode;
  availability_date?: string | null;
  deadline?: string | null;
  prerequisite_course_id?: number | null;
  notification_settings?: CourseNotificationSettings | null;
  quiz_settings?: CourseQuizSettings | null;
  html_content?: string | null;
  external_url?: string | null;
  assigned?: boolean;
  created_by?: string;
  progress?: number;
  score?: number | null;
}

export interface Profile {
  id: string;
  username: string;
  full_name?: string;
  email?: string | null;
  matricule?: string;
  bu?: string;
  fonction?: string;
  role?: string;
  manager_id?: string | null;
  manager_username?: string | null;
  user_type?: UserCategory;
  company_name?: string | null;
  access_start_date?: string | null;
  access_end_date?: string | null;
  extension_days?: number | null;
  extension_until?: string | null;
  extension_reason?: string | null;
  time_spent_seconds?: number | null;
  last_active_at?: string | null;
  password_updated_at?: string | null;
  has_password?: boolean;
  first_login_password_mode?: 'none' | 'optional' | 'required';
}

export interface GroupParticipant {
  user_id: string;
  nom: string;
  matricule?: string;
  bu?: string;
  fonction?: string;
}

export interface EnrollmentGroup {
  id: number;
  nom: string;
  coursId: number;
  dateDebut: string;
  dateFin: string;
  participants: GroupParticipant[];
}

export type ValidationDecisionStatus = 'pending' | 'approved' | 'rejected' | 'skipped';

export interface EnrollmentRequest {
  id: number;
  user_id: string;
  course_id: number;
  reason: string;
  status: string;
  created_at: string;
  manager_id?: string | null;
  manager_username?: string | null;
  manager_name?: string | null;
  manager_status?: ValidationDecisionStatus;
  trainer_status?: ValidationDecisionStatus;
  notification_channel?: string | null;
  profiles?: {
    full_name?: string;
    username?: string;
    matricule?: string;
    bu?: string;
    fonction?: string;
    email?: string | null;
    manager_id?: string | null;
    manager_username?: string | null;
  } | null;
  courses?: {
    title?: string;
    duree?: string;
    visibility_mode?: VisibilityMode;
    notification_settings?: CourseNotificationSettings | null;
  } | null;
}

export interface ProgressRecord {
  id?: number;
  user_id: string;
  course_id: number;
  completed: boolean;
  score?: number | null;
  completed_at?: string | null;
  time_spent_seconds?: number | null;
  attempts_count?: number | null;
  last_attempt_at?: string | null;
  passed?: boolean | null;
}

export interface CourseEvaluation {
  id?: number;
  course_id: number;
  user_id: string;
  username?: string;
  learner_name?: string;
  user_type?: UserCategory;
  company_name?: string | null;
  rating_overall: number;
  rating_clarity: number;
  rating_utility: number;
  comment: string;
  created_at: string;
}

export interface LearningPath {
  id: number;
  title: string;
  description: string;
  theme?: string;
  target_category?: 'all' | 'interne' | 'externe';
  target_company?: string | null;
  course_ids: number[];
  color?: string;
  deadline?: string | null;
  created_by?: string;
  created_at?: string;
}

export interface CourseReassignmentRecord {
  key: string; // `${userId}__${courseId}`
  userId: string;
  username?: string;
  learnerName: string;
  learnerEmail?: string | null;
  learnerBu?: string | null;
  courseId: number;
  courseTitle: string;
  attemptsFailed: number;
  maxAttempts: number;
  lastScore: number | null;
  passingScore: number;
  status: 'reassignment_required' | 'reassigned';
  reassignmentCount: number;
  totalFailedCycles: number;
  trainerNotifiedAt: string;
  reassignedAt?: string | null;
  reassignedBy?: string | null;
}

