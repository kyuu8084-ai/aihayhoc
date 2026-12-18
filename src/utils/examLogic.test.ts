import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRetryRoundQuestionIds,
  buildScoreDistribution,
  buildShuffledExamOrder,
  canRevealAnswers,
  checkSingleQuestionAttempt,
  computeTrustScore,
  DEFAULT_PRACTICE_CONFIG,
  DEFAULT_PROCTORING_CONFIG,
  DEFAULT_TRUE_FALSE_SCORING_TABLE,
  generateClassCode,
  generateExamCode,
  generateExamVariantsPayload,
  getExamAvailability,
  getQuestionAnswerProgress,
  gradeShortAnswerNumber,
  gradeSubmission,
  isViolationEvent,
  normalizePracticeConfig,
  normalizeProctoringConfig,
  parseImportedQuestionRows,
  parseNumericAnswer,
  shuffleArray,
  summarizePracticeRound,
} from './examLogic.ts';

test('gradeSubmission handles SINGLE_CHOICE, MULTI_CHOICE, TRUE_FALSE, and FILL_BLANK accurately', () => {
  const questions = [
    {
      id: 1,
      type: 'SINGLE_CHOICE' as const,
      points: 2,
      options: [
        { id: 11, content: '4', isCorrect: true },
        { id: 12, content: '5', isCorrect: false },
      ],
    },
    {
      id: 2,
      type: 'MULTI_CHOICE' as const,
      points: 2,
      options: [
        { id: 21, content: '2', isCorrect: true },
        { id: 22, content: '3', isCorrect: true },
        { id: 23, content: '4', isCorrect: false },
      ],
    },
    {
      id: 3,
      type: 'TRUE_FALSE' as const,
      points: 1,
      options: [
        { id: 31, content: 'Đúng', isCorrect: true },
        { id: 32, content: 'Sai', isCorrect: false },
      ],
    },
    {
      id: 4,
      type: 'FILL_BLANK' as const,
      points: 5,
      options: [{ id: 41, content: 'Hà Nội', isCorrect: true }],
    },
  ];

  const fullResult = gradeSubmission(questions, {
    '1': ['11'],
    '2': ['22', '21'],
    '3': ['31'],
    '4': ['  hà nội '],
  });
  assert.equal(fullResult.score, 10);
  assert.equal(fullResult.correctCount, 4);

  const partialResult = gradeSubmission(questions, {
    '1': ['11'],
    '2': ['21'],
    '3': ['32'],
    '4': ['Hà Nội'],
  });
  assert.equal(partialResult.score, 7);
  assert.equal(partialResult.correctCount, 2);
});

test('gradeSubmission scores TRUE_FALSE_GROUP according to BGD 2025 & custom scoring tables', () => {
  const tfGroupQ = {
    id: 10,
    type: 'TRUE_FALSE_GROUP' as const,
    points: 1,
    options: [],
    statements: [
      { id: 101, label: 'a', content: 'Mệnh đề a', isCorrectTrue: true },
      { id: 102, label: 'b', content: 'Mệnh đề b', isCorrectTrue: false },
      { id: 103, label: 'c', content: 'Mệnh đề c', isCorrectTrue: true },
      { id: 104, label: 'd', content: 'Mệnh đề d', isCorrectTrue: false },
    ],
  };

  // 0 correct -> 0
  assert.equal(
    gradeSubmission([tfGroupQ], { '10': ['101:F', '102:T', '103:F', '104:T'] }).details[0].earnedPoints,
    0,
  );
  // 1 correct -> 0.1
  assert.equal(
    gradeSubmission([tfGroupQ], { '10': ['101:T', '102:T', '103:F', '104:T'] }).details[0].earnedPoints,
    DEFAULT_TRUE_FALSE_SCORING_TABLE['1'],
  );
  // 2 correct -> 0.25
  assert.equal(
    gradeSubmission([tfGroupQ], { '10': ['101:T', '102:F'] }).details[0].earnedPoints,
    DEFAULT_TRUE_FALSE_SCORING_TABLE['2'],
  );
  // 3 correct -> 0.5
  const threeRight = gradeSubmission([tfGroupQ], { '10': ['101:T', '102:F', '103:T', '104:T'] });
  assert.equal(threeRight.details[0].earnedPoints, 0.5);
  assert.equal(threeRight.details[0].trueFalseCorrectCount, 3);
  assert.equal(threeRight.details[0].isCorrect, false);

  // 4 correct -> 1.0
  const fourRight = gradeSubmission([tfGroupQ], { '10': ['101:T', '102:F', '103:T', '104:F'] });
  assert.equal(fourRight.details[0].earnedPoints, 1);
  assert.equal(fourRight.details[0].isCorrect, true);
  assert.equal(fourRight.score, 10);

  // Custom scoring table: e.g. 3 correct = 0.6
  const customThree = gradeSubmission(
    [tfGroupQ],
    { '10': ['101:T', '102:F', '103:T', '104:T'] },
    { trueFalseScoringTable: { '1': 0.2, '2': 0.4, '3': 0.6, '4': 1 } },
  );
  assert.equal(customThree.details[0].earnedPoints, 0.6);
});

