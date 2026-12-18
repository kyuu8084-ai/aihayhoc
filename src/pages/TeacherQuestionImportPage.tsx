import { useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { ArrowLeft, CheckCircle2, Download, Upload } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuthStore } from '../stores/authStore';
import { parseImportedQuestionRows, type RawImportRow } from '../utils/examLogic';

export function TeacherQuestionImportPage() {
  const navigate = useNavigate();
  const { apiFetch } = useAuthStore();

  const [rawRows, setRawRows] = useState<RawImportRow[]>([]);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [validCount, setValidCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [error, setError] = useState('');

  const handleDownloadTemplate = () => {
    const templateRows = [
      {
        'Môn học': 'Toán học',
        'Nội dung': 'Tính đạo hàm của hàm số $y = x^3 + 2x$.',
        'Loại': 'SINGLE_CHOICE',
        'Độ khó': 'EASY',
        'Chương': 'Đạo hàm',
        'Đáp án A': '$3x^2 + 2$',
        'Đáp án B': '$3x^2$',
        'Đáp án C': '$x^2 + 2$',
        'Đáp án D': '$3x + 2$',
        'Đáp án đúng': 'A',
        'Giải thích': "Áp dụng công thức $(x^n)' = n x^{n-1}$.",
      },
      {
        'Môn học': 'Tiếng Anh',
        'Nội dung': 'They ___ in Hanoi since 2020.',
        'Loại': 'FILL_BLANK',
        'Độ khó': 'MEDIUM',
        'Chương': 'Tenses',
        'Đáp án A': '',
        'Đáp án B': '',
        'Đáp án C': '',
        'Đáp án D': '',
        'Đáp án đúng': 'have lived',
        'Giải thích': 'Dùng thì hiện tại hoàn thành với since.',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MauCauHoi');
    XLSX.writeFile(wb, 'OnThi247_Mau_Nhap_Cau_Hoi.xlsx');
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setResultMsg('');
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

      const mapped: RawImportRow[] = json.map((r) => ({
        subject: String(r['Môn học'] ?? r['subject'] ?? ''),
        content: String(r['Nội dung'] ?? r['content'] ?? ''),
        type: String(r['Loại'] ?? r['type'] ?? 'SINGLE_CHOICE'),
        difficulty: String(r['Độ khó'] ?? r['difficulty'] ?? 'MEDIUM'),
        chapter: String(r['Chương'] ?? r['chapter'] ?? ''),
        optionA: String(r['Đáp án A'] ?? r['optionA'] ?? ''),
        optionB: String(r['Đáp án B'] ?? r['optionB'] ?? ''),
        optionC: String(r['Đáp án C'] ?? r['optionC'] ?? ''),
        optionD: String(r['Đáp án D'] ?? r['optionD'] ?? ''),
        correct: String(r['Đáp án đúng'] ?? r['correct'] ?? ''),
        explanation: String(r['Giải thích'] ?? r['explanation'] ?? ''),
      }));

      const parsed = parseImportedQuestionRows(mapped);
      setRawRows(mapped);
      setValidCount(parsed.valid.length);
      setPreviewErrors(parsed.errors);
    } catch {
      setError('Không thể đọc tệp Excel/CSV. Vui lòng kiểm tra định dạng.');
    }
  };

  const handleConfirmImport = async () => {
    if (rawRows.length === 0) return;
    setImporting(true);
    setError('');
    try {
      const res = await apiFetch('/api/questions/import', {
        method: 'POST',
        body: JSON.stringify({ rows: rawRows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nhập câu hỏi thất bại.');
      setResultMsg(`Đã nhập thành công ${data.importedCount} câu hỏi vào ngân hàng.`);
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        setPreviewErrors(data.errors);
      }
      if (data.importedCount > 0) {
        setTimeout(() => navigate('/teacher/questions'), 1200);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi nhập dữ liệu.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <AppShell
      title="Nhập câu hỏi từ Excel"
      breadcrumb="Ngân hàng câu hỏi / Nhập hàng loạt"
      action={
        <Link
          to="/teacher/questions"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Quay lại</span>
        </Link>
      }
    >
      <div className="max-w-3xl space-y-6">
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold">Bước 1: Tải tệp mẫu chuẩn</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sử dụng tệp Excel mẫu với các cột: Môn học, Nội dung, Loại (SINGLE_CHOICE / MULTI_CHOICE / TRUE_FALSE / FILL_BLANK), Độ khó (EASY / MEDIUM / HARD), Đáp án A-D, Đáp án đúng.
          </p>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Tải tệp mẫu Excel (.xlsx)</span>
          </button>
        </div>

        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-bold">Bước 2: Tải lên tệp câu hỏi</h2>
          <label className="flex flex-col items-center justify-center gap-2 p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
            <Upload className="w-6 h-6 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span className="text-sm font-medium">Chọn tệp .xlsx hoặc .csv từ máy tính</span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="sr-only" />
          </label>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {resultMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{resultMsg}</span>
            </div>
          )}

          {rawRows.length > 0 && (
            <div className="space-y-3 pt-2">
              <p className="text-sm font-semibold">
                Đã đọc <span className="font-mono">{rawRows.length}</span> dòng · Hợp lệ:{' '}
                <span className="font-mono text-emerald-700 dark:text-emerald-400">{validCount}</span> câu
              </p>

              {previewErrors.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  {previewErrors.map((errText, i) => (
                    <p key={i}>{errText}</p>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={importing || validCount === 0}
                onClick={handleConfirmImport}
                className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
              >
                {importing ? 'Đang nhập dữ liệu...' : `Xác nhận nhập ${validCount} câu hỏi`}
              </button>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
