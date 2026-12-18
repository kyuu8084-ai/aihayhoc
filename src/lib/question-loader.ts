import { inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { hotspots, matchingPairs, options, trueFalseStatements } from '../db/schema.ts';
import { shuffleArray } from '../utils/examLogic.ts';

export async function loadQuestionRelations(qIds: number[]) {
  if (qIds.length === 0) {
    return {
      optsByQ: new Map<number, (typeof options.$inferSelect)[]>(),
      stmtsByQ: new Map<number, (typeof trueFalseStatements.$inferSelect)[]>(),
      pairsByQ: new Map<number, (typeof matchingPairs.$inferSelect)[]>(),
      hotspotsByQ: new Map<number, (typeof hotspots.$inferSelect)[]>(),
    };
  }

  const [optRows, stmtRows, pairRows, spotRows] = await Promise.all([
    db
      .select()
      .from(options)
      .where(inArray(options.questionId, qIds))
      .orderBy(options.order, options.id),
    db
      .select()
      .from(trueFalseStatements)
      .where(inArray(trueFalseStatements.questionId, qIds))
      .orderBy(trueFalseStatements.order, trueFalseStatements.id),
    db
      .select()
      .from(matchingPairs)
      .where(inArray(matchingPairs.questionId, qIds))
      .orderBy(matchingPairs.order, matchingPairs.id),
    db
      .select()
      .from(hotspots)
      .where(inArray(hotspots.questionId, qIds))
      .orderBy(hotspots.order, hotspots.id),
  ]);

  const optsByQ = new Map<number, (typeof options.$inferSelect)[]>();
  for (const r of optRows) {
    const arr = optsByQ.get(r.questionId) ?? [];
    arr.push(r);
    optsByQ.set(r.questionId, arr);
  }

  const stmtsByQ = new Map<number, (typeof trueFalseStatements.$inferSelect)[]>();
  for (const r of stmtRows) {
    const arr = stmtsByQ.get(r.questionId) ?? [];
    arr.push(r);
    stmtsByQ.set(r.questionId, arr);
  }

  const pairsByQ = new Map<number, (typeof matchingPairs.$inferSelect)[]>();
  for (const r of pairRows) {
    const arr = pairsByQ.get(r.questionId) ?? [];
    arr.push(r);
    pairsByQ.set(r.questionId, arr);
  }

  const hotspotsByQ = new Map<number, (typeof hotspots.$inferSelect)[]>();
  for (const r of spotRows) {
    const arr = hotspotsByQ.get(r.questionId) ?? [];
    arr.push(r);
    hotspotsByQ.set(r.questionId, arr);
  }

  return { optsByQ, stmtsByQ, pairsByQ, hotspotsByQ };
}

export function sanitizeMatchingAndHotspotForAttempt(params: {
  type: string;
  pairs: (typeof matchingPairs.$inferSelect)[];
  spots: (typeof hotspots.$inferSelect)[];
  revealAnswers: boolean;
}) {
  if (params.type === 'MATCHING') {
    const shuffledRightOptions = shuffleArray(params.pairs.map((p) => p.rightItem));
    return {
      matchingPairs: params.pairs.map((p) => ({
        id: p.id,
        leftItem: p.leftItem,
        order: p.order,
        ...(params.revealAnswers ? { rightItem: p.rightItem } : {}),
      })),
      shuffledRightOptions,
    };
  }
  if (params.type === 'IMAGE_HOTSPOT') {
    const shuffledHotspotLabels = shuffleArray(params.spots.map((s) => s.label));
    return {
      hotspots: params.spots.map((s) => ({
        id: s.id,
        x: s.x,
        y: s.y,
        order: s.order,
        ...(params.revealAnswers ? { label: s.label } : {}),
      })),
      shuffledHotspotLabels,
    };
  }
  return {};
}