test('parseNumericAnswer and gradeShortAnswerNumber handle integers, decimals, Vietnamese commas, fractions, and tolerance', () => {
  assert.equal(parseNumericAnswer('12.5'), 12.5);
  assert.equal(parseNumericAnswer(' 12,5 '), 12.5);
  assert.equal(parseNumericAnswer('-3/4'), -0.75);
  assert.equal(parseNumericAnswer('5/0'), null);
  assert.equal(parseNumericAnswer('abc'), null);

  // Tolerance mode
  assert.equal(
    gradeShortAnswerNumber('3,14', { correctAnswer: 3.14159, tolerance: 0.01 }).isCorrect,
    true,
  );
  assert.equal(
    gradeShortAnswerNumber('3.2', { correctAnswer: 3.14159, tolerance: 0.01 }).isCorrect,
    false,
  );

  // DecimalPlaces rounding mode
  assert.equal(
    gradeShortAnswerNumber('2/3', { correctAnswer: 0.67, decimalPlaces: 2 }).isCorrect,
    true,
  );
  assert.equal(
    gradeShortAnswerNumber('0.6', { correctAnswer: 0.67, decimalPlaces: 2 }).isCorrect,
    false,
  );

  // Exact integer/fraction via gradeSubmission
  const res = gradeSubmission(
    [
      {
        id: 20,
        type: 'SHORT_ANSWER_NUMBER',
        points: 2,
        options: [],
        correctAnswer: 0.75,
        answerFormat: 'FRACTION',
      },
    ],
    { '20': ['3/4'] },
  );
  assert.equal(res.score, 10);
  assert.equal(res.details[0].isCorrect, true);
});

test('getQuestionAnswerProgress reports partial progress on TRUE_FALSE_GROUP', () => {
  const q = {
    type: 'TRUE_FALSE_GROUP',
    statements: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
  };
  assert.deepEqual(getQuestionAnswerProgress(q, []), {
    answered: false,
    completedParts: 0,
    totalParts: 4,
  });
  assert.deepEqual(getQuestionAnswerProgress(q, ['1:T', '3:F']), {
    answered: false,
    completedParts: 2,
    totalParts: 4,
  });
  assert.deepEqual(getQuestionAnswerProgress(q, ['1:T', '2:F', '3:T', '4:F']), {
    answered: true,
    completedParts: 4,
    totalParts: 4,
  });
});

test('generateExamCode produces readable codes avoiding ambiguous characters 0/O/1/I/L', () => {
  const code = generateExamCode(6);
  assert.equal(code.length, 6);
  assert.ok(!/[0O1IL]/.test(code), `Code ${code} should not contain ambiguous 0/O/1/I/L`);
});

test('getExamAvailability distinguishes UPCOMING, OPEN, and CLOSED', () => {
  const now = new Date('2026-12-16T10:00:00Z');
  assert.equal(
    getExamAvailability({ openAt: '2026-12-16T11:00:00Z', closeAt: '2026-12-16T12:00:00Z' }, now),
    'UPCOMING',
  );
  assert.equal(
    getExamAvailability({ openAt: '2026-12-16T09:00:00Z', closeAt: '2026-12-16T12:00:00Z' }, now),
    'OPEN',
  );
  assert.equal(
    getExamAvailability({ openAt: '2026-12-16T08:00:00Z', closeAt: '2026-12-16T09:30:00Z' }, now),
    'CLOSED',
  );
});

