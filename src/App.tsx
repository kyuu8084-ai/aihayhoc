import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import type { UserRole } from './utils/examLogic';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { StudentDashboard } from './pages/StudentDashboard';
import { JoinClassPage } from './pages/JoinClassPage';
import { ExamIntroPage } from './pages/ExamIntroPage';
import { ExamTakePage } from './pages/ExamTakePage';
import { ExamEssaySubmitPage } from './pages/ExamEssaySubmitPage';
import { ExamResultPage } from './pages/ExamResultPage';
import { PracticeTakePage } from './pages/PracticeTakePage';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { CourseViewPage } from './pages/CourseViewPage';
import { ParentDashboardPage } from './pages/ParentDashboardPage';
import { TeacherDashboard } from './pages/TeacherDashboard';
import { TeacherQuestionsPage } from './pages/TeacherQuestionsPage';
import { TeacherQuestionFormPage } from './pages/TeacherQuestionFormPage';
import { TeacherQuestionImportPage } from './pages/TeacherQuestionImportPage';
import { TeacherGenerateQuestionsPage } from './pages/TeacherGenerateQuestionsPage';
import { TeacherClassesPage } from './pages/TeacherClassesPage';
import { TeacherExamsPage } from './pages/TeacherExamsPage';
import { TeacherExamFormPage } from './pages/TeacherExamFormPage';
import { TeacherExamSharePage } from './pages/TeacherExamSharePage';
import { TeacherExamReportPage } from './pages/TeacherExamReportPage';
import { TeacherEssayGradingPage } from './pages/TeacherEssayGradingPage';
import { TeacherExamVariantsPage } from './pages/TeacherExamVariantsPage';
import { TeacherLibraryPage } from './pages/TeacherLibraryPage';
import { TeacherCoursesPage } from './pages/TeacherCoursesPage';
import { AdminPage } from './pages/AdminPage';
import { OrganizationAdminPage } from './pages/OrganizationAdminPage';
import { StudentProgressMapPage } from './pages/StudentProgressMapPage';
import { TeacherClassSkillOverviewPage } from './pages/TeacherClassSkillOverviewPage';
import { TeacherItemAnalysisPage } from './pages/TeacherItemAnalysisPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { CherryBlossomOverlay } from './components/CherryBlossomOverlay';

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles?: UserRole[];
  children: ReactNode;
}) {
  const { user, initialized, loading } = useAuthStore();

  if (!initialized || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Đang tải phiên làm việc...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const fallback =
      user.role === 'ADMIN'
        ? '/admin'
        : user.role === 'TEACHER'
          ? '/teacher/dashboard'
          : user.role === 'PARENT'
            ? '/parent/dashboard'
            : '/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return <>{children}</>;
}

export default function App() {
  const initAuth = useAuthStore((s) => s.initAuth);

  useEffect(() => {
    const unsubscribe = initAuth();
    return () => unsubscribe();
  }, [initAuth]);

  return (
    <>
      <CherryBlossomOverlay />
      <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/privacy" element={<PrivacyPolicyPage />} />

      {/* Student & Shared Authenticated Routes */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <StudentDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/join-class"
        element={
          <ProtectedRoute>
            <JoinClassPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/courses"
        element={
          <ProtectedRoute>
            <CourseViewPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/courses/:id"
        element={
          <ProtectedRoute>
            <CourseViewPage />
          </ProtectedRoute>
        }
      />
      <Route path="/exam/:id/intro" element={<ExamIntroPage />} />
      <Route path="/exam/:id/take" element={<ExamTakePage />} />
      <Route
        path="/exam/:id/essay"
        element={
          <ProtectedRoute allowedRoles={['STUDENT', 'TEACHER', 'ADMIN']}>
            <ExamEssaySubmitPage />
          </ProtectedRoute>
        }
      />
      <Route path="/exam/:id/practice" element={<PracticeTakePage />} />
      <Route path="/practice/:sessionId" element={<PracticeTakePage />} />
      <Route path="/submissions/:id/result" element={<ExamResultPage />} />
      <Route
        path="/exam/:id/result"
        element={
          <ProtectedRoute>
            <ExamResultPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/history"
        element={
          <ProtectedRoute>
            <HistoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/progress-map"
        element={
          <ProtectedRoute>
            <StudentProgressMapPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/adaptive/:sessionId"
        element={
          <ProtectedRoute>
            <StudentProgressMapPage />
          </ProtectedRoute>
        }
      />

      {/* Parent Routes */}
      <Route
        path="/parent/dashboard"
        element={
          <ProtectedRoute allowedRoles={['PARENT', 'ADMIN']}>
            <ParentDashboardPage />
          </ProtectedRoute>
        }
      />

      {/* Teacher Routes */}
      <Route
        path="/teacher/dashboard"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/questions"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherQuestionsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/questions/new"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherQuestionFormPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/questions/:id/edit"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherQuestionFormPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/questions/import"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherQuestionImportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/questions/generate-from-file"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherGenerateQuestionsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/library"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherLibraryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/courses"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherCoursesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/classes"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherClassesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/classes/:id/skill-overview"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherClassSkillOverviewPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/item-analysis"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherItemAnalysisPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherExamsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams/new"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherExamFormPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams/:id/edit"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherExamFormPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams/:id/share"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherExamSharePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams/:id/report"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherExamReportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams/:id/essay-grading"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherEssayGradingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/exams/:id/variants"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <TeacherExamVariantsPage />
          </ProtectedRoute>
        }
      />

      {/* Admin & Organization Routes */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={['ADMIN']}>
            <AdminPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/organization"
        element={
          <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
            <OrganizationAdminPage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
