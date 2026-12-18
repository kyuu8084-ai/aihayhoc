import { GoogleGenAI } from '@google/genai';
import {
  validateAndNormalizeGeneratedQuestions,
  type AiDifficultyRequest,
  type AiQuestionTypeRequest,
  type NormalizedGeneratedQuestion,
} from '../utils/aiQuestionUtils.ts';

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error(
      'Máy chủ chưa cấu hình GEMINI_API_KEY. Vui lòng thêm GEMINI_API_KEY trong phần Secrets để sử dụng tính năng tạo câu hỏi bằng AI.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 25000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const GENERATED_QUESTIONS_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          content: { type: 'string' },
          type: {
            type: 'string',
            enum: [
              'SINGLE_CHOICE',
              'MULTI_CHOICE',
              'TRUE_FALSE',
              'TRUE_FALSE_GROUP',
              'SHORT_ANSWER_NUMBER',
            ],
          },
          difficulty: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                content: { type: 'string' },
                isCorrect: { type: 'boolean' },
              },
              required: ['content', 'isCorrect'],
            },
          },
          statements: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                content: { type: 'string' },
                isCorrectTrue: { type: 'boolean' },
                explanation: { type: 'string' },
              },
              required: ['label', 'content', 'isCorrectTrue'],
            },
          },
          numericConfig: {
            type: 'object',
            properties: {
              correctAnswer: { type: 'number' },
              answerFormat: { type: 'string', enum: ['INTEGER', 'DECIMAL', 'FRACTION'] },
              decimalPlaces: { type: 'integer' },
              tolerance: { type: 'number' },
              unit: { type: 'string' },
            },
            required: ['correctAnswer', 'answerFormat'],
          },
          explanation: { type: 'string' },
          sourceExcerpt: { type: 'string' },
        },
        required: ['content', 'type', 'difficulty', 'explanation', 'sourceExcerpt'],
      },
    },
  },
  required: ['questions'],
};

const SYSTEM_PROMPT = `Bạn là chuyên gia giáo dục và biên soạn đề thi trắc nghiệm chuẩn chương trình Việt Nam (bao gồm định dạng thi tốt nghiệp THPT 2025).
Nhiệm vụ của bạn là đọc đoạn tài liệu học tập được cung cấp và tạo ra các câu hỏi chất lượng cao bám sát hoàn toàn nội dung tài liệu.

QUY TẮC BẮT BUỘC:
1. Chỉ dựa vào thông tin có trong đoạn tài liệu nguồn, KHÔNG bịa đặt kiến thức ngoài tài liệu.
2. Câu hỏi rõ ràng, chuẩn tiếng Việt học thuật. Nếu có công thức toán học/vật lý/hóa học, bọc công thức bằng LaTeX $...$.
3. Với loại SINGLE_CHOICE: tạo đúng 4 đáp án trong "options", chỉ có ĐÚNG 1 đáp án có "isCorrect": true, 3 đáp án nhiễu có tính hợp lý cao.
4. Với loại MULTI_CHOICE: tạo đúng 4 đáp án trong "options", có từ 2 đến 3 đáp án có "isCorrect": true.
5. Với loại TRUE_FALSE: câu hỏi là một phát biểu/nhận định rõ ràng, tạo đúng 2 đáp án là "Đúng" và "Sai" trong "options" với 1 đáp án "isCorrect": true.
6. Với loại TRUE_FALSE_GROUP: tạo 1 câu dẫn ngữ cảnh/bài toán kèm đúng 4 mệnh đề (a, b, c, d) trong "statements", mỗi mệnh đề độc lập có "isCorrectTrue" là true (Đúng) hoặc false (Sai) kèm giải thích ngắn ở "explanation". Để "options" là mảng rỗng [].
7. Với loại SHORT_ANSWER_NUMBER: câu hỏi yêu cầu tính ra 1 con số cụ thể (nguyên, thập phân, hoặc phân số), trả về đáp án số chuẩn xác trong "numericConfig" (correctAnswer là số thực, answerFormat là INTEGER | DECIMAL | FRACTION, kèm decimalPlaces, tolerance, unit nếu có). Để "options" là mảng rỗng [].
8. Trường "type" chỉ nhận giá trị: "SINGLE_CHOICE", "MULTI_CHOICE", "TRUE_FALSE", "TRUE_FALSE_GROUP", hoặc "SHORT_ANSWER_NUMBER".
9. Trường "difficulty" chỉ nhận giá trị: "EASY", "MEDIUM", hoặc "HARD".
10. Trường "explanation" giải thích ngắn gọn, chính xác vì sao đáp án đúng được chọn.
11. Trường "sourceExcerpt" phải trích nguyên văn 1-3 câu từ đoạn tài liệu nguồn chứng minh cho câu hỏi và đáp án.
12. Không trùng lặp ý với các câu hỏi đã có trước đó.`;