test('canRevealAnswers respects IMMEDIATE, AFTER_CLOSE, and MANUAL modes', () => {
  const now = new Date('2026-12-16T10:00:00Z');
  assert.equal(canRevealAnswers({ showResultMode: 'IMMEDIATE' }, now), true);
  assert.equal(
    canRevealAnswers({ showResultMode: 'AFTER_CLOSE', closeAt: '2026-12-16T11:00:00Z' }, now),
    false,
  );
  assert.equal(
    canRevealAnswers({ showResultMode: 'AFTER_CLOSE', closeAt: '2026-12-16T09:00:00Z' }, now),
    true,
  );
  assert.equal(canRevealAnswers({ showResultMode: 'MANUAL', resultsReleased: false }, now), false);
  assert.equal(canRevealAnswers({ showResultMode: 'MANUAL', resultsReleased: true }, now), true);
});

test('buildScoreDistribution groups scores into 5 standard ranges', () => {
  const dist = buildScoreDistribution([0, 1.5, 2, 3.9, 5, 6.5, 8, 9.5, 10]);
  assert.deepEqual(dist, [
    { range: '0-2', count: 2 },
    { range: '2-4', count: 2 },
    { range: '4-6', count: 1 },
    { range: '6-8', count: 1 },
    { range: '8-10', count: 3 },
  ]);
});

test('parseImportedQuestionRows validates and parses standard and fill-blank rows', () => {
  const { valid, errors } = parseImportedQuestionRows([
    {
      subject: 'Toán học',
      content: 'Tính $\\int_0^1 x dx$',
      type: 'SINGLE_CHOICE',
      difficulty: 'EASY',
      optionA: '0.5',
      optionB: '1',
      optionC: '2',
      optionD: '0',
      correct: 'A',
      explanation: 'Nguyên hàm là x^2/2',
    },
    {
      subject: 'Tiếng Anh',
      content: 'She ___ to school yesterday.',
      type: 'FILL_BLANK',
      difficulty: 'EASY',
      correct: 'went',
    },
    {
      subject: '',
      content: 'Invalid row',
    },
  ]);

  assert.equal(valid.length, 2);
  assert.equal(errors.length, 1);
  assert.equal(valid[0].options[0].isCorrect, true);
  assert.equal(valid[1].type, 'FILL_BLANK');
});

test('shuffleArray and generateClassCode behave deterministically with custom RNG', () => {
  const arr = [1, 2, 3, 4];
  const shuffled = shuffleArray(arr, () => 0.25);
  assert.equal(shuffled.length, 4);
  assert.deepEqual(arr, [1, 2, 3, 4]);
  const code = generateClassCode(6, () => 0);
  assert.equal(code.length, 6);
});

test('normalizePracticeConfig applies defaults and clamps thresholds safely', () => {
  assert.deepEqual(normalizePracticeConfig(null), DEFAULT_PRACTICE_CONFIG);
  const custom = normalizePracticeConfig({
    excludeWrongOptionAfterFail: false,
    showAnswerAfterNFails: 99,
    showHintAfterNFails: -2,
    shuffleOnRetryRound: false,
  });
  assert.equal(custom.excludeWrongOptionAfterFail, false);
  assert.equal(custom.showAnswerAfterNFails, 20);
  assert.equal(custom.showHintAfterNFails, 0);
  assert.equal(custom.shuffleOnRetryRound, false);
});

test('checkSingleQuestionAttempt checks SINGLE_CHOICE, MULTI_CHOICE, TRUE_FALSE_GROUP, and SHORT_ANSWER_NUMBER', () => {
  const singleQ = {
    id: 1,
    type: 'SINGLE_CHOICE' as const,
    points: 1,
    options: [
      { id: 10, content: 'A', isCorrect: true },
      { id: 11, content: 'B', isCorrect: false },
    ],
  };
  const wrongSingle = checkSingleQuestionAttempt(singleQ, ['11']);
  assert.equal(wrongSingle.isCorrect, false);
  assert.equal(wrongSingle.wrongSelectionKey, '11');

  const rightSingle = checkSingleQuestionAttempt(singleQ, ['10']);
  assert.equal(rightSingle.isCorrect, true);
  assert.equal(rightSingle.wrongSelectionKey, null);

  const multiQ = {
    id: 2,
    type: 'MULTI_CHOICE' as const,
    points: 1,
    options: [
      { id: 20, content: 'A', isCorrect: true },
      { id: 21, content: 'B', isCorrect: true },
      { id: 22, content: 'C', isCorrect: false },
    ],
  };
  const wrongMulti = checkSingleQuestionAttempt(multiQ, ['22', '20']);
  assert.equal(wrongMulti.isCorrect, false);
  assert.equal(wrongMulti.wrongSelectionKey, '20,22');

  const numQ = {
    id: 3,
    type: 'SHORT_ANSWER_NUMBER' as const,
    points: 1,
    options: [],
    correctAnswer: 12.5,
    answerFormat: 'DECIMAL' as const,
  };
  assert.equal(checkSingleQuestionAttempt(numQ, ['12,5']).isCorrect, true);
  assert.equal(checkSingleQuestionAttempt(numQ, ['13']).wrongSelectionKey, '13');
});

