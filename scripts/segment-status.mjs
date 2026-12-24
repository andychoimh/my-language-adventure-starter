// Decision-point-bounded segment status for My Language Adventure.
// Pure logic (no file or network access) shared by scripts/check-buffer.mjs and its unit tests.
//
// Rule: a segment runs from the child's last locked Tomorrow pick through the next
// decision-point chapter inclusive. Once that decision-point chapter exists for the chosen
// path, generation pauses until the child completes it and locks a pick.
//
// A chapter is a decision point (segment end) when segmentEnd === true or it offers
// end-of-chapter Tomorrow choices (chapter2Choices).
//
// Per-reader segmentStatus:
//   SEGMENT_COMPLETE  the active path already reaches a decision-point chapter ahead of the
//                     latest completed chapter. Nothing to generate; pause here.
//   WAITING_FOR_PICK  the child finished a decision-point chapter (or has not started) and has
//                     not locked a next-chapter pick yet. Do not generate.
//   MISSING_SEGMENT   the child completed a decision-point chapter, locked a tomorrowPick, and
//                     the chosen path does not yet reach a decision-point chapter. The instant
//                     completion webhook generates from that pick through the next
//                     decision-point chapter inclusive (1 to 3 chapters).

export const MAX_SEGMENT_CHAPTERS = 3

export function chapterNumberOf(chapter, fallbackIndex = 0) {
  if (chapter.chapterNumber) return chapter.chapterNumber
  const match = /-ch(\d+)/.exec(chapter.id)
  if (match) return Number(match[1])
  return fallbackIndex + 1
}

export function isDecisionPoint(chapter) {
  if (!chapter) return false
  if (chapter.segmentEnd === true) return true
  return Array.isArray(chapter.chapter2Choices) && chapter.chapter2Choices.length > 0
}

function numbered(list) {
  return list.map((c, i) => ({ c, n: chapterNumberOf(c, i) }))
}

// Chapters that directly continue from parent, on the path chosen by pick.
// A child with requiredTomorrowPick only counts when it matches the locked pick.
// A child without requiredTomorrowPick is an untagged continuation and counts for any pick.
// Legacy fallback: a chapter numbered parent + 1 with no parentChapterId.
export function continuationsOf(list, parent, pick) {
  const kids = list.filter((c) => c.parentChapterId === parent.id)
  const matching = kids.filter((c) => !c.requiredTomorrowPick || (pick && c.requiredTomorrowPick === pick))
  if (matching.length) return matching
  if (kids.length) return []
  if (parent.nextChapterId) {
    const linked = list.find((c) => c.id === parent.nextChapterId)
    if (linked && (!linked.requiredTomorrowPick || linked.requiredTomorrowPick === pick)) return [linked]
  }
  const pn = chapterNumberOf(parent)
  return numbered(list)
    .filter((x) => x.n === pn + 1 && !x.c.parentChapterId && (!x.c.requiredTomorrowPick || x.c.requiredTomorrowPick === pick))
    .map((x) => x.c)
}

// Walk forward from start along the chosen path, stopping at (and including) the first
// decision-point chapter on each line. Returns the chapters ahead in story order and
// whether every line reaches a decision point.
export function walkSegment(list, start, pick) {
  const ahead = []
  const seen = new Set([start.id])
  let frontier = [{ chapter: start, pick }]
  let openEnds = 0
  let decision = null
  while (frontier.length) {
    const next = []
    for (const node of frontier) {
      const kids = continuationsOf(list, node.chapter, node.pick).filter((k) => !seen.has(k.id))
      if (!kids.length) {
        openEnds++
        continue
      }
      for (const k of kids) {
        seen.add(k.id)
        ahead.push(k)
        if (isDecisionPoint(k)) {
          if (!decision || chapterNumberOf(k) < chapterNumberOf(decision)) decision = k
        } else {
          next.push({ chapter: k, pick: null })
        }
      }
    }
    frontier = next
  }
  ahead.sort((a, b) => chapterNumberOf(a) - chapterNumberOf(b))
  return { ahead, reachesDecisionPoint: Boolean(decision) && openEnds === 0, decisionChapter: decision }
}

// Chapters that sit after the segment's decision-point chapter (older pre-generated stock).
function chaptersAfter(list, chapter) {
  if (!chapter) return []
  const n = chapterNumberOf(chapter)
  const out = []
  const seen = new Set([chapter.id])
  let frontier = [chapter]
  while (frontier.length) {
    const next = []
    for (const ch of frontier) {
      const kids = list.filter((c) => c.parentChapterId === ch.id && !seen.has(c.id))
      const legacy = kids.length ? [] : numbered(list).filter((x) => x.n === chapterNumberOf(ch) + 1 && !x.c.parentChapterId && !seen.has(x.c.id)).map((x) => x.c)
      for (const k of [...kids, ...legacy]) {
        seen.add(k.id)
        if (chapterNumberOf(k) > n) out.push(k)
        next.push(k)
      }
    }
    frontier = next
  }
  return out.sort((a, b) => chapterNumberOf(a) - chapterNumberOf(b))
}

