export interface DetectionResult {
  indices: number[];
  threshold: number;
  adjusted: boolean;
}

/**
 * Computes percentage (0..100) of near-identical pixels between two grayscale signatures.
 * Exact duplicate returns 100; sharp scene cuts return a low percentage.
 */
export function computeSimilarity(sigA: Uint8Array, sigB: Uint8Array, pixelTolerance = 6): number {
  const len = Math.min(sigA.length, sigB.length);
  if (len === 0) return 0;
  let nearSame = 0;
  for (let i = 0; i < len; i++) {
    if (Math.abs(sigA[i] - sigB[i]) <= pixelTolerance) {
      nearSame++;
    }
  }
  return (nearSame / len) * 100;
}

export function computeAdjacentSimilarities(signatures: Uint8Array[]): number[] {
  const sims: number[] = [];
  for (let i = 1; i < signatures.length; i++) {
    sims.push(computeSimilarity(signatures[i - 1], signatures[i]));
  }
  return sims;
}

/**
 * S2-11: Jump frame detection — frames where similarity to previous frame <= (100 - threshold).
 * S2-13: Auto-relaxes threshold if zero matches are found.
 */
export function detectJumpFrames(signatures: Uint8Array[], threshold: number): DetectionResult {
  const clamped = Math.max(1, Math.min(100, Math.round(threshold)));
  if (signatures.length < 2) {
    return { indices: [], threshold: clamped, adjusted: false };
  }

  const sims = computeAdjacentSimilarities(signatures);
  const cutoff = 100 - clamped;
  const direct: number[] = [];
  for (let i = 0; i < sims.length; i++) {
    if (sims[i] <= cutoff) {
      direct.push(i + 1);
    }
  }

  if (direct.length > 0) {
    return { indices: direct, threshold: clamped, adjusted: false };
  }

  // Auto-relax: lower threshold until the sharpest transition(s) match
  const minSim = Math.min(...sims);
  const relaxedCutoff = Math.min(99, Math.ceil(minSim + 2));
  const relaxedThreshold = Math.max(1, Math.min(100, Math.round(100 - relaxedCutoff)));
  const relaxed: number[] = [];
  for (let i = 0; i < sims.length; i++) {
    if (sims[i] <= 100 - relaxedThreshold) {
      relaxed.push(i + 1);
    }
  }

  return {
    indices: relaxed,
    threshold: relaxedThreshold,
    adjusted: relaxed.length > 0 && relaxedThreshold !== clamped,
  };
}

/**
 * S2-12: Duplicate frame detection — frames where similarity to previous frame >= threshold.
 * S2-13: Auto-relaxes threshold if zero matches are found.
 */
export function detectDuplicateFrames(signatures: Uint8Array[], threshold: number): DetectionResult {
  const clamped = Math.max(1, Math.min(100, Math.round(threshold)));
  if (signatures.length < 2) {
    return { indices: [], threshold: clamped, adjusted: false };
  }

  const sims = computeAdjacentSimilarities(signatures);
  const direct: number[] = [];
  for (let i = 0; i < sims.length; i++) {
    if (sims[i] >= clamped) {
      direct.push(i + 1);
    }
  }

  if (direct.length > 0) {
    return { indices: direct, threshold: clamped, adjusted: false };
  }

  // Auto-relax downward to capture closest adjacent pair
  const maxSim = Math.max(...sims);
  const relaxedThreshold = Math.max(1, Math.min(100, Math.floor(maxSim)));
  const relaxed: number[] = [];
  for (let i = 0; i < sims.length; i++) {
    if (sims[i] >= relaxedThreshold) {
      relaxed.push(i + 1);
    }
  }

  return {
    indices: relaxed,
    threshold: relaxedThreshold,
    adjusted: relaxed.length > 0 && relaxedThreshold !== clamped,
  };
}

/**
 * S2-14: Loop frame detection — finds earliest index >= 2 with highest similarity to frame 0,
 * and marks [loopIndex .. length - 1] as redundant tail frames.
 */
export function detectLoopTail(
  signatures: Uint8Array[],
  threshold: number
): DetectionResult & { loopIndex: number | null } {
  const clamped = Math.max(1, Math.min(100, Math.round(threshold)));
  if (signatures.length < 3) {
    return { indices: [], threshold: clamped, adjusted: false, loopIndex: null };
  }

  const first = signatures[0];
  let bestIdx = -1;
  let bestSim = -1;

  for (let i = 2; i < signatures.length; i++) {
    const sim = computeSimilarity(first, signatures[i]);
    if (sim > bestSim + 0.001) {
      bestSim = sim;
      bestIdx = i;
    }
  }

  if (bestIdx === -1) {
    return { indices: [], threshold: clamped, adjusted: false, loopIndex: null };
  }

  const indices: number[] = [];
  for (let k = bestIdx; k < signatures.length; k++) indices.push(k);

  if (bestSim >= clamped) {
    return { indices, threshold: clamped, adjusted: false, loopIndex: bestIdx };
  }

  const relaxedThreshold = Math.max(1, Math.min(100, Math.floor(bestSim)));
  return {
    indices,
    threshold: relaxedThreshold,
    adjusted: relaxedThreshold !== clamped,
    loopIndex: bestIdx,
  };
}

/**
 * S2-16: Keep 1 frame every N frames (N = 2..10). Returns the indices to select (keep).
 */
export function selectEveryNthIndices(count: number, stepN: number): number[] {
  const n = Math.max(2, Math.min(10, Math.round(stepN)));
  const kept: number[] = [];
  for (let i = 0; i < count; i += n) {
    kept.push(i);
  }
  return kept;
}
