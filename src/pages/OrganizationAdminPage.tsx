import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { formatDateTimeVi } from '../components/Labels';
import { useAuthStore } from '../stores/authStore';

interface OrgMember {
  id: number;
  orgId: number;
  userId: number;
  name: string;
  email: string;
  systemRole: string;
  orgRole: 'ORG_ADMIN' | 'SUBJECT_LEAD' | 'TEACHER' | 'STUDENT';
  gradeLevel: string | null;
  department: string | null;
  joinedAt: string;
}

interface ClassComparisonItem {
  classId: number;
  className: string;
  code: string;
  teacherName: string;
  studentCount: number;
  submissionCount: number;
  averageScore: number;
}

interface ApprovalExamItem {
  id: number;
  title: string;
  subjectName: string;
  teacherName: string;
  approvalStatus: 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED';
  approvalNote: string | null;
  examFormat: string;
  createdAt: string;
}

interface OrgOverviewPayload {
  organization: {
    id: number;
    name: string;
    code: string;
  };
  currentOrgRole: 'ORG_ADMIN' | 'SUBJECT_LEAD';
  summary: {
    totalMembers: number;
    teacherCount: number;
    studentCount: number;
    classCount: number;
    pendingApprovals: number;
  };
  members: OrgMember[];
  classes: { id: number; name: string; code: string }[];
  classComparison: ClassComparisonItem[];
  usageTrend: { day: string; submissions: number }[];
  approvalQueue: ApprovalExamItem[];
}

function formatOrgRoleLabel(role: string): string {
  switch (role) {
    case 'ORG_ADMIN':
      return 'Quản trị trường';
    case 'SUBJECT_LEAD':
      return 'Tổ trưởng bộ môn';
    case 'TEACHER':
      return 'Giáo viên';
    default:
      return 'Học sinh';
  }
}

