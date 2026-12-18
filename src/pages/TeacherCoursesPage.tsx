import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ExternalLink, Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuthStore } from '../stores/authStore';

interface SubjectOption {
  id: number;
  name: string;
}

interface ClassOption {
  id: number;
  name: string;
}

interface ExamOption {
  id: number;
  title: string;
}

interface CourseItem {
  id: number;
  title: string;
  description: string | null;
  subjectName: string;
  className: string | null;
  sequentialLock: boolean;
  topicCount: number;
  lessonCount: number;
}

interface DraftLesson {
  title: string;
  type: 'THEORY' | 'PRACTICE' | 'EXAM' | 'INTERACTIVE';
  contentText: string;
  contentUrl: string;
  examId: string;
}

interface DraftTopic {
  title: string;
  lessons: DraftLesson[];
}

export function TeacherCoursesPage() {
  const { apiFetch } = useAuthStore();

  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Builder state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [classId, setClassId] = useState('');
  const [sequentialLock, setSequentialLock] = useState(true);
  const [topics, setTopics] = useState<DraftTopic[]>([
    {
      title: 'Chuyên đề 1: Kiến thức nền tảng',
      lessons: [
        {
          title: 'Bài 1: Lý thuyết trọng tâm',
          type: 'THEORY',
          contentText: '',
          contentUrl: '',
          examId: '',
        },
      ],
    },
  ]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cRes, sRes, clRes, exRes] = await Promise.all([
        apiFetch('/api/courses'),
        apiFetch('/api/subjects'),
        apiFetch('/api/classes'),
        apiFetch('/api/exams'),
      ]);
      const [cData, sData, clData, exData] = await Promise.all([
        cRes.json(),
        sRes.json(),
        clRes.json(),
        exRes.json(),
      ]);
      setCourses(cData.courses ?? []);
      const subs: SubjectOption[] = sData.subjects ?? [];
      setSubjects(subs);
      if (subs[0] && !subjectId) setSubjectId(String(subs[0].id));
      setClasses(clData.classes ?? []);
      setExams(exData.exams ?? []);
    } catch {
      setError('Không thể tải dữ liệu khóa học.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddTopic = () => {
    setTopics((prev) => [
      ...prev,
      {
        title: `Chuyên đề ${prev.length + 1}`,
        lessons: [
          {
            title: 'Bài học mới',
            type: 'THEORY',
            contentText: '',
            contentUrl: '',
            examId: '',
          },
        ],
      },
    ]);
  };

  const handleAddLesson = (tIdx: number) => {
    setTopics((prev) =>
      prev.map((t, idx) =>
        idx === tIdx
          ? {
              ...t,
              lessons: [
                ...t.lessons,
                {
                  title: `Bài ${t.lessons.length + 1}`,
                  type: 'THEORY',
                  contentText: '',
                  contentUrl: '',
                  examId: '',
                },
              ],
            }
          : t,
      ),
    );
  };

  const handleCreateCourse = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!title.trim() || !subjectId) {
      setError('Vui lòng nhập tên khóa học và chọn môn học.');
      return;
    }

    setCreating(true);
    try {
      const res = await apiFetch('/api/courses', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          subjectId: Number(subjectId),
          classId: classId ? Number(classId) : null,
          sequentialLock,
          topics: topics.map((t) => ({
            title: t.title.trim(),
            lessons: t.lessons.map((l) => ({
              title: l.title.trim(),
              type: l.type,
              contentText: l.contentText.trim() || null,
              contentUrl: l.contentUrl.trim() || null,
              examId: l.examId ? Number(l.examId) : null,
            })),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo khóa học.');

      setTitle('');
      setDescription('');
      setShowBuilder(false);
      setSuccessMsg('Đã tạo khóa học mới thành công.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo khóa học.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteCourse = async (id: number) => {
    try {
      const res = await apiFetch(`/api/courses/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Không thể xóa khóa học.');
      }
      setCourses((prev) => prev.filter((c) => c.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xóa khóa học.');
    }
  };

  return (
    <AppShell
      title="Khóa học & Lộ trình học tập"
      breadcrumb="Giáo viên / Khóa học"
      action={
        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{showBuilder ? 'Đóng trình tạo' : 'Tạo khóa học'}</span>
        </button>
      }
    >
      <div className="space-y-6">
        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
            {successMsg}
          </div>
        )}

        {showBuilder && (
          <form
            onSubmit={handleCreateCourse}
            className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6"
          >
            <h2 className="text-base font-bold">Thiết kế lộ trình khóa học mới</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-sm font-medium">Tên khóa học</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ví dụ: Lộ trình ôn thi THPT Quốc gia môn Toán"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Môn học</label>
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Giao cho lớp (tùy chọn)</label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Công khai cho tất cả học sinh</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-sm font-medium">Mô tả khóa học</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mục tiêu, cấu trúc chuyên đề và hướng dẫn học tập..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <label className="md:col-span-2 inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={sequentialLock}
                  onChange={(e) => setSequentialLock(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Khóa tuần tự: học sinh phải hoàn thành bài trước mới mở khóa bài tiếp theo</span>
              </label>
            </div>

            {/* Topics & Lessons Builder */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">Nội dung chuyên đề &amp; bài học</h3>
                <button
                  type="button"
                  onClick={handleAddTopic}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Thêm chuyên đề</span>
                </button>
              </div>

              {topics.map((topic, tIdx) => (
                <div
                  key={tIdx}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={topic.title}
                      onChange={(e) =>
                        setTopics((prev) =>
                          prev.map((tp, idx) =>
                            idx === tIdx ? { ...tp, title: e.target.value } : tp,
                          ),
                        )
                      }
                      placeholder="Tên chuyên đề"
                      className="flex-1 px-3 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    {topics.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setTopics((prev) => prev.filter((_, idx) => idx !== tIdx))
                        }
                        className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                        aria-label="Xóa chuyên đề"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5 pl-2 sm:pl-4 border-l-2 border-slate-200 dark:border-slate-800">
                    {topic.lessons.map((lesson, lIdx) => (
                      <div
                        key={lIdx}
                        className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <input
                            type="text"
                            required
                            value={lesson.title}
                            onChange={(e) =>
                              setTopics((prev) =>
                                prev.map((tp, idx) =>
                                  idx === tIdx
                                    ? {
                                        ...tp,
                                        lessons: tp.lessons.map((ls, li) =>
                                          li === lIdx ? { ...ls, title: e.target.value } : ls,
                                        ),
                                      }
                                    : tp,
                                ),
                              )
                            }
                            placeholder="Tên bài học"
                            className="sm:col-span-7 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <select
                            value={lesson.type}
                            onChange={(e) =>
                              setTopics((prev) =>
                                prev.map((tp, idx) =>
                                  idx === tIdx
                                    ? {
                                        ...tp,
                                        lessons: tp.lessons.map((ls, li) =>
                                          li === lIdx
                                            ? {
                                                ...ls,
                                                type: e.target.value as DraftLesson['type'],
                                              }
                                            : ls,
                                        ),
                                      }
                                    : tp,
                                ),
                              )
                            }
                            className="sm:col-span-4 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="THEORY">Lý thuyết / Video</option>
                            <option value="PRACTICE">Luyện tập</option>
                            <option value="EXAM">Bài kiểm tra</option>
                            <option value="INTERACTIVE">Tương tác</option>
                          </select>
                          {topic.lessons.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setTopics((prev) =>
                                  prev.map((tp, idx) =>
                                    idx === tIdx
                                      ? {
                                          ...tp,
                                          lessons: tp.lessons.filter((_, li) => li !== lIdx),
                                        }
                                      : tp,
                                  ),
                                )
                              }
                              className="sm:col-span-1 flex items-center justify-center p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                              aria-label="Xóa bài học"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="url"
                            value={lesson.contentUrl}
                            onChange={(e) =>
                              setTopics((prev) =>
                                prev.map((tp, idx) =>
                                  idx === tIdx
                                    ? {
                                        ...tp,
                                        lessons: tp.lessons.map((ls, li) =>
                                          li === lIdx ? { ...ls, contentUrl: e.target.value } : ls,
                                        ),
                                      }
                                    : tp,
                                ),
                              )
                            }
                            placeholder="Link video YouTube / MP4 (tùy chọn)"
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <select
                            value={lesson.examId}
                            onChange={(e) =>
                              setTopics((prev) =>
                                prev.map((tp, idx) =>
                                  idx === tIdx
                                    ? {
                                        ...tp,
                                        lessons: tp.lessons.map((ls, li) =>
                                          li === lIdx ? { ...ls, examId: e.target.value } : ls,
                                        ),
                                      }
                                    : tp,
                                ),
                              )
                            }
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="">-- Không gắn đề kiểm tra --</option>
                            {exams.map((ex) => (
                              <option key={ex.id} value={ex.id}>
                                {ex.title}
                              </option>
                            ))}
                          </select>
                        </div>

                        <textarea
                          rows={2}
                          value={lesson.contentText}
                          onChange={(e) =>
                            setTopics((prev) =>
                              prev.map((tp, idx) =>
                                idx === tIdx
                                  ? {
                                      ...tp,
                                      lessons: tp.lessons.map((ls, li) =>
                                        li === lIdx ? { ...ls, contentText: e.target.value } : ls,
                                      ),
                                    }
                                  : tp,
                              ),
                            )
                          }
                          placeholder="Nội dung lý thuyết / ghi chú bài giảng (hỗ trợ LaTeX $...$)..."
                          className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddLesson(tIdx)}
                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      + Thêm bài học vào chuyên đề này
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
              >
                {creating ? 'Đang lưu khóa học...' : 'Lưu khóa học'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-32 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="p-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
            <BookOpen className="w-7 h-7 mx-auto text-slate-400" aria-hidden="true" />
            <p className="text-sm font-semibold">Chưa có khóa học nào</p>
            <p className="text-xs text-slate-500">
              Bấm &ldquo;Tạo khóa học&rdquo; để xây dựng lộ trình gồm các chuyên đề và bài học tuần tự.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courses.map((course) => (
              <article
                key={course.id}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {course.subjectName} · {course.className || 'Công khai'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium">
                      {course.sequentialLock ? (
                        <>
                          <Lock className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                          <span>Mở tuần tự</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          <span>Học tự do</span>
                        </>
                      )}
                    </span>
                  </div>

                  <h3 className="text-base font-bold">{course.title}</h3>
                  {course.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {course.description}
                    </p>
                  )}
                  <p className="text-xs font-mono text-slate-500 pt-1">
                    {course.topicCount} chuyên đề · {course.lessonCount} bài học
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <Link
                    to={`/courses/${course.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Xem giao diện học</span>
                  </Link>

                  {confirmDeleteId === course.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDeleteCourse(course.id)}
                        className="px-2.5 py-1 rounded bg-red-600 text-white text-xs font-semibold"
                      >
                        Xác nhận xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-xs text-slate-500"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(course.id)}
                      className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Xóa</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
