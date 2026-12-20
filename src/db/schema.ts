import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface AccessibilityPrefs {
  fontScale: number; // 0.9 - 1.4
  dyslexiaFont: boolean;
  highContrast: boolean;
  ttsRate: number; // 0.7 - 1.4
}

export interface PracticeConfig {
  allowRetryUntilCorrect: boolean;
  excludeWrongOptionAfterFail: boolean;
  showExplanationAfterCorrect: boolean;
  showAnswerAfterNFails: number;
  showHintAfterNFails: number;
  shuffleOnRetryRound: boolean;
}

export interface ProctoringConfig {
  requireCamera: boolean;
  snapshotIntervalSeconds: number;
  requireMic: boolean;
  micAnomalyDetect: boolean;
  lockFullscreen: boolean;
  detectTabSwitch: boolean;
  blockCopyPaste: boolean;
  singleDeviceLock: boolean;
  violationAction: 'LOG_ONLY' | 'WARN' | 'AUTO_SUBMIT';
  maxViolationsBeforeSubmit: number;
}

export interface EssayRubricItem {
  id: string;
  title: string;
  maxPoints: number;
  description?: string;
}

export interface EssayRubricBreakdownItem {
  criterionId: string;
  title: string;
  suggestedPoints: number;
  maxPoints: number;
  comment: string;
}

export interface VariantQuestionEntry {
  questionId: number;
  optionOrder: number[];
}

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('STUDENT'), // 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT'
  avatarUrl: text('avatar_url'),
  leaderboardAnonymous: boolean('leaderboard_anonymous').notNull().default(false),
  isMinor: boolean('is_minor').notNull().default(false),
  cameraConsentAcceptedAt: timestamp('camera_consent_accepted_at'),
  deletionRequestedAt: timestamp('deletion_requested_at'),
  accessibilityPrefs: jsonb('accessibility_prefs').$type<AccessibilityPrefs | null>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organizationMembers = pgTable(
  'organization_members',
  {
    id: serial('id').primaryKey(),
    orgId: integer('org_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    orgRole: text('org_role').notNull().default('TEACHER'), // 'ORG_ADMIN' | 'SUBJECT_LEAD' | 'TEACHER' | 'STUDENT'
    gradeLevel: text('grade_level'),
    department: text('department'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('organization_members_unique_idx').on(table.orgId, table.userId)],
);

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull(),
});

export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  imageUrl: text('image_url'),
  baseImageUrl: text('base_image_url'),
  type: text('type').notNull().default('SINGLE_CHOICE'), // 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TRUE_FALSE' | 'FILL_BLANK' | 'TRUE_FALSE_GROUP' | 'SHORT_ANSWER_NUMBER' | 'MATCHING' | 'IMAGE_HOTSPOT'
  difficulty: text('difficulty').notNull().default('MEDIUM'), // 'EASY' | 'MEDIUM' | 'HARD'
  chapter: text('chapter'),
  hint: text('hint'),
  explanation: text('explanation'),
  correctAnswer: doublePrecision('correct_answer'),
  answerFormat: text('answer_format'), // 'INTEGER' | 'DECIMAL' | 'FRACTION'
  decimalPlaces: integer('decimal_places'),
  tolerance: doublePrecision('tolerance'),
  unit: text('unit'),
  isPublicLibrary: boolean('is_public_library').notNull().default(false),
  gradeLevel: text('grade_level'),
  schoolYear: text('school_year'),
  textbookPublisher: text('textbook_publisher'),
  sourceAttribution: text('source_attribution'),
  createdBy: integer('created_by')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const options = pgTable('options', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  isCorrect: boolean('is_correct').notNull().default(false),
  order: integer('order').notNull().default(0),
});

export const trueFalseStatements = pgTable('true_false_statements', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull(), // 'a' | 'b' | 'c' | 'd'
  content: text('content').notNull(),
  isCorrectTrue: boolean('is_correct_true').notNull().default(true),
  explanation: text('explanation'),
  order: integer('order').notNull().default(0),
});

export const matchingPairs = pgTable('matching_pairs', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  leftItem: text('left_item').notNull(),
  rightItem: text('right_item').notNull(),
  order: integer('order').notNull().default(0),
});