test('summarizePracticeRound & buildRetryRoundQuestionIds track multi-round mastery accurately', () => {
  // Round 1 of 4 initial questions: 2 right on 1st try, 2 missed at least once
  const r1 = summarizePracticeRound(
    [
      { questionId: 1, wrongAttempts: 0, isCorrectFinal: true, timeSpentSeconds: 12, order: 0 },
      { questionId: 2, wrongAttempts: 2, isCorrectFinal: true, timeSpentSeconds: 30, order: 1 },
      { questionId: 3, wrongAttempts: 0, isCorrectFinal: true, timeSpentSeconds: 10, order: 2 },
      { questionId: 4, wrongAttempts: 1, isCorrectFinal: true, timeSpentSeconds: 20, order: 3 },
    ],
    4,
  );
  assert.equal(r1.firstTryCorrectCount, 2);
  assert.equal(r1.retriedCount, 2);
  assert.equal(r1.avgWrongAttempts, 0.75);
  assert.deepEqual(r1.wrongQuestionIds, [2, 4]);
  assert.equal(r1.masteredCount, 2);
  assert.equal(r1.masteryPercent, 50);
  assert.equal(r1.isFullyMastered, false);

  const nextIds = buildRetryRoundQuestionIds(
    [
      { questionId: 1, wrongAttempts: 0, order: 0 },
      { questionId: 2, wrongAttempts: 2, order: 1 },
      { questionId: 4, wrongAttempts: 1, order: 3 },
    ],
    false,
  );
  assert.deepEqual(nextIds, [2, 4]);

  // Round 2 on those 2 questions: both answered right on 1st try -> 100% mastered across initial 4!
  const r2 = summarizePracticeRound(
    [
      { questionId: 2, wrongAttempts: 0, isCorrectFinal: true, timeSpentSeconds: 15, order: 0 },
      { questionId: 4, wrongAttempts: 0, isCorrectFinal: true, timeSpentSeconds: 14, order: 1 },
    ],
    4,
  );
  assert.deepEqual(r2.wrongQuestionIds, []);
  assert.equal(r2.masteredCount, 4);
  assert.equal(r2.masteryPercent, 100);
  assert.equal(r2.isFullyMastered, true);
});