function describeRequestedType(type: AiQuestionTypeRequest): string {
  switch (type) {
    case 'SINGLE_CHOICE':
      return 'Chỉ tạo câu hỏi một đáp án đúng (SINGLE_CHOICE).';
    case 'MULTI_CHOICE':
      return 'Chỉ tạo câu hỏi nhiều đáp án đúng (MULTI_CHOICE, ít nhất 2 đáp án đúng mỗi câu).';
    case 'TRUE_FALSE':
      return 'Chỉ tạo câu hỏi Đúng / Sai đơn (TRUE_FALSE, gồm 2 lựa chọn "Đúng" và "Sai").';
    case 'TRUE_FALSE_GROUP':
      return 'Chỉ tạo câu hỏi Đúng / Sai nhiều ý (TRUE_FALSE_GROUP chuẩn THPT 2025: 1 câu dẫn kèm 4 mệnh đề a, b, c, d độc lập).';
    case 'SHORT_ANSWER_NUMBER':
      return 'Chỉ tạo câu hỏi Trả lời ngắn dạng số (SHORT_ANSWER_NUMBER: học sinh tự điền kết quả số vào ô, trả về numericConfig với correctAnswer chuẩn xác).';
    case 'MIXED':
      return 'Tạo hỗn hợp các dạng câu hỏi: khoảng 50% SINGLE_CHOICE, 15% MULTI_CHOICE, 20% TRUE_FALSE_GROUP (4 ý a,b,c,d), 15% SHORT_ANSWER_NUMBER (điền số).';
  }
}

function describeRequestedDifficulty(difficulty: AiDifficultyRequest): string {
  switch (difficulty) {
    case 'EASY':
      return 'Tất cả câu hỏi ở mức độ Dễ (EASY - nhận biết, ghi nhớ trực tiếp).';
    case 'MEDIUM':
      return 'Tất cả câu hỏi ở mức độ Trung bình (MEDIUM - thông hiểu, vận dụng ngắn).';
    case 'HARD':
      return 'Tất cả câu hỏi ở mức độ Khó (HARD - vận dụng cao, tổng hợp, phân tích sâu).';
    case 'MIXED':
      return 'Phân bổ độ khó hỗn hợp: khoảng 40% EASY, 40% MEDIUM, 20% HARD.';
  }
}

function parseJsonResponse(outputText: string | undefined): unknown {
  if (!outputText || !outputText.trim()) {
    throw new Error('Mô hình AI không trả về dữ liệu câu hỏi.');
  }
  const cleaned = outputText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function formatGeminiError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (message.includes('503') || lower.includes('high demand') || lower.includes('unavailable')) {
    return new Error('Dịch vụ AI đang có lượng truy cập cao tạm thời (503). Vui lòng thử lại sau ít phút.');
  }
  if (message.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    return new Error('Hệ thống AI đang quá tải hoặc vượt hạn mức tạm thời. Vui lòng thử lại sau ít phút.');
  }
  if (message.includes('401') || message.includes('403') || lower.includes('api key')) {
    return new Error('Khóa API Gemini không hợp lệ hoặc chưa được cấp quyền.');
  }
  return error instanceof Error ? error : new Error('Lỗi khi gọi dịch vụ AI tạo câu hỏi.');
}

function isTransientGeminiError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('429') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('timed out')
  );
}