export const hotspots = pgTable('hotspots', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  x: doublePrecision('x').notNull(),
  y: doublePrecision('y').notNull(),
  label: text('label').notNull(),
  order: integer('order').notNull().default(0),
});

export const classes = pgTable('classes', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  code: text('code').notNull().unique(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  gamificationEnabled: boolean('gamification_enabled').notNull().default(true),
  leaderboardEnabled: boolean('leaderboard_enabled').notNull().default(true),
  parentCameraConsentRequired: boolean('parent_camera_consent_required').notNull().default(true),
  parentCameraConsentGranted: boolean('parent_camera_consent_granted').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classMembers = pgTable(
  'class_members',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('class_members_unique_idx').on(table.classId, table.userId)],
);

export const exams = pgTable('exams', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
  organizationId: integer('organization_id').references(() => organizations.id, {
    onDelete: 'set null',
  }),
  targetClassIds: jsonb('target_class_ids').$type<number[] | null>(),
  approvalStatus: text('approval_status').notNull().default('APPROVED'), // 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
  approvedById: integer('approved_by_id').references(() => users.id, { onDelete: 'set null' }),
  approvalNote: text('approval_note'),
  examCode: text('exam_code'),
  accessMode: text('access_mode').notNull().default('LOGIN_REQUIRED'), // 'PUBLIC' | 'LOGIN_REQUIRED' | 'CLASS_ONLY'
  linkActive: boolean('link_active').notNull().default(true),
  examPasswordHash: text('exam_password_hash'),
  proctoringEnabled: boolean('proctoring_enabled').notNull().default(false),
  proctoringConfig: jsonb('proctoring_config').$type<ProctoringConfig | null>(),
  examFormat: text('exam_format').notNull().default('QUIZ'), // 'QUIZ' | 'ESSAY'
  essayPrompt: text('essay_prompt'),
  essayAttachmentUrl: text('essay_attachment_url'),
  essaySampleAnswer: text('essay_sample_answer'),
  essayRubric: jsonb('essay_rubric').$type<EssayRubricItem[] | null>(),
  essayMaxScore: doublePrecision('essay_max_score').notNull().default(10),
  trueFalseScoringTable: jsonb('true_false_scoring_table').$type<Record<string, number>>(),
  duration: integer('duration').notNull().default(45),
  totalQuestions: integer('total_questions').notNull().default(0),
  shuffleQuestions: boolean('shuffle_questions').notNull().default(true),
  shuffleOptions: boolean('shuffle_options').notNull().default(true),
  shuffleMode: text('shuffle_mode').notNull().default('FULL'), // 'FULL' | 'PARTIAL_BY_SECTION' | 'GROUP' | 'FIXED_VARIANTS'
  showResultMode: text('show_result_mode').notNull().default('IMMEDIATE'), // 'IMMEDIATE' | 'AFTER_CLOSE' | 'MANUAL'
  resultsReleased: boolean('results_released').notNull().default(false),
  showLeaderboard: boolean('show_leaderboard').notNull().default(true),
  maxAttempts: integer('max_attempts').notNull().default(1),
  examMode: text('exam_mode').notNull().default('EXAM'), // 'EXAM' | 'PRACTICE' | 'BOTH'
  practiceConfig: jsonb('practice_config').$type<PracticeConfig | null>(),
  aiTutorEnabled: boolean('ai_tutor_enabled').notNull().default(true),
  gamificationEnabled: boolean('gamification_enabled').notNull().default(true),
  leaderboardPublic: boolean('leaderboard_public').notNull().default(true),
  version: integer('version').notNull().default(1),
  isPublicLibrary: boolean('is_public_library').notNull().default(false),
  gradeLevel: text('grade_level'),
  schoolYear: text('school_year'),
  textbookPublisher: text('textbook_publisher'),
  sourceAttribution: text('source_attribution'),
  openAt: timestamp('open_at'),
  closeAt: timestamp('close_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const questionGroups = pgTable('question_groups', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  context: text('context'),
  order: integer('order').notNull().default(0),
});

export const examQuestions = pgTable('exam_questions', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  order: integer('order').notNull().default(0),
  points: doublePrecision('points').notNull().default(1),
  section: text('section'),
  groupId: integer('group_id').references(() => questionGroups.id, { onDelete: 'set null' }),
});