export function OrganizationAdminPage() {
  const { user, apiFetch } = useAuthStore();

  const [data, setData] = useState<OrgOverviewPayload | null>(null);
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'MEMBERS' | 'APPROVALS'>('OVERVIEW');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create org form (for ADMIN if no org)
  const [orgName, setOrgName] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);

  // Add member form
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberOrgRole, setMemberOrgRole] =
    useState<'ORG_ADMIN' | 'SUBJECT_LEAD' | 'TEACHER' | 'STUDENT'>('TEACHER');
  const [memberDept, setMemberDept] = useState('');
  const [memberGrade, setMemberGrade] = useState('');
  const [memberClassId, setMemberClassId] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);

  // Approval notes
  const [approvalNotes, setApprovalNotes] = useState<Record<number, string>>({});

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/organization/overview');
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Bạn chưa thuộc Ban giám hiệu / Tổ trưởng trường học.');
      }
      setData(payload);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu trường học.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateOrg = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingOrg(true);
    setError('');
    try {
      const res = await apiFetch('/api/organization', {
        method: 'POST',
        body: JSON.stringify({ name: orgName.trim(), code: orgCode.trim().toUpperCase() }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể tạo trường học.');
      setOrgName('');
      setOrgCode('');
      setNotice('Đã khởi tạo trường học mới.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tạo trường học.');
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setAddingMember(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/organization/members', {
        method: 'POST',
        body: JSON.stringify({
          name: memberName.trim(),
          email: memberEmail.trim().toLowerCase(),
          orgRole: memberOrgRole,
          department: memberDept.trim() || null,
          gradeLevel: memberGrade.trim() || null,
          classId: memberClassId ? Number(memberClassId) : null,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể thêm thành viên.');
      setMemberName('');
      setMemberEmail('');
      setMemberDept('');
      setMemberGrade('');
      setNotice('Đã thêm thành viên vào trường học.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm thành viên.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleExcelImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingExcel(true);
    setError('');
    setNotice('');
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);

      const parsedMembers = rawRows
        .map((row) => {
          const name = String(row['name'] ?? row['HoTen'] ?? row['Họ và tên'] ?? '').trim();
          const email = String(row['email'] ?? row['Email'] ?? '').trim().toLowerCase();
          const rawRole = String(row['orgRole'] ?? row['VaiTro'] ?? row['Vai trò'] ?? 'STUDENT')
            .trim()
            .toUpperCase();
          const orgRole =
            rawRole === 'ORG_ADMIN' || rawRole === 'SUBJECT_LEAD' || rawRole === 'TEACHER'
              ? rawRole
              : 'STUDENT';
          const department = String(row['department'] ?? row['ToBoMon'] ?? '').trim() || null;
          const gradeLevel = String(row['gradeLevel'] ?? row['Khoi'] ?? '').trim() || null;
          return { name, email, orgRole, department, gradeLevel };
        })
        .filter((m) => m.name.length >= 2 && m.email.includes('@'));

      if (parsedMembers.length === 0) {
        throw new Error(
          'Tệp Excel cần có cột name (Họ và tên), email, orgRole (TEACHER/STUDENT/SUBJECT_LEAD).',
        );
      }

      const res = await apiFetch('/api/organization/members/bulk', {
        method: 'POST',
        body: JSON.stringify({ members: parsedMembers }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Lỗi nhập danh sách thành viên.');
      setNotice(`Đã nhập thành công ${payload.importedCount} thành viên từ Excel.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đọc tệp Excel.');
    } finally {
      setImportingExcel(false);
    }
  };

  const handleRemoveMember = async (id: number) => {
    setError('');
    try {
      const res = await apiFetch(`/api/organization/members/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Không thể xóa thành viên.');
      }
      setNotice('Đã gỡ thành viên khỏi trường.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xóa thành viên.');
    }
  };

  const handleApprovalDecision = async (examId: number, status: 'APPROVED' | 'REJECTED') => {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/api/organization/exams/${examId}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          note: approvalNotes[examId]?.trim() || undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Không thể cập nhật phê duyệt đề.');
      setNotice(
        status === 'APPROVED'
          ? 'Đã phê duyệt đề thi và gửi thông báo cho giáo viên.'
          : 'Đã từ chối đề thi kèm ghi chú chỉnh sửa.',
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi phê duyệt đề.');
    }
  };

  const maxTrend = Math.max(1, ...(data?.usageTrend ?? []).map((d) => d.submissions));

  return (
    <AppShell
      title={data ? data.organization.name : 'Quản trị trường học & Tổ bộ môn'}
      breadcrumb={data ? `Mã trường: ${data.organization.code}` : 'Tổ chức / Trường học'}
    >
      <div className="space-y-6">
        {error && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {loading ? (
          <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ) : !data ? (
          user?.role === 'ADMIN' ? (
            <form
              onSubmit={handleCreateOrg}
              className="max-w-lg p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <h2 className="text-base font-bold flex items-center gap-2">
                <Building2 className="w-5 h-5 text-blue-700" aria-hidden="true" />
                <span>Khởi tạo không gian Trường học / Tổ chức</span>
              </h2>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Tên trường / Trung tâm</label>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Ví dụ: Trường THPT Chuyên OnThi247"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Mã định danh trường</label>
                <input
                  type="text"
                  required
                  value={orgCode}
                  onChange={(e) => setOrgCode(e.target.value)}
                  placeholder="THPT247"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase"
                />
              </div>
              <button
                type="submit"
                disabled={creatingOrg}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
              >
                {creatingOrg ? 'Đang khởi tạo...' : 'Tạo trường học'}
              </button>
            </form>
          ) : (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <Building2 className="w-7 h-7 mx-auto text-slate-400" aria-hidden="true" />
              <p className="text-sm font-semibold">
                Tài khoản của bạn chưa được phân quyền Quản trị trường hoặc Tổ trưởng bộ môn
              </p>
              <p className="text-xs text-slate-500">
                Liên hệ quản trị viên hệ thống để được gán vào trường học.
              </p>
            </div>
          )
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('OVERVIEW')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'OVERVIEW'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Tổng quan &amp; So sánh lớp
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('MEMBERS')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'MEMBERS'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Thành viên ({data.summary.totalMembers})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('APPROVALS')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    activeTab === 'APPROVALS'
                      ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Duyệt đề thi ({data.summary.pendingApprovals} chờ duyệt)
                </button>
              </div>
              <span className="text-xs font-medium text-slate-500">
                Vai trò của bạn: <strong className="text-slate-800 dark:text-slate-200">{formatOrgRoleLabel(data.currentOrgRole)}</strong>
              </span>
            </div>

            {activeTab === 'OVERVIEW' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Giáo viên / Cán bộ</p>
                    <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                      {data.summary.teacherCount}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Học sinh thuộc trường</p>
                    <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                      {data.summary.studentCount}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Số lớp học</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                      {data.summary.classCount}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Đề chờ tổ trưởng duyệt</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                      {data.summary.pendingApprovals}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Cross-class score comparison */}
                  <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                    <h3 className="text-base font-bold">So sánh điểm trung bình giữa các lớp</h3>
                    {data.classComparison.length === 0 ? (
                      <p className="text-sm text-slate-500">Chưa có lớp học nào trong trường.</p>
                    ) : (
                      <div className="space-y-3">
                        {data.classComparison.map((cls) => {
                          const pct = Math.min(100, Math.round((cls.averageScore / 10) * 100));
                          return (
                            <div key={cls.classId} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold">
                                  {cls.className}{' '}
                                  <span className="text-slate-500 font-normal">
                                    ({cls.teacherName} · {cls.studentCount} HS · {cls.submissionCount} bài)
                                  </span>
                                </span>
                                <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                                  {cls.averageScore.toFixed(2)}
                                </span>
                              </div>
                              <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full bg-blue-700 dark:bg-blue-500 rounded-full"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* 7-day usage trend */}
                  <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                    <h3 className="text-base font-bold">Lượt nộp bài 7 ngày gần đây</h3>
                    <div className="h-44 flex items-end gap-3 pt-4 pb-1 border-b border-slate-200 dark:border-slate-800">
                      {data.usageTrend.map((d) => {
                        const pct = Math.round((d.submissions / maxTrend) * 100);
                        return (
                          <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                            <span className="text-[11px] font-mono font-bold">
                              {d.submissions}
                            </span>
                            <div className="w-full max-w-[32px] bg-slate-100 dark:bg-slate-800 rounded-t h-28 flex items-end overflow-hidden">
                              <div
                                className="w-full bg-emerald-600 rounded-t transition-all"
                                style={{ height: `${d.submissions > 0 ? Math.max(10, pct) : 0}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-mono text-slate-500">{d.day}</span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              </div>
            )}

            {activeTab === 'MEMBERS' && (
              <div className="space-y-6">
                {data.currentOrgRole === 'ORG_ADMIN' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <form
                      onSubmit={handleAddMember}
                      className="lg:col-span-8 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
                    >
                      <h3 className="text-sm font-bold flex items-center gap-1.5">
                        <Plus className="w-4 h-4 text-blue-700" aria-hidden="true" />
                        <span>Thêm thành viên vào trường</span>
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          required
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                          placeholder="Họ và tên"
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <input
                          type="email"
                          required
                          value={memberEmail}
                          onChange={(e) => setMemberEmail(e.target.value)}
                          placeholder="Email"
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <select
                          value={memberOrgRole}
                          onChange={(e) =>
                            setMemberOrgRole(e.target.value as typeof memberOrgRole)
                          }
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="TEACHER">Giáo viên</option>
                          <option value="SUBJECT_LEAD">Tổ trưởng bộ môn</option>
                          <option value="ORG_ADMIN">Quản trị trường</option>
                          <option value="STUDENT">Học sinh</option>
                        </select>
                        <input
                          type="text"
                          value={memberDept}
                          onChange={(e) => setMemberDept(e.target.value)}
                          placeholder="Tổ bộ môn (vd: Tổ Toán)"
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <input
                          type="text"
                          value={memberGrade}
                          onChange={(e) => setMemberGrade(e.target.value)}
                          placeholder="Khối lớp (vd: Khối 12)"
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <select
                          value={memberClassId}
                          onChange={(e) => setMemberClassId(e.target.value)}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="">-- Xếp vào lớp (nếu HS) --</option>
                          {data.classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={addingMember}
                        className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
                      >
                        {addingMember ? 'Đang thêm...' : 'Thêm thành viên'}
                      </button>
                    </form>

                    <div className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                      <h3 className="text-sm font-bold flex items-center gap-1.5">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                        <span>Nhập hàng loạt từ Excel (.xlsx)</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Tệp Excel gồm các cột: <code>name</code>, <code>email</code>,{' '}
                        <code>orgRole</code> (TEACHER / STUDENT / SUBJECT_LEAD),{' '}
                        <code>department</code>.
                      </p>
                      <label className="inline-flex items-center justify-center w-full gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs font-semibold">
                        <Users className="w-4 h-4" aria-hidden="true" />
                        <span>{importingExcel ? 'Đang nhập...' : 'Chọn tệp Excel (.xlsx)'}</span>
                        <input
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          onChange={handleExcelImport}
                          disabled={importingExcel}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-4">Thành viên</th>
                        <th className="py-2.5 px-3">Vai trò tổ chức</th>
                        <th className="py-2.5 px-3">Bộ môn / Khối</th>
                        <th className="py-2.5 px-3">Ngày tham gia</th>
                        {data.currentOrgRole === 'ORG_ADMIN' && (
                          <th className="py-2.5 pl-3 text-right">Thao tác</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {data.members.map((m) => (
                        <tr key={m.id}>
                          <td className="py-3 pr-4">
                            <p className="font-semibold">{m.name}</p>
                            <p className="text-xs text-slate-500">{m.email}</p>
                          </td>
                          <td className="py-3 px-3 text-xs font-semibold">
                            {formatOrgRoleLabel(m.orgRole)}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                            {[m.department, m.gradeLevel].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-500">
                            {formatDateTimeVi(m.joinedAt)}
                          </td>
                          {data.currentOrgRole === 'ORG_ADMIN' && (
                            <td className="py-3 pl-3 text-right">
                              {m.userId !== user?.id && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMember(m.id)}
                                  className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Gỡ</span>
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </div>
            )}

            {activeTab === 'APPROVALS' && (
              <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="text-base font-bold">
                  Hàng đợi kiểm duyệt đề thi cấp trường ({data.approvalQueue.length})
                </h3>
                {data.approvalQueue.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có đề thi nào được gửi duyệt trong trường.</p>
                ) : (
                  <div className="space-y-3">
                    {data.approvalQueue.map((exam) => (
                      <div
                        key={exam.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span
                              className={`font-bold ${
                                exam.approvalStatus === 'APPROVED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : exam.approvalStatus === 'REJECTED'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {exam.approvalStatus === 'APPROVED'
                                ? 'Đã duyệt'
                                : exam.approvalStatus === 'REJECTED'
                                  ? 'Từ chối'
                                  : 'Chờ duyệt'}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-500">{exam.subjectName}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-500">GV: {exam.teacherName}</span>
                          </div>
                          <p className="font-bold text-sm">{exam.title}</p>
                          {exam.approvalNote && (
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              Ghi chú duyệt: {exam.approvalNote}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={approvalNotes[exam.id] ?? ''}
                            onChange={(e) =>
                              setApprovalNotes((prev) => ({
                                ...prev,
                                [exam.id]: e.target.value,
                              }))
                            }
                            placeholder="Nhận xét / lý do (tùy chọn)"
                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-52"
                          />
                          <button
                            type="button"
                            onClick={() => handleApprovalDecision(exam.id, 'APPROVED')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Duyệt đề</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApprovalDecision(exam.id, 'REJECTED')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Từ chối</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