async function withModelFallback<T>(
  fn: (modelName: string) => Promise<T>,
  maxRetriesPerModel = 1,
): Promise<T> {
  const models = [PRIMARY_MODEL, FALLBACK_MODEL];
  let lastError: unknown;

  for (const model of models) {
    for (let attempt = 0; attempt <= maxRetriesPerModel; attempt++) {
      try {
        return await fn(model);
      } catch (err) {
        lastError = err;
        if (attempt < maxRetriesPerModel && isTransientGeminiError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
          continue;
        }
        if (isTransientGeminiError(err)) {
          break;
        }
        throw formatGeminiError(err);
      }
    }
  }
  throw formatGeminiError(lastError);
}

export async function extractTextFromScannedPdfWithGemini(buffer: Buffer): Promise<string> {
  const ai = getAiClient();
  return withModelFallback(async (model) => {
    const interaction = await ai.interactions.create({
      model,
      store: false,
      input: [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: buffer.toString('base64'),
        },
        {
          type: 'text',
          text: 'Hãy OCR và trích xuất toàn bộ nội dung chữ trong tài liệu PDF này giữ nguyên bố cục tiêu đề và đoạn văn tiếng Việt (nếu có công thức toán lý hóa hãy viết bằng LaTeX $...$). Chỉ trả về văn bản trích xuất thuần túy, không thêm lời bình.',
        },
      ],
    });
    return (interaction.output_text ?? '').trim();
  });
}

export async function generateQuestionsFromChunk(params: {
  chunkText: string;
  count: number | 'ALL';
  subjectName: string;
  chapter?: string | null;
  questionType: AiQuestionTypeRequest;
  difficulty: AiDifficultyRequest;
  existingQuestionContents?: string[];
}): Promise<NormalizedGeneratedQuestion[]> {
  const ai = getAiClient();

  const existingHint =
    params.existingQuestionContents && params.existingQuestionContents.length > 0
      ? `\n\nDANH SÁCH CÂU HỎI ĐÃ TẠO (KHÔNG ĐƯỢC LẶP LẠI Ý):\n${params.existingQuestionContents
          .slice(-30)
          .map((c, idx) => `${idx + 1}. ${c}`)
          .join('\n')}`
      : '';

  const countInstruction =
    params.count === 'ALL'
      ? `Số lượng câu hỏi: TẠO HẾT TẤT CẢ các câu hỏi trắc nghiệm có thể khai thác từ đoạn tài liệu này (KHÔNG bỏ sót bất kỳ định nghĩa, công thức, định luật hay ý chính nào; nếu đoạn văn bản đã chứa sẵn danh sách câu hỏi/bài tập thì trích xuất và chuẩn hóa ĐẦY ĐỦ toàn bộ mọi câu hỏi có trong đoạn này).`
      : `Số lượng câu hỏi cần tạo từ đoạn văn bản này: ${params.count} câu.`;

  const endingInstruction =
    params.count === 'ALL'
      ? `Hãy tạo đầy đủ toàn bộ câu hỏi chất lượng cao bao phủ trọn vẹn mọi kiến thức quan trọng trong đoạn tài liệu trên.`
      : `Hãy tạo tối đa ${params.count} câu hỏi chất lượng cao (nếu đoạn văn bản ngắn không đủ kiến thức để tạo đủ ${params.count} câu khác biệt, chỉ tạo số câu thực sự có ý nghĩa).`;

  const userPrompt = `Môn học: ${params.subjectName}${params.chapter ? `\nChương/Chuyên đề: ${params.chapter}` : ''}
${countInstruction}
Yêu cầu dạng câu hỏi: ${describeRequestedType(params.questionType)}
Yêu cầu độ khó: ${describeRequestedDifficulty(params.difficulty)}${existingHint}

NỘI DUNG TÀI LIỆU NGUỒN:
"""
${params.chunkText}
"""

${endingInstruction}`;

  return withModelFallback(async (model) => {
    const interaction = await ai.interactions.create({
      model,
      store: false,
      system_instruction: SYSTEM_PROMPT,
      input: userPrompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GENERATED_QUESTIONS_SCHEMA,
      },
    });

    const parsed = parseJsonResponse(interaction.output_text) as { questions?: unknown[] };
    const rawItems = Array.isArray(parsed?.questions) ? parsed.questions : [];
    return validateAndNormalizeGeneratedQuestions(rawItems, {
      requestedType: params.questionType,
      requestedDifficulty: params.difficulty,
      chunkText: params.chunkText,
    });
  });
}