export const examVariants = pgTable('exam_variants', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(), // e.g. '101', '102'
  questionOrder: jsonb('question_order').$type<VariantQuestionEntry[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const guestSubmitters = pgTable('guest_submitters', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  className: text('class_name'),
  phone: text('phone'),
  guestToken: text('guest_token').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const submissions = pgTable('submissions', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  studentId: integer('student_id').references(() => users.id, { onDelete: 'cascade' }),
  guestSubmitterId: integer('guest_submitter_id').references(() => guestSubmitters.id, {
    onDelete: 'cascade',
  }),
  answers: jsonb('answers').$type<Record<string, string[]>>().notNull().default({}),
  flagged: jsonb('flagged').$type<number[]>().notNull().default([]),
  questionOrder: jsonb('question_order').$type<number[]>().notNull().default([]),
  variantCode: text('variant_code'),
  activeDeviceToken: text('active_device_token'),
  proctoringViolationCount: integer('proctoring_violation_count').notNull().default(0),
  score: doublePrecision('score').notNull().default(0),
  maxScore: doublePrecision('max_score').notNull().default(10),
  correctCount: integer('correct_count').notNull().default(0),
  totalCount: integer('total_count').notNull().default(0),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  submittedAt: timestamp('submitted_at'),
  tabSwitchCount: integer('tab_switch_count').notNull().default(0),
  status: text('status').notNull().default('IN_PROGRESS'), // 'IN_PROGRESS' | 'SUBMITTED'
});

export const proctoringEvents = pgTable('proctoring_events', {
  id: serial('id').primaryKey(),
  submissionId: integer('submission_id')
    .references(() => submissions.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull(), // 'TAB_SWITCH' | 'FULLSCREEN_EXIT' | 'COPY_ATTEMPT' | 'MULTIPLE_DEVICE' | 'CAMERA_SNAPSHOT' | 'FACE_NOT_DETECTED' | 'MIC_ANOMALY'
  snapshotUrl: text('snapshot_url'),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown> | null>(),
});

export const essaySubmissions = pgTable('essay_submissions', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  studentId: integer('student_id').references(() => users.id, { onDelete: 'cascade' }),
  guestSubmitterId: integer('guest_submitter_id').references(() => guestSubmitters.id, {
    onDelete: 'cascade',
  }),
  pageImages: jsonb('page_images').$type<string[]>().notNull().default([]),
  ocrText: text('ocr_text'),
  aiSuggestedScore: doublePrecision('ai_suggested_score'),
  aiSuggestedFeedback: text('ai_suggested_feedback'),
  aiRubricBreakdown: jsonb('ai_rubric_breakdown').$type<EssayRubricBreakdownItem[] | null>(),
  teacherScore: doublePrecision('teacher_score'),
  teacherFeedback: text('teacher_feedback'),
  teacherRubricScores: jsonb('teacher_rubric_scores').$type<Record<string, number> | null>(),
  annotatedImages: jsonb('annotated_images').$type<Record<string, string> | null>(),
  status: text('status').notNull().default('PENDING_REVIEW'), // 'AI_PROCESSING' | 'PENDING_REVIEW' | 'GRADED'
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  gradedAt: timestamp('graded_at'),
});

export const practiceSessions = pgTable('practice_sessions', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  studentId: integer('student_id').references(() => users.id, { onDelete: 'cascade' }),
  guestSubmitterId: integer('guest_submitter_id').references(() => guestSubmitters.id, {
    onDelete: 'cascade',
  }),
  round: integer('round').notNull().default(1),
  parentSessionId: integer('parent_session_id'),
  status: text('status').notNull().default('IN_PROGRESS'), // 'IN_PROGRESS' | 'COMPLETED'
  startedAt: timestamp('started_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

export const practiceQuestionResults = pgTable('practice_question_results', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => practiceSessions.id, { onDelete: 'cascade' })
    .notNull(),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  wrongAttempts: integer('wrong_attempts').notNull().default(0),
  wrongOptionIds: jsonb('wrong_option_ids').$type<string[]>().notNull().default([]),
  isCorrectFinal: boolean('is_correct_final').notNull().default(false),
  timeSpentSeconds: integer('time_spent_seconds').default(0).notNull(),
  order: integer('order').notNull().default(0),
});

export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
  sequentialLock: boolean('sequential_lock').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const topics = pgTable('topics', {
  id: serial('id').primaryKey(),
  courseId: integer('course_id')
    .references(() => courses.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  order: integer('order').notNull().default(0),
});

export const lessons = pgTable('lessons', {
  id: serial('id').primaryKey(),
  topicId: integer('topic_id')
    .references(() => topics.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  type: text('type').notNull().default('THEORY'), // 'THEORY' | 'PRACTICE' | 'EXAM' | 'INTERACTIVE'
  contentText: text('content_text'),
  contentUrl: text('content_url'),
  examId: integer('exam_id').references(() => exams.id, { onDelete: 'set null' }),
  order: integer('order').notNull().default(0),
});

export const lessonProgress = pgTable(
  'lesson_progress',
  {
    id: serial('id').primaryKey(),
    lessonId: integer('lesson_id')
      .references(() => lessons.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('NOT_STARTED'), // 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'
    completedAt: timestamp('completed_at'),
  },
  (table) => [uniqueIndex('lesson_progress_unique_idx').on(table.lessonId, table.studentId)],
);

export const parentLinks = pgTable('parent_links', {
  id: serial('id').primaryKey(),
  parentId: integer('parent_id').references(() => users.id, { onDelete: 'cascade' }),
  studentId: integer('student_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  inviteCode: text('invite_code').unique(),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'APPROVED'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull().default('GENERAL'), // 'DEADLINE_24H' | 'DEADLINE_1H' | 'GRADE_PUBLISHED' | 'EXAM_UPCOMING' | 'TEACHER_BROADCAST' | 'EXAM_REVIEW' | 'GENERAL'
  title: text('title').notNull(),
  body: text('body').notNull(),
  linkUrl: text('link_url'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  userEmail: text('user_email'),
  action: text('action').notNull(),
  detail: text('detail'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface GeneratedBatchConfig {
  generationMode?: 'AUTO_ALL' | 'FIXED_COUNT';
  count: number;
  questionType:
    | 'SINGLE_CHOICE'
    | 'MULTI_CHOICE'
    | 'TRUE_FALSE'
    | 'TRUE_FALSE_GROUP'
    | 'SHORT_ANSWER_NUMBER'
    | 'MIXED';
  difficulty: 'EASY' | 'MEDIUM' | 'HARD' | 'MIXED';
  scopeMode: 'FULL' | 'EXCERPT' | 'PAGES';
  pageRange?: string;
  customExcerpt?: string;
  completedChunkIndices?: number[];
  failedChunkIndices?: number[];
  totalChunks?: number;
  usedOcr?: boolean;
  extractedImages?: { id: string; url: string; label: string }[];
}

export interface GeneratedQuestionOption {
  content: string;
  isCorrect: boolean;
}

export interface GeneratedTrueFalseStatement {
  label: string;
  content: string;
  isCorrectTrue: boolean;
  explanation?: string;
}

export interface GeneratedNumericConfig {
  correctAnswer: number;
  answerFormat: 'INTEGER' | 'DECIMAL' | 'FRACTION';
  decimalPlaces?: number | null;
  tolerance?: number | null;
  unit?: string | null;
}

export const generatedBatches = pgTable('generated_batches', {
  id: serial('id').primaryKey(),
  teacherId: integer('teacher_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sourceFile: text('source_file').notNull(),
  originalFileName: text('original_file_name').notNull(),
  extractedText: text('extracted_text'),
  subjectId: integer('subject_id')
    .references(() => subjects.id, { onDelete: 'cascade' })
    .notNull(),
  chapter: text('chapter'),
  config: jsonb('config').$type<GeneratedBatchConfig>().notNull(),
  targetCount: integer('target_count').notNull().default(10),
  progressStage: text('progress_stage').notNull().default('EXTRACTING'), // 'EXTRACTING' | 'ANALYZING' | 'GENERATING' | 'DONE' | 'FAILED'
  progressMessage: text('progress_message'),
  errorMessage: text('error_message'),
  status: text('status').notNull().default('PROCESSING'), // 'PROCESSING' | 'DONE' | 'FAILED'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const generatedQuestions = pgTable('generated_questions', {
  id: serial('id').primaryKey(),
  batchId: integer('batch_id')
    .references(() => generatedBatches.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  imageUrl: text('image_url'),
  type: text('type').notNull().default('SINGLE_CHOICE'), // 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TRUE_FALSE' | 'TRUE_FALSE_GROUP' | 'SHORT_ANSWER_NUMBER'
  difficulty: text('difficulty').notNull().default('MEDIUM'), // 'EASY' | 'MEDIUM' | 'HARD'
  options: jsonb('options').$type<GeneratedQuestionOption[]>().notNull().default([]),
  statements: jsonb('statements').$type<GeneratedTrueFalseStatement[]>(),
  numericConfig: jsonb('numeric_config').$type<GeneratedNumericConfig>(),
  explanation: text('explanation'),
  groupTitle: text('group_title'),
  groupContext: text('group_context'),
  sourceExcerpt: text('source_excerpt'),
  chunkText: text('chunk_text'),
  reviewStatus: text('review_status').notNull().default('PENDING'), // 'PENDING' | 'APPROVED' | 'REJECTED' | 'EDITED'
  savedQuestionId: integer('saved_question_id').references(() => questions.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= MODULE M: Adaptive Learning / Knowledge Map =================
export const skillTags = pgTable(
  'skill_tags',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('skill_tags_subject_name_idx').on(table.subjectId, table.name)],
);

export const questionSkills = pgTable(
  'question_skills',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    skillTagId: integer('skill_tag_id')
      .references(() => skillTags.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [uniqueIndex('question_skills_unique_idx').on(table.questionId, table.skillTagId)],
);

export const studentMastery = pgTable(
  'student_mastery',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    skillTagId: integer('skill_tag_id')
      .references(() => skillTags.id, { onDelete: 'cascade' })
      .notNull(),
    masteryScore: doublePrecision('mastery_score').notNull().default(50),
    attemptsCount: integer('attempts_count').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    lastUpdated: timestamp('last_updated').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('student_mastery_unique_idx').on(table.studentId, table.skillTagId)],
);

export interface AdaptiveAttemptEntry {
  selectedValues: string[];
  isCorrect: boolean;
  wrongAttempts: number;
  answeredAt: string;
}

export const adaptivePracticeSessions = pgTable('adaptive_practice_sessions', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
  questionIds: jsonb('question_ids').$type<number[]>().notNull().default([]),
  attempts: jsonb('attempts').$type<Record<string, AdaptiveAttemptEntry>>().notNull().default({}),
  status: text('status').notNull().default('IN_PROGRESS'), // 'IN_PROGRESS' | 'COMPLETED'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

// ================= MODULE N: AI Tutor ("Explain-Why") Logs =================
export const aiTutorLogs = pgTable('ai_tutor_logs', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id').references(() => exams.id, { onDelete: 'cascade' }),
  questionId: integer('question_id')
    .references(() => questions.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  questionAsked: text('question_asked').notNull(),
  aiResponse: text('ai_response').notNull(),
  contextMode: text('context_mode').notNull().default('PRACTICE'), // 'PRACTICE' | 'RESULT' | 'ADAPTIVE'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= MODULE O: Gamification =================
export const studentGamification = pgTable('student_gamification', {
  studentId: integer('student_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  xp: integer('xp').notNull().default(0),
  currentStreak: integer('current_streak').notNull().default(0),
  longestStreak: integer('longest_streak').notNull().default(0),
  questionsAnswered: integer('questions_answered').notNull().default(0),
  lastActiveDate: text('last_active_date'), // 'YYYY-MM-DD'
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const studentBadges = pgTable(
  'student_badges',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    badgeKey: text('badge_key').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    unlockedAt: timestamp('unlocked_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('student_badges_unique_idx').on(table.studentId, table.badgeKey)],
);

// ================= MODULE S: Teacher Collaboration =================
export const examReviews = pgTable('exam_reviews', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  reviewerId: integer('reviewer_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull(), // 'APPROVED' | 'REJECTED' | 'NEEDS_CHANGES'
  comment: text('comment'),
  reviewedAt: timestamp('reviewed_at').defaultNow().notNull(),
});

export const examComments = pgTable('exam_comments', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  questionId: integer('question_id').references(() => questions.id, { onDelete: 'cascade' }),
  authorId: integer('author_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  resolved: boolean('resolved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const examVersions = pgTable('exam_versions', {
  id: serial('id').primaryKey(),
  examId: integer('exam_id')
    .references(() => exams.id, { onDelete: 'cascade' })
    .notNull(),
  version: integer('version').notNull(),
  editedById: integer('edited_by_id').references(() => users.id, { onDelete: 'set null' }),
  summary: text('summary').notNull(),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= MODULE T: Item Analysis =================
export const questionStats = pgTable('question_stats', {
  questionId: integer('question_id')
    .primaryKey()
    .references(() => questions.id, { onDelete: 'cascade' }),
  timesUsed: integer('times_used').notNull().default(0),
  correctRate: doublePrecision('correct_rate'),
  discriminationIndex: doublePrecision('discrimination_index'),
  qualityFlag: text('quality_flag').notNull().default('INSUFFICIENT_DATA'), // 'GOOD' | 'REVIEW' | 'INSUFFICIENT_DATA'
  warningNote: text('warning_note'),
  lastCalculated: timestamp('last_calculated'),
});

// ================= MODULE V: Data Privacy Dispute Holds =================
export const proctoringDisputeHolds = pgTable('proctoring_dispute_holds', {
  id: serial('id').primaryKey(),
  submissionId: integer('submission_id')
    .references(() => submissions.id, { onDelete: 'cascade' })
    .notNull(),
  reason: text('reason').notNull(),
  active: boolean('active').notNull().default(true),
  createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organizationsRelations = relations(organizations, ({ many }) => ({
  members: many(organizationMembers),
  exams: many(exams),
}));

export const organizationMembersRelations = relations(organizationMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationMembers.orgId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [organizationMembers.userId],
    references: [users.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  classes: many(classes),
  classMemberships: many(classMembers),
  questions: many(questions),
  exams: many(exams),
  submissions: many(submissions),
  essaySubmissions: many(essaySubmissions),
  practiceSessions: many(practiceSessions),
  generatedBatches: many(generatedBatches),
  courses: many(courses),
  lessonProgress: many(lessonProgress),
  notifications: many(notifications),
  organizationMemberships: many(organizationMembers),
}));

export const subjectsRelations = relations(subjects, ({ many }) => ({
  questions: many(questions),
  exams: many(exams),
  generatedBatches: many(generatedBatches),
  courses: many(courses),
}));

export const questionsRelations = relations(questions, ({ one, many }) => ({
  subject: one(subjects, { fields: [questions.subjectId], references: [subjects.id] }),
  creator: one(users, { fields: [questions.createdBy], references: [users.id] }),
  options: many(options),
  statements: many(trueFalseStatements),
  matchingPairs: many(matchingPairs),
  hotspots: many(hotspots),
  examQuestions: many(examQuestions),
  practiceQuestionResults: many(practiceQuestionResults),
}));

export const optionsRelations = relations(options, ({ one }) => ({
  question: one(questions, { fields: [options.questionId], references: [questions.id] }),
}));

export const trueFalseStatementsRelations = relations(trueFalseStatements, ({ one }) => ({
  question: one(questions, { fields: [trueFalseStatements.questionId], references: [questions.id] }),
}));

export const matchingPairsRelations = relations(matchingPairs, ({ one }) => ({
  question: one(questions, { fields: [matchingPairs.questionId], references: [questions.id] }),
}));

export const hotspotsRelations = relations(hotspots, ({ one }) => ({
  question: one(questions, { fields: [hotspots.questionId], references: [questions.id] }),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  teacher: one(users, { fields: [classes.teacherId], references: [users.id] }),
  members: many(classMembers),
  exams: many(exams),
  courses: many(courses),
}));

export const classMembersRelations = relations(classMembers, ({ one }) => ({
  classItem: one(classes, { fields: [classMembers.classId], references: [classes.id] }),
  user: one(users, { fields: [classMembers.userId], references: [users.id] }),
}));

export const examsRelations = relations(exams, ({ one, many }) => ({
  subject: one(subjects, { fields: [exams.subjectId], references: [subjects.id] }),
  teacher: one(users, { fields: [exams.teacherId], references: [users.id] }),
  classItem: one(classes, { fields: [exams.classId], references: [classes.id] }),
  organization: one(organizations, { fields: [exams.organizationId], references: [organizations.id] }),
  questions: many(examQuestions),
  questionGroups: many(questionGroups),
  variants: many(examVariants),
  submissions: many(submissions),
  essaySubmissions: many(essaySubmissions),
  practiceSessions: many(practiceSessions),
  guestSubmitters: many(guestSubmitters),
}));

export const questionGroupsRelations = relations(questionGroups, ({ one, many }) => ({
  exam: one(exams, { fields: [questionGroups.examId], references: [exams.id] }),
  examQuestions: many(examQuestions),
}));

export const examQuestionsRelations = relations(examQuestions, ({ one }) => ({
  exam: one(exams, { fields: [examQuestions.examId], references: [exams.id] }),
  question: one(questions, { fields: [examQuestions.questionId], references: [questions.id] }),
  group: one(questionGroups, { fields: [examQuestions.groupId], references: [questionGroups.id] }),
}));

export const examVariantsRelations = relations(examVariants, ({ one }) => ({
  exam: one(exams, { fields: [examVariants.examId], references: [exams.id] }),
}));

export const guestSubmittersRelations = relations(guestSubmitters, ({ one, many }) => ({
  exam: one(exams, { fields: [guestSubmitters.examId], references: [exams.id] }),
  submissions: many(submissions),
  essaySubmissions: many(essaySubmissions),
  practiceSessions: many(practiceSessions),
}));

export const submissionsRelations = relations(submissions, ({ one, many }) => ({
  exam: one(exams, { fields: [submissions.examId], references: [exams.id] }),
  student: one(users, { fields: [submissions.studentId], references: [users.id] }),
  guestSubmitter: one(guestSubmitters, {
    fields: [submissions.guestSubmitterId],
    references: [guestSubmitters.id],
  }),
  proctoringEvents: many(proctoringEvents),
}));

export const proctoringEventsRelations = relations(proctoringEvents, ({ one }) => ({
  submission: one(submissions, {
    fields: [proctoringEvents.submissionId],
    references: [submissions.id],
  }),
}));

export const essaySubmissionsRelations = relations(essaySubmissions, ({ one }) => ({
  exam: one(exams, { fields: [essaySubmissions.examId], references: [exams.id] }),
  student: one(users, { fields: [essaySubmissions.studentId], references: [users.id] }),
  guestSubmitter: one(guestSubmitters, {
    fields: [essaySubmissions.guestSubmitterId],
    references: [guestSubmitters.id],
  }),
}));

export const practiceSessionsRelations = relations(practiceSessions, ({ one, many }) => ({
  exam: one(exams, { fields: [practiceSessions.examId], references: [exams.id] }),
  student: one(users, { fields: [practiceSessions.studentId], references: [users.id] }),
  guestSubmitter: one(guestSubmitters, {
    fields: [practiceSessions.guestSubmitterId],
    references: [guestSubmitters.id],
  }),
  questionResults: many(practiceQuestionResults),
}));

export const practiceQuestionResultsRelations = relations(practiceQuestionResults, ({ one }) => ({
  session: one(practiceSessions, {
    fields: [practiceQuestionResults.sessionId],
    references: [practiceSessions.id],
  }),
  question: one(questions, {
    fields: [practiceQuestionResults.questionId],
    references: [questions.id],
  }),
}));

export const coursesRelations = relations(courses, ({ one, many }) => ({
  subject: one(subjects, { fields: [courses.subjectId], references: [subjects.id] }),
  teacher: one(users, { fields: [courses.teacherId], references: [users.id] }),
  classItem: one(classes, { fields: [courses.classId], references: [classes.id] }),
  topics: many(topics),
}));

export const topicsRelations = relations(topics, ({ one, many }) => ({
  course: one(courses, { fields: [topics.courseId], references: [courses.id] }),
  lessons: many(lessons),
}));

export const lessonsRelations = relations(lessons, ({ one, many }) => ({
  topic: one(topics, { fields: [lessons.topicId], references: [topics.id] }),
  exam: one(exams, { fields: [lessons.examId], references: [exams.id] }),
  progress: many(lessonProgress),
}));

export const lessonProgressRelations = relations(lessonProgress, ({ one }) => ({
  lesson: one(lessons, { fields: [lessonProgress.lessonId], references: [lessons.id] }),
  student: one(users, { fields: [lessonProgress.studentId], references: [users.id] }),
}));

export const parentLinksRelations = relations(parentLinks, ({ one }) => ({
  parent: one(users, { fields: [parentLinks.parentId], references: [users.id] }),
  student: one(users, { fields: [parentLinks.studentId], references: [users.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const generatedBatchesRelations = relations(generatedBatches, ({ one, many }) => ({
  teacher: one(users, { fields: [generatedBatches.teacherId], references: [users.id] }),
  subject: one(subjects, { fields: [generatedBatches.subjectId], references: [subjects.id] }),
  generatedQuestions: many(generatedQuestions),
}));

export const generatedQuestionsRelations = relations(generatedQuestions, ({ one }) => ({
  batch: one(generatedBatches, { fields: [generatedQuestions.batchId], references: [generatedBatches.id] }),
  savedQuestion: one(questions, { fields: [generatedQuestions.savedQuestionId], references: [questions.id] }),
}));

export const skillTagsRelations = relations(skillTags, ({ one, many }) => ({
  subject: one(subjects, { fields: [skillTags.subjectId], references: [subjects.id] }),
  questionSkills: many(questionSkills),
  studentMasteries: many(studentMastery),
}));

export const questionSkillsRelations = relations(questionSkills, ({ one }) => ({
  question: one(questions, { fields: [questionSkills.questionId], references: [questions.id] }),
  skillTag: one(skillTags, { fields: [questionSkills.skillTagId], references: [skillTags.id] }),
}));

export const studentMasteryRelations = relations(studentMastery, ({ one }) => ({
  student: one(users, { fields: [studentMastery.studentId], references: [users.id] }),
  skillTag: one(skillTags, { fields: [studentMastery.skillTagId], references: [skillTags.id] }),
}));

export const studentGamificationRelations = relations(studentGamification, ({ one }) => ({
  student: one(users, { fields: [studentGamification.studentId], references: [users.id] }),
}));

export const studentBadgesRelations = relations(studentBadges, ({ one }) => ({
  student: one(users, { fields: [studentBadges.studentId], references: [users.id] }),
}));

export const examReviewsRelations = relations(examReviews, ({ one }) => ({
  exam: one(exams, { fields: [examReviews.examId], references: [exams.id] }),
  reviewer: one(users, { fields: [examReviews.reviewerId], references: [users.id] }),
}));

export const examCommentsRelations = relations(examComments, ({ one }) => ({
  exam: one(exams, { fields: [examComments.examId], references: [exams.id] }),
  question: one(questions, { fields: [examComments.questionId], references: [questions.id] }),
  author: one(users, { fields: [examComments.authorId], references: [users.id] }),
}));

export const examVersionsRelations = relations(examVersions, ({ one }) => ({
  exam: one(exams, { fields: [examVersions.examId], references: [exams.id] }),
  editedBy: one(users, { fields: [examVersions.editedById], references: [users.id] }),
}));

export const questionStatsRelations = relations(questionStats, ({ one }) => ({
  question: one(questions, { fields: [questionStats.questionId], references: [questions.id] }),
}));