export function analyseSegment(reader, list, summaryReader) {
  const byId = new Map(list.map((c, i) => [c.id, { c, n: chapterNumberOf(c, i) }]))
  const completed = (summaryReader?.completedChapters ?? []).filter((e) => byId.has(e.chapterId))
  let latest = null
  for (const e of completed) {
    const x = byId.get(e.chapterId)
    if (!latest || x.n >= latest.n) latest = { ...x, pick: e.tomorrowPick ?? e.tomorrowChoiceId ?? null }
  }

  const base = {
    reader,
    latestCompletedChapter: latest ? latest.c.id : null,
    latestCompletedNumber: latest ? latest.n : 0,
    tomorrowPick: latest ? latest.pick : null,
  }

  if (!latest) {
    return { ...base, segmentStatus: 'WAITING_FOR_PICK', reason: 'no chapter completed yet; nothing to generate until the first Tomorrow pick is locked', segmentChaptersAhead: [], decisionChapterAhead: null, beyondDecisionPoint: [], pickMismatch: null, missingFrom: null }
  }

  const latestIsDecision = isDecisionPoint(latest.c)

  if (latestIsDecision && !latest.pick) {
    const offersChoices = Array.isArray(latest.c.chapter2Choices) && latest.c.chapter2Choices.length > 0
    return {
      ...base,
      segmentStatus: 'WAITING_FOR_PICK',
      reason: offersChoices
        ? latest.c.id + ' is a decision-point chapter and no Tomorrow pick is locked yet; do not generate'
        : latest.c.id + ' ends a segment (segmentEnd) with no pick recorded; do not generate until the next direction is known',
      segmentChaptersAhead: [],
      decisionChapterAhead: null,
      beyondDecisionPoint: [],
      pickMismatch: null,
      missingFrom: null,
    }
  }

  // Latest is a decision point with a locked pick, or a linear chapter inside a segment.
  const walk = walkSegment(list, latest.c, latestIsDecision ? latest.pick : null)
  const aheadIds = walk.ahead.map((c) => c.id)

  // Pick check: an untagged continuation after a chapter that offered several Tomorrow
  // directions may have been written for a different direction than the child picked.
  let pickMismatch = null
  if (latestIsDecision && latest.pick && walk.ahead.length) {
    const first = walk.ahead.filter((c) => c.parentChapterId === latest.c.id || (!c.parentChapterId && chapterNumberOf(c) === latest.n + 1))
    const options = (latest.c.chapter2Choices ?? []).map((o) => o.id)
    if (first.length && first.every((c) => !c.requiredTomorrowPick) && options.length > 1) {
      pickMismatch = {
        parentChapterId: latest.c.id,
        lockedPick: latest.pick,
        untaggedChapters: first.map((c) => c.id),
        note: first.map((c) => c.id).join(', ') + ' continues ' + latest.c.id + ' without a requiredTomorrowPick tag, so check it follows the locked pick "' + latest.pick + '" (options: ' + options.join(', ') + ')',
      }
    }
  }

  if (walk.reachesDecisionPoint) {
    const beyond = chaptersAfter(list, walk.decisionChapter)
    return {
      ...base,
      segmentStatus: 'SEGMENT_COMPLETE',
      reason: 'active path reaches decision-point chapter ' + walk.decisionChapter.id + '; generation pauses until the child completes it and locks a pick',
      segmentChaptersAhead: aheadIds,
      decisionChapterAhead: walk.decisionChapter.id,
      beyondDecisionPoint: beyond.map((c) => c.id),
      pickMismatch,
      missingFrom: null,
    }
  }

  const tail = walk.ahead.length ? walk.ahead[walk.ahead.length - 1] : latest.c
  return {
    ...base,
    segmentStatus: 'MISSING_SEGMENT',
    reason: latestIsDecision
      ? latest.c.id + ' is complete with locked pick "' + latest.pick + '", and the chosen path does not yet reach a decision-point chapter; generate from this pick through the next decision-point chapter inclusive (1 to 3 chapters)'
      : latest.c.id + ' is complete but the path ahead does not reach a decision-point chapter; finish the segment through the next decision-point chapter inclusive',
    segmentChaptersAhead: aheadIds,
    decisionChapterAhead: null,
    beyondDecisionPoint: [],
    pickMismatch,
    missingFrom: { chapterId: tail.id, chapterNumber: chapterNumberOf(tail), lockedPick: latestIsDecision ? latest.pick : null, decisionChapterId: latestIsDecision ? latest.c.id : null },
  }
}