export async function regenerateSingleQuestionFromChunk(params: {
  chunkText: string;
  subjectName: string;
  chapter?: string | null;
  questionType: AiQuestionTypeRequest;
  difficulty: AiDifficultyRequest;
  previousContent: string;
  otherContents: string[];
}): Promise<NormalizedGeneratedQuestion | null> {
  const ai = getAiClient();

  const avoidList = [params.previousContent, ...params.otherContents]
    .filter(Boolean)
    .slice(-20)
    .map((c, idx) => `${idx + 1}. ${c}`)
    .join('\n');

  const prompt = `Môn học: ${params.subjectName}${params.chapter ? `\nChương/Chuyên đề: ${params.chapter}` : ''}
Hãy tạo ĐÚNG 1 câu hỏi hoàn toàn MỚI và KHÁC BIỆT để thay thế câu hỏi cũ.
Yêu cầu dạng câu hỏi: ${describeRequestedType(params.questionType)}
Yêu cầu độ khó: ${describeRequestedDifficulty(params.difficulty)}

KHÔNG ĐƯỢC TRÙNG Ý VỚI CÁC CÂU SAU:
${avoidList}

NỘI DUNG TÀI LIỆU NGUỒN:
"""
${params.chunkText}
"""`;

  return withModelFallback(async (model) => {
    const interaction = await ai.interactions.create({
      model,
      store: false,
      system_instruction: SYSTEM_PROMPT,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GENERATED_QUESTIONS_SCHEMA,
      },
    });

    const parsed = parseJsonResponse(interaction.output_text) as { questions?: unknown[] };
    const rawItems = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const normalized = validateAndNormalizeGeneratedQuestions(rawItems, {
      requestedType: params.questionType,
      requestedDifficulty: params.difficulty,
      chunkText: params.chunkText,
    });
    return normalized[0] ?? null;
  });
}

export interface EssayGradingRubricInput {
  id: string;
  title: string;
  maxPoints: number;
  description?: string;
}

export interface EssayAiGradingOutput {
  ocrText: string;
  suggestedScore: number;
  suggestedFeedback: string;
  rubricBreakdown: {
    criterionId: string;
    title: string;
    suggestedPoints: number;
    maxPoints: number;
    comment: string;
  }[];
}

const ESSAY_GRADING_SCHEMA = {
  type: 'object',
  properties: {
    ocrText: { type: 'string' },
    suggestedScore: { type: 'number' },
    suggestedFeedback: { type: 'string' },
    rubricBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterionId: { type: 'string' },
          title: { type: 'string' },
          suggestedPoints: { type: 'number' },
          maxPoints: { type: 'number' },
          comment: { type: 'string' },
        },
        required: ['criterionId', 'title', 'suggestedPoints', 'maxPoints', 'comment'],
      },
    },
  },
  required: ['ocrText', 'suggestedScore', 'suggestedFeedback', 'rubricBreakdown'],
};

