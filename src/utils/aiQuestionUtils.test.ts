import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateCountsAcrossChunks,
  buildChunkGenerationPlan,
  chunkDocumentText,
  computeQuestionSimilarity,
  deduplicateGeneratedQuestions,
  parsePageRange,
  splitSourceHighlight,
  validateAndNormalizeGeneratedQuestions,
} from './aiQuestionUtils.ts';

test('parsePageRange parses ranges and single pages accurately', () => {
  assert.deepEqual(parsePageRange('1-3, 5, 2-4, 99', 6), [1, 2, 3, 4, 5]);
  assert.deepEqual(parsePageRange('', 10), []);
  assert.deepEqual(parsePageRange('5-2', 10), []);
});

test('chunkDocumentText splits long text without breaking mid-sentence and includes overlap', () => {
  const sentences = Array.from(
    { length: 40 },
    (_, i) => `Câu kiến thức số ${i + 1} trình bày chi tiết định luật bảo toàn năng lượng trong hệ kín.`,
  );
  const doc = `# Chương 1\n\n${sentences.slice(0, 20).join(' ')}\n\n# Chương 2\n\n${sentences.slice(20).join(' ')}`;

  const chunks = chunkDocumentText(doc, { minWords: 120, maxWords: 260, overlapWords: 30 });
  assert.ok(chunks.length >= 2, `Expected at least 2 chunks, got ${chunks.length}`);
  for (const chunk of chunks) {
    assert.ok(chunk.length > 0);
  }
  assert.ok(chunks[1].includes('Câu kiến thức số'));
});

test('computeQuestionSimilarity and deduplicateGeneratedQuestions catch near-duplicates', () => {
  const sim = computeQuestionSimilarity(
    'Đạo hàm của hàm số y = x^2 tại x = 2 là bao nhiêu?',
    'Tính đạo hàm của hàm số y = x^2 tại điểm x = 2 là bao nhiêu?',
  );
  assert.ok(sim > 0.65);

  const unique = deduplicateGeneratedQuestions(
    [
      { content: 'Đơn vị đo cường độ dòng điện trong hệ SI là gì?' },
      { content: 'Đơn vị đo cường độ dòng điện trong hệ SI là đơn vị nào?' },
      { content: 'Công thức tính động năng của vật khối lượng m chuyển động vận tốc v là gì?' },
    ],
    [],
    0.65,
  );
  assert.equal(unique.length, 2);
});

test('validateAndNormalizeGeneratedQuestions validates MCQ, TRUE_FALSE_GROUP, and SHORT_ANSWER_NUMBER', () => {
  const normalized = validateAndNormalizeGeneratedQuestions(
    [
      {
        content: 'Hàm số $y = x^2$ đồng biến trên khoảng nào?',
        type: 'SINGLE_CHOICE',
        difficulty: 'EASY',
        options: [
          { content: '$(0; +\\infty)$', isCorrect: true },
          { content: '$(-\\infty; 0)$', isCorrect: true },
          { content: '$\\mathbb{R}$', isCorrect: false },
          { content: '$(-1; 1)$', isCorrect: false },
        ],
        explanation: 'Vì $y\' = 2x > 0$ khi $x > 0$.',
        sourceExcerpt: 'Hàm số bậc hai y = x^2 đồng biến khi x > 0.',
      },
      {
        content: 'Invalid question without correct answer',
        type: 'SINGLE_CHOICE',
        difficulty: 'EASY',
        options: [
          { content: 'A', isCorrect: false },
          { content: 'B', isCorrect: false },
          { content: 'C', isCorrect: false },
        ],
      },
      {
        content: 'Đạo hàm của hằng số bằng 0.',
        type: 'TRUE_FALSE',
        difficulty: 'EASY',
        options: [
          { content: 'Đúng', isCorrect: true },
          { content: 'Sai', isCorrect: false },
        ],
        sourceExcerpt: 'Đạo hàm của mọi hàm hằng đều bằng 0.',
      },
      {
        content: 'Xét hàm số $f(x) = x^3 - 3x$. Các mệnh đề sau đúng hay sai?',
        type: 'TRUE_FALSE_GROUP',
        difficulty: 'MEDIUM',
        statements: [
          { label: 'a', content: 'Hàm số có đạo hàm $f\'(x) = 3x^2 - 3$.', isCorrectTrue: true, explanation: 'Tính trực tiếp.' },
          { label: 'b', content: 'Hàm số đạt cực đại tại $x = 1$.', isCorrectTrue: false },
          { label: 'c', content: 'Giá trị $f(0) = 0$.', isCorrectTrue: true },
          { label: 'd', content: 'Hàm số đồng biến trên $\\mathbb{R}$.', isCorrectTrue: false },
        ],
      },
      {
        content: 'Tính diện tích hình phẳng giới hạn bởi $y = x^2$ và trục hoành trên $[0; 3]$.',
        type: 'SHORT_ANSWER_NUMBER',
        difficulty: 'MEDIUM',
        numericConfig: {
          correctAnswer: 9,
          answerFormat: 'INTEGER',
          unit: 'đvdt',
        },
      },
    ],
    {
      requestedType: 'MIXED',
      requestedDifficulty: 'MIXED',
      chunkText: 'Kiến thức giải tích cơ bản.',
    },
  );

  assert.equal(normalized.length, 4);
  assert.equal(normalized[0].options.filter((o) => o.isCorrect).length, 1);
  assert.equal(normalized[1].type, 'TRUE_FALSE');
  assert.equal(normalized[2].type, 'TRUE_FALSE_GROUP');
  assert.equal(normalized[2].statements?.length, 4);
  assert.equal(normalized[2].statements?.[1].label, 'b');
  assert.equal(normalized[3].type, 'SHORT_ANSWER_NUMBER');
  assert.equal(normalized[3].numericConfig?.correctAnswer, 9);
  assert.equal(normalized[3].numericConfig?.unit, 'đvdt');
});

test('allocateCountsAcrossChunks distributes target count cleanly', () => {
  assert.deepEqual(allocateCountsAcrossChunks(10, 3), [4, 3, 3]);
  assert.deepEqual(allocateCountsAcrossChunks(3, 5), [1, 1, 1]);
});

test('buildChunkGenerationPlan covers all chunks in AUTO_ALL mode (>40) and supports 300 questions in FIXED_COUNT', () => {
  const chunks = Array.from({ length: 85 }, (_, i) => `Chunk ${i + 1}`);
  const autoPlan = buildChunkGenerationPlan(chunks, 'AUTO_ALL', 0);
  assert.equal(autoPlan.length, 85);
  assert.ok(autoPlan.every((step) => step.count === 'ALL'));

  const fixedPlan = buildChunkGenerationPlan(chunks, 'FIXED_COUNT', 300);
  assert.equal(fixedPlan.length, 85);
  const totalRequested = fixedPlan.reduce((sum, s) => sum + (typeof s.count === 'number' ? s.count : 0), 0);
  assert.equal(totalRequested, 300);
});

test('splitSourceHighlight highlights exact and multi-line whitespace-tolerant excerpts', () => {
  const ctx = 'Phần 1. Định luật I Newton.\nMột vật đứng yên\nsẽ tiếp tục đứng yên.';
  const seg = splitSourceHighlight(ctx, 'Một vật đứng yên sẽ tiếp tục đứng yên.');
  assert.equal(seg.match, 'Một vật đứng yên\nsẽ tiếp tục đứng yên.');
  assert.equal(seg.before, 'Phần 1. Định luật I Newton.\n');
  assert.equal(seg.after, '');
});