test('gradeSubmission and practice check handle MATCHING and IMAGE_HOTSPOT accurately', () => {
  const matchingQ = {
    id: 50,
    type: 'MATCHING' as const,
    points: 2,
    options: [],
    matchingPairs: [
      { id: 1, leftItem: 'Hà Nội', rightItem: 'Việt Nam' },
      { id: 2, leftItem: 'Tokyo', rightItem: 'Nhật Bản' },
      { id: 3, leftItem: 'Seoul', rightItem: 'Hàn Quốc' },
      { id: 4, leftItem: 'Bangkok', rightItem: 'Thái Lan' },
    ],
  };

  // Partial progress check
  assert.deepEqual(getQuestionAnswerProgress(matchingQ, ['1:Việt Nam', '2:Nhật Bản']), {
    answered: false,
    completedParts: 2,
    totalParts: 4,
  });

  // 2 of 4 correct -> 1.0 of 2.0 points in exam mode, fails practice mode
  const partialMatch = gradeSubmission([matchingQ], {
    '50': ['1:Việt Nam', '2:Nhật Bản', '3:Thái Lan', '4:Hàn Quốc'],
  });
  assert.equal(partialMatch.details[0].matchedCount, 2);
  assert.equal(partialMatch.details[0].earnedPoints, 1);
  assert.equal(partialMatch.details[0].isCorrect, false);

  const practiceWrong = checkSingleQuestionAttempt(matchingQ, [
    '1:Việt Nam',
    '2:Nhật Bản',
    '3:Thái Lan',
    '4:Hàn Quốc',
  ]);
  assert.equal(practiceWrong.isCorrect, false);
  assert.ok(practiceWrong.wrongSelectionKey);

  // Full match
  const fullMatch = checkSingleQuestionAttempt(matchingQ, [
    '1:Việt Nam',
    '2:Nhật Bản',
    '3:Hàn Quốc',
    '4:Thái Lan',
  ]);
  assert.equal(fullMatch.isCorrect, true);
  assert.equal(fullMatch.wrongSelectionKey, null);

  const hotspotQ = {
    id: 51,
    type: 'IMAGE_HOTSPOT' as const,
    points: 3,
    options: [],
    hotspots: [
      { id: 10, x: 25, y: 30, label: 'Tâm nhĩ trái' },
      { id: 11, x: 65, y: 70, label: 'Tâm thất phải' },
      { id: 12, x: 50, y: 15, label: 'Động mạch chủ' },
    ],
  };

  const hotspotRes = gradeSubmission([hotspotQ], {
    '51': ['10:tâm nhĩ trái', '11:Sai', '12:Động mạch chủ'],
  });
  assert.equal(hotspotRes.details[0].matchedCount, 2);
  assert.equal(hotspotRes.details[0].earnedPoints, 2);
  assert.equal(hotspotRes.details[0].isCorrect, false);
});

test('computeTrustScore and normalizeProctoringConfig calculate penalties accurately', () => {
  assert.deepEqual(normalizeProctoringConfig(null), DEFAULT_PROCTORING_CONFIG);
  assert.equal(isViolationEvent('CAMERA_SNAPSHOT'), false);
  assert.equal(isViolationEvent('TAB_SWITCH'), true);

  const score = computeTrustScore([
    { type: 'CAMERA_SNAPSHOT' },
    { type: 'TAB_SWITCH' },
    { type: 'FULLSCREEN_EXIT' },
    { type: 'COPY_ATTEMPT' },
  ]);
  assert.equal(score, 70);

  const multiDevice = computeTrustScore([
    { type: 'MULTIPLE_DEVICE' },
    { type: 'MULTIPLE_DEVICE' },
    { type: 'FACE_NOT_DETECTED' },
    { type: 'FACE_NOT_DETECTED' },
    { type: 'MIC_ANOMALY' },
  ]);
  assert.equal(multiDevice, 0);
});

test('buildShuffledExamOrder preserves section boundaries and reading groups, and generateExamVariantsPayload creates codes', () => {
  const items = [
    { questionId: 1, order: 0, section: 'Phần I', groupId: null, optionIds: [11, 12] },
    { questionId: 2, order: 1, section: 'Phần I', groupId: null, optionIds: [21, 22] },
    { questionId: 3, order: 2, section: 'Phần II', groupId: 9, optionIds: [31, 32] },
    { questionId: 4, order: 3, section: 'Phần II', groupId: 9, optionIds: [41, 42] },
    { questionId: 5, order: 4, section: 'Phần II', groupId: null, optionIds: [51, 52] },
  ];

  const bySection = buildShuffledExamOrder(items, {
    shuffleQuestions: true,
    shuffleMode: 'PARTIAL_BY_SECTION',
    rng: () => 0.1,
  });
  // First two must belong to Phần I (ids 1 & 2), last three belong to Phần II (3,4,5)
  assert.deepEqual(new Set(bySection.slice(0, 2)), new Set([1, 2]));
  assert.deepEqual(new Set(bySection.slice(2, 5)), new Set([3, 4, 5]));

  const byGroup = buildShuffledExamOrder(items, {
    shuffleQuestions: true,
    shuffleMode: 'GROUP',
    rng: () => 0.1,
  });
  // Question 3 and 4 share groupId=9 so 4 must immediately follow 3!
  const idx3 = byGroup.indexOf(3);
  assert.equal(byGroup[idx3 + 1], 4);

  const variants = generateExamVariantsPayload(items, {
    count: 4,
    startCode: 101,
    shuffleQuestions: true,
    shuffleOptions: true,
  });
  assert.equal(variants.length, 4);
  assert.deepEqual(
    variants.map((v) => v.code),
    ['101', '102', '103', '104'],
  );
  assert.equal(variants[0].questionOrder.length, 5);
});