export async function gradeHandwrittenEssayWithGemini(params: {
  images: { mimeType: string; base64Data: string }[];
  essayPrompt: string;
  sampleAnswer?: string | null;
  rubric: EssayGradingRubricInput[];
  maxScore: number;
}): Promise<EssayAiGradingOutput> {
  if (params.images.length === 0) {
    throw new Error('Không có ảnh bài làm để AI nhận diện OCR.');
  }
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) {
    throw new Error('Máy chủ chưa cấu hình GEMINI_API_KEY để chạy OCR & AI chấm bài.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 45000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const rubricText =
    params.rubric.length > 0
      ? params.rubric
          .map(
            (r) =>
              `- [${r.id}] ${r.title} (Tối đa ${r.maxPoints} điểm)${r.description ? `: ${r.description}` : ''}`,
          )
          .join('\n')
      : `- [total] Đánh giá tổng thể nội dung, lập luận và trình bày (Tối đa ${params.maxScore} điểm)`;

  const promptText = `Bạn là giáo viên giàu kinh nghiệm đang thực hiện:
1) OCR CHÍNH XÁC toàn bộ nội dung chữ viết tay (hoặc văn bản trong ảnh) bằng tiếng Việt từ các trang bài làm dưới đây (nếu có công thức Toán/Lý/Hóa hãy viết bằng LaTeX $...$).
2) Đối chiếu bài làm với đề bài, đáp án mẫu và biểu điểm (rubric) để đề xuất điểm số khách quan và nhận xét chi tiết cho từng tiêu chí.

ĐỀ BÀI TỰ LUẬN (Thang điểm ${params.maxScore}):
${params.essayPrompt || 'Bài làm tự luận'}

${params.sampleAnswer ? `ĐÁP ÁN MẪU / HƯỚNG DẪN CHẤM:\n${params.sampleAnswer}\n` : ''}
BIỂU ĐIỂM RUBRIC:
${rubricText}

YÊU CẦU ĐẦU RA JSON:
- ocrText: Toàn bộ văn bản OCR đọc được từ các trang ảnh (đánh số Trang 1, Trang 2... nếu nhiều trang).
- rubricBreakdown: Mảng chấm từng tiêu chí khớp ID & maxPoints ở trên, với suggestedPoints (không vượt quá maxPoints, >= 0) và comment ngắn gọn chỉ rõ phần làm được hoặc thiếu sót.
- suggestedScore: Tổng điểm đề xuất (tổng các suggestedPoints, làm tròn 0.25, tối đa ${params.maxScore}).
- suggestedFeedback: Nhận xét tổng quan mang tính xây dựng giúp học sinh tiến bộ.`;

  const inputParts: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [
    ...params.images.map((img) => ({
      type: 'image' as const,
      mime_type: img.mimeType,
      data: img.base64Data,
    })),
    { type: 'text' as const, text: promptText },
  ];

  // Prefer gemini-4-hydrogen for multimodal handwritten OCR + rubric reasoning
  const models = [FALLBACK_MODEL, PRIMARY_MODEL];
  let lastError: unknown;
  for (const model of models) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        input: inputParts,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ESSAY_GRADING_SCHEMA,
        },
      });
      const parsed = parseJsonResponse(interaction.output_text) as Partial<EssayAiGradingOutput>;
      const rawScore = Number(parsed?.suggestedScore ?? 0);
      const boundedScore = Number.isFinite(rawScore)
        ? Math.max(0, Math.min(params.maxScore, Math.round(rawScore * 4) / 4))
        : 0;

      const normalizedBreakdown = Array.isArray(parsed?.rubricBreakdown)
        ? parsed.rubricBreakdown.map((item, idx) => {
            const fallbackRule = params.rubric[idx];
            const maxPts = Number(fallbackRule?.maxPoints ?? item.maxPoints ?? params.maxScore);
            const pts = Number(item.suggestedPoints ?? 0);
            return {
              criterionId: String(item.criterionId || fallbackRule?.id || `c${idx + 1}`),
              title: String(item.title || fallbackRule?.title || `Tiêu chí ${idx + 1}`),
              maxPoints: maxPts,
              suggestedPoints: Math.max(0, Math.min(maxPts, Math.round(pts * 4) / 4)),
              comment: String(item.comment ?? ''),
            };
          })
        : [];

      return {
        ocrText: String(parsed?.ocrText ?? '').trim(),
        suggestedScore: boundedScore,
        suggestedFeedback: String(parsed?.suggestedFeedback ?? '').trim(),
        rubricBreakdown: normalizedBreakdown,
      };
    } catch (err) {
      lastError = err;
      if (isTransientGeminiError(err)) {
        continue;
      }
      throw formatGeminiError(err);
    }
  }
  throw formatGeminiError(lastError);
}

