// === Hard Difficulty Test Harness ===
// Extracted pure-logic functions from game.js

// --- Globals ---
let rows = 8;
let cols = 8;
let difficultyLevel = "hard";
let nextNumberId = 1;

const COLORS = ["#2f80ed", "#eb5757", "#27ae60", "#f2994a", "#9b51e0", "#00a8a8", "#d94686"];

// --- Core math ---
function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function rectArea(rect) {
  return (rect.right - rect.left + 1) * (rect.bottom - rect.top + 1);
}
function rectWidth(rect) {
  return rect.right - rect.left + 1;
}
function rectHeight(rect) {
  return rect.bottom - rect.top + 1;
}
function normalizeRect(a, b) {
  return {
    left: Math.min(a.col, b.col),
    right: Math.max(a.col, b.col),
    top: Math.min(a.row, b.row),
    bottom: Math.max(a.row, b.row),
  };
}
function contains(rect, point) {
  return point.col >= rect.left && point.col <= rect.right && point.row >= rect.top && point.row <= rect.bottom;
}
function intersects(a, b) {
  return !(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top);
}
function isAdjacent(a, b) {
  const horizontalTouch = (a.right + 1 === b.left || b.right + 1 === a.left) && a.top <= b.bottom && b.top <= a.bottom;
  const verticalTouch = (a.bottom + 1 === b.top || b.bottom + 1 === a.top) && a.left <= b.right && b.left <= a.right;
  return horizontalTouch || verticalTouch;
}
function cloneRect(rect) {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

// --- Difficulty params ---
function getPreferredMaxArea() {
  if (difficultyLevel === "normal") {
    if (rows === 8 && cols === 8) return 14;
    return Math.max(6, Math.floor(rows * cols * 0.22));
  }
  if (rows === 8 && cols === 8) return 18;
  return Math.max(8, Math.floor(rows * cols * 0.28));
}
function getHardMaxArea() {
  if (difficultyLevel === "normal") {
    if (rows === 8 && cols === 8) return 16;
    return Math.floor(rows * cols * 0.26);
  }
  if (rows === 8 && cols === 8) return 19;
  return Math.floor(rows * cols * 0.3);
}
function getTargetRegionCount() {
  if (difficultyLevel === "normal") return randInt(10, 14);
  if (difficultyLevel === "hard") return randInt(10, 14);
  if (rows === 8 && cols === 8) return randInt(8, 11);
  return Math.max(7, Math.min(13, Math.round((rows * cols) / 7)));
}
function getQualityOkThreshold() {
  if (difficultyLevel === "normal") return 80;
  return 68;
}
function getMaxQualityAttempts() {
  if (difficultyLevel === "easy") return 60;
  if (difficultyLevel === "hard") return 240;
  return 120;
}

// --- Split algorithm ---
function isTooObviousRect(rect) {
  const width = rectWidth(rect);
  const height = rectHeight(rect);
  const shortSide = Math.min(width, height);
  const longSide = Math.max(width, height);
  return (shortSide === 1 && longSide === 2) || (shortSide === 2 && longSide === 2) || (shortSide === 2 && longSide === 3);
}
function isCornerishRect(rect) {
  const touchesHorizontalEdge = rect.left === 0 || rect.right === cols - 1;
  const touchesVerticalEdge = rect.top === 0 || rect.bottom === rows - 1;
  return touchesHorizontalEdge && touchesVerticalEdge;
}
function scoreRegionShape(rect) {
  const area = rectArea(rect);
  const width = rectWidth(rect);
  const height = rectHeight(rect);
  const shortSide = Math.min(width, height);
  const longSide = Math.max(width, height);
  let score = 0;
  if (area > getHardMaxArea()) score -= 80 + (area - getHardMaxArea()) * 4;
  if ([3, 4, 5, 6, 8, 10, 12, 14, 15, 16, 18].includes(area)) score += 10;
  if (area >= 8 && area <= getHardMaxArea()) score += 7;
  if (area <= 2) score -= 4;
  if (isTooObviousRect(rect)) score -= difficultyLevel === "hard" ? 30 : 10;
  if (width === height) score -= 5;
  if (area >= 8 && longSide >= shortSide * 2 && shortSide > 1) score += 3;
  if (shortSide === 1 && area >= 8) score -= 5;
  return score;
}
function scoreSplitParts(a, b) {
  const areaA = rectArea(a);
  const areaB = rectArea(b);
  const smaller = Math.min(areaA, areaB);
  const larger = Math.max(areaA, areaB);
  const balance = smaller / larger;
  let score = scoreRegionShape(a) + scoreRegionShape(b);
  score += balance * 10;
  if (balance < 0.12) score -= 16;
  if (balance < 0.22) score -= 8;
  if (smaller === 1) score -= 2;
  if (areaA === areaB) score -= 7;
  const widthA = rectWidth(a);
  const heightA = rectHeight(a);
  const widthB = rectWidth(b);
  const heightB = rectHeight(b);
  const makesFullHeightBands = heightA === rows && heightB === rows;
  const makesFullWidthBands = widthA === cols && widthB === cols;
  if (makesFullHeightBands || makesFullWidthBands) score -= 7;
  const stripA = Math.max(widthA, heightA) >= Math.min(widthA, heightA) * 3;
  const stripB = Math.max(widthB, heightB) >= Math.min(widthB, heightB) * 3;
  if (stripA || stripB) score -= 10;
  if (stripA && stripB) score -= 6;
  const sameOrientation = (widthA > heightA && widthB > heightB) || (heightA > widthA && heightB > widthB);
  if (sameOrientation) score -= 8;
  const sameSpan = (widthA === widthB && Math.abs(heightA - heightB) <= 1) || (heightA === heightB && Math.abs(widthA - widthB) <= 1);
  if (sameSpan) score -= 3;
  return score + Math.random() * 4;
}
function splitRegion(region) {
  const options = [];
  for (let cut = region.left; cut < region.right; cut += 1) {
    const left = { ...region, right: cut };
    const right = { ...region, left: cut + 1 };
    options.push({ parts: [left, right], score: scoreSplitParts(left, right) });
  }
  for (let cut = region.top; cut < region.bottom; cut += 1) {
    const top = { ...region, bottom: cut };
    const bottom = { ...region, top: cut + 1 };
    options.push({ parts: [top, bottom], score: scoreSplitParts(top, bottom) });
  }
  if (!options.length) return null;
  options.sort((a, b) => b.score - a.score);
  const bestScore = options[0].score;
  const pool = options.filter((option) => option.score >= bestScore - 20).slice(0, 24);
  const floorScore = pool[pool.length - 1].score;
  const weighted = pool.map((option) => ({
    option,
    weight: Math.max(0.4, (option.score - floorScore + 1) ** 1.25),
  }));
  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
  let pick = Math.random() * totalWeight;
  for (const item of weighted) {
    pick -= item.weight;
    if (pick <= 0) return item.option.parts;
  }
  return pool[randInt(0, pool.length - 1)].parts;
}
function makeSolvableRegions() {
  const regions = [{ left: 0, top: 0, right: cols - 1, bottom: rows - 1 }];
  const target = getTargetRegionCount();
  const preferredMaxArea = getPreferredMaxArea();
  const hardMaxArea = getHardMaxArea();
  let guard = 0;
  while (guard < 400) {
    guard += 1;
    const candidates = regions
      .map((region, index) => ({ region, index, area: rectArea(region) }))
      .filter(({ region, area }) => area > 1 && (region.right > region.left || region.bottom > region.top));
    if (!candidates.length) break;
    candidates.sort((a, b) => b.area - a.area);
    const largest = candidates[0];
    const shouldSplitLargest = largest.area > hardMaxArea || regions.length < target;
    if (!shouldSplitLargest) break;
    const pool = candidates.filter(({ area }) => area > preferredMaxArea);
    const picked = pool.length ? pool[0] : candidates[randInt(0, Math.min(2, candidates.length - 1))];
    const split = splitRegion(picked.region);
    if (!split) break;
    regions.splice(picked.index, 1, split[0], split[1]);
  }
  return regions;
}

// --- Level generation ---
function generateNumbers() {
  const regions = makeSolvableRegions();
  const isHard = difficultyLevel === "hard";
  return regions.map((region, index) => {
    const solutionRect = cloneRect(region);
    let row, col;
    if (isHard) {
      const rH = rectHeight(solutionRect);
      const rW = rectWidth(solutionRect);
      const margin = 2;
      if (rH >= 2 * margin + 1 && rW >= 2 * margin + 1) {
        row = randInt(solutionRect.top + margin, solutionRect.bottom - margin);
        col = randInt(solutionRect.left + margin, solutionRect.right - margin);
      } else if (rH >= 4) {
        row = randInt(solutionRect.top + 1, solutionRect.bottom - 1);
        col = randInt(solutionRect.left + 1, solutionRect.right - 1);
      } else if (rH >= 3) {
        row = randInt(solutionRect.top + 1, solutionRect.bottom - 1);
        col = randInt(solutionRect.left, solutionRect.right);
      } else if (rW >= 4) {
        row = randInt(solutionRect.top, solutionRect.bottom);
        col = randInt(solutionRect.left + 1, solutionRect.right - 1);
      } else {
        row = randInt(solutionRect.top, solutionRect.bottom);
        col = randInt(solutionRect.left, solutionRect.right);
      }
    } else {
      row = randInt(solutionRect.top, solutionRect.bottom);
      col = randInt(solutionRect.left, solutionRect.right);
    }
    return {
      id: `number-${nextNumberId++}`,
      solutionId: `solution-${index}`,
      row, col,
      value: rectArea(solutionRect),
      solutionRect,
      state: "neutral",
    };
  });
}

// --- Analysis: candidate rects ---
function getPossibleRects(value, numRow, numCol, gridRows, gridCols) {
  const rects = [];
  for (let w = 1; w <= gridCols; w++) {
    if (value % w !== 0) continue;
    const h = value / w;
    if (h > gridRows) continue;
    const minLeft = Math.max(0, numCol - w + 1);
    const maxLeft = Math.min(numCol, gridCols - w);
    const minTop = Math.max(0, numRow - h + 1);
    const maxTop = Math.min(numRow, gridRows - h);
    for (let left = minLeft; left <= maxLeft; left++) {
      for (let top = minTop; top <= maxTop; top++) {
        rects.push({ left, top, right: left + w - 1, bottom: top + h - 1 });
      }
    }
  }
  return rects;
}
function rectsOverlap(a, b) {
  return !(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top);
}

// --- Analysis: CellDepth (three-phase reasoning) ---
function computeCellDepth(levelNumbers, gridRows, gridCols) {
  const cands = levelNumbers.map((num) =>
    [...getPossibleRects(num.value, num.row, num.col, gridRows, gridCols)]
  );
  if (cands.some((c) => c.length === 0)) {
    return { depth: 0, constrainedCount: 0, valid: false };
  }
  const n = cands.length;
  const constrained = new Set();
  let depth = 0;

  let anyPhaseChanged = true;
  while (anyPhaseChanged && constrained.size < n) {
    anyPhaseChanged = false;

    // Phase 1: Cell coverage
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        let covering = -1, count = 0;
        for (let i = 0; i < n; i++) {
          if (constrained.has(i)) continue;
          if (cands[i].some((rect) =>
            c >= rect.left && c <= rect.right && r >= rect.top && r <= rect.bottom
          )) {
            count++; covering = i;
            if (count > 1) break;
          }
        }
        if (count === 1 && !constrained.has(covering)) {
          const idx = covering;
          const before = cands[idx].length;
          cands[idx] = cands[idx].filter((rect) =>
            c >= rect.left && c <= rect.right && r >= rect.top && r <= rect.bottom
          );
          if (cands[idx].length === 0) {
            return { depth, constrainedCount: constrained.size, valid: false };
          }
          if (cands[idx].length < before) {
            constrained.add(idx);
            anyPhaseChanged = true;
          }
        }
      }
    }

    // Phase 2: Area matching
    for (let i = 0; i < n; i++) {
      if (constrained.has(i)) continue;
      const remaining = cands[i];
      if (remaining.length === 0) {
        return { depth, constrainedCount: constrained.size, valid: false };
      }
      const coveredCells = new Set();
      for (const rect of remaining) {
        for (let r = rect.top; r <= rect.bottom; r++) {
          for (let c = rect.left; c <= rect.right; c++) {
            coveredCells.add(`${r},${c}`);
          }
        }
      }
      if (coveredCells.size === levelNumbers[i].value && !constrained.has(i)) {
        constrained.add(i);
        anyPhaseChanged = true;
      }
    }

    // Phase 3: Intersection propagation
    for (let i = 0; i < n; i++) {
      if (constrained.has(i)) continue;
      const rects = cands[i];
      if (rects.length <= 1) continue;

      let iLeft = -Infinity, iTop = -Infinity, iRight = Infinity, iBottom = Infinity;
      for (const rect of rects) {
        iLeft = Math.max(iLeft, rect.left);
        iTop = Math.max(iTop, rect.top);
        iRight = Math.min(iRight, rect.right);
        iBottom = Math.min(iBottom, rect.bottom);
      }
      if (iLeft > iRight || iTop > iBottom) continue;

      for (let j = 0; j < n; j++) {
        if (j === i || constrained.has(j)) continue;
        const before = cands[j].length;
        cands[j] = cands[j].filter((rect) =>
          rect.right < iLeft || rect.left > iRight ||
          rect.bottom < iTop || rect.top > iBottom
        );
        if (cands[j].length === 0) {
          return { depth, constrainedCount: constrained.size, valid: false };
        }
        if (cands[j].length < before) {
          anyPhaseChanged = true;
        }
      }
    }

    // ---- Phase 4: Forward checking ----
    for (let i = 0; i < n; i++) {
      if (constrained.has(i)) continue;
      const rects = cands[i];
      if (rects.length <= 1) continue;

      const viable = [];
      for (const testRect of rects) {
        let contradiction = false;
        for (let j = 0; j < n; j++) {
          if (j === i || constrained.has(j)) continue;
          const allOverlap = cands[j].every((r2) =>
            !(r2.right < testRect.left || testRect.right < r2.left ||
              r2.bottom < testRect.top || testRect.bottom < r2.top)
          );
          if (allOverlap) { contradiction = true; break; }
        }
        if (!contradiction) viable.push(testRect);
      }

      if (viable.length < rects.length) {
        cands[i] = viable;
        anyPhaseChanged = true;
        if (viable.length === 0) {
          return { depth, constrainedCount: constrained.size, valid: false };
        }
        if (viable.length === 1) {
          constrained.add(i);
        }
      }
    }

    if (anyPhaseChanged) depth++;
  }

  return { depth, constrainedCount: constrained.size, allConstrained: constrained.size === n, valid: true };
}

function computeAverageCandidateCount(levelNumbers, gridRows, gridCols) {
  let total = 0;
  for (const num of levelNumbers) {
    total += getPossibleRects(num.value, num.row, num.col, gridRows, gridCols).length;
  }
  return total / levelNumbers.length;
}

function computeCellCompetition(levelNumbers, gridRows, gridCols) {
  const candidates = levelNumbers.map((num) =>
    getPossibleRects(num.value, num.row, num.col, gridRows, gridCols)
  );
  let total = 0;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      let count = 0;
      for (const rects of candidates) {
        if (rects.some((rect) => c >= rect.left && c <= rect.right && r >= rect.top && r <= rect.bottom)) {
          count++;
        }
      }
      if (count >= 2) total += count - 1;
    }
  }
  return total;
}

// --- Analysis: stripe ---
function computeStripeMetrics(levelNumbers) {
  let stripCount = 0, hCount = 0, vCount = 0, fullSpanCount = 0;
  for (const n of levelNumbers) {
    const w = rectWidth(n.solutionRect);
    const h = rectHeight(n.solutionRect);
    if (w >= h * 3 || h >= w * 3) stripCount++;
    if (w > h) hCount++;
    else if (h > w) vCount++;
    if (n.solutionRect.left === 0 && n.solutionRect.right === cols - 1) fullSpanCount++;
    if (n.solutionRect.top === 0 && n.solutionRect.bottom === rows - 1) fullSpanCount++;
  }
  const oriented = hCount + vCount;
  const n = levelNumbers.length;
  return {
    stripeDensity: stripCount / Math.max(1, n),
    orientUniformity: oriented === 0 ? 0 : Math.max(hCount, vCount) / oriented,
    fullSpanRatio: fullSpanCount / Math.max(1, n),
  };
}

// --- Analysis: structure ---
function analyzeRegionStructure(levelNumbers) {
  let horizontal = 0, vertical = 0, stripCount = 0, competitionScore = 0;
  const aspectKeys = new Set();
  const widths = new Map();
  const heights = new Map();
  for (const number of levelNumbers) {
    const width = rectWidth(number.solutionRect);
    const height = rectHeight(number.solutionRect);
    const shortSide = Math.min(width, height);
    const longSide = Math.max(width, height);
    if (width > height) horizontal += 1;
    if (height > width) vertical += 1;
    if (longSide >= shortSide * 3) stripCount += 1;
    aspectKeys.add(`${shortSide}:${longSide}`);
    widths.set(width, (widths.get(width) || 0) + 1);
    heights.set(height, (heights.get(height) || 0) + 1);
  }
  for (let i = 0; i < levelNumbers.length; i += 1) {
    for (let j = i + 1; j < levelNumbers.length; j += 1) {
      if (!isAdjacent(levelNumbers[i].solutionRect, levelNumbers[j].solutionRect)) continue;
      const high = Math.max(levelNumbers[i].value, levelNumbers[j].value);
      const low = Math.min(levelNumbers[i].value, levelNumbers[j].value);
      if (high >= 8 && low <= 5) competitionScore += 1;
    }
  }
  const orientedCount = horizontal + vertical;
  const orientationMix = orientedCount === 0 ? 0.5 : Math.min(horizontal, vertical) / orientedCount;
  return { orientationMix, aspectVariety: aspectKeys.size, stripRatio: stripCount / Math.max(1, levelNumbers.length), competitionScore };
}

function countShapeOptions(area) {
  let count = 0;
  for (let w = 1; w <= cols; w++) {
    if (area % w !== 0) continue;
    if (area / w <= rows) count += 1;
  }
  return count;
}

// --- Fake difficulty detection ---
function countTrivialFirstRound(levelNumbers) {
  // Numbers that have only 1 possible rectangle (ignoring all constraints)
  let trivial = 0;
  for (const n of levelNumbers) {
    const rects = getPossibleRects(n.value, n.row, n.col, rows, cols);
    if (rects.length <= 1) trivial++;
  }
  return trivial;
}

function countNumShapes(area) {
  let c = 0;
  for (let w = 1; w <= cols; w++) {
    if (area % w !== 0) continue;
    if (area / w <= rows) c++;
  }
  return c;
}

// --- Compute pattern diversity ---
function computePatternDiversity(levelNumbers) {
  const n = levelNumbers.length;
  const values = levelNumbers.map((x) => x.value);
  const valFreq = new Map();
  for (const v of values) valFreq.set(v, (valFreq.get(v) || 0) + 1);
  const maxValFreq = Math.max(...valFreq.values());
  const valueDiversity = valFreq.size / n;
  const shapes = levelNumbers.map((x) => `${rectWidth(x.solutionRect)}x${rectHeight(x.solutionRect)}`);
  const shapeFreq = new Map();
  for (const s of shapes) shapeFreq.set(s, (shapeFreq.get(s) || 0) + 1);
  const maxShapeFreq = Math.max(...shapeFreq.values());
  const shapeDiversity = shapeFreq.size / n;
  const rowMap = new Map(), colMap = new Map();
  for (const x of levelNumbers) {
    rowMap.set(x.row, (rowMap.get(x.row) || 0) + 1);
    colMap.set(x.col, (colMap.get(x.col) || 0) + 1);
  }
  const rowClusterRatio = Math.max(0, ...rowMap.values()) / n;
  const colClusterRatio = Math.max(0, ...colMap.values()) / n;
  let sameValueAdjacent = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (levelNumbers[i].value !== levelNumbers[j].value) continue;
      if (isAdjacent(levelNumbers[i].solutionRect, levelNumbers[j].solutionRect)) sameValueAdjacent++;
    }
  }
  return { valueDiversity, shapeDiversity, maxValFreq, maxShapeFreq, rowClusterRatio, colClusterRatio, sameValueAdjacent };
}

// --- Partial evaluateHardQuality for test ---
function testHardQuality(levelNumbers) {
  const pd = computePatternDiversity(levelNumbers);
  const n = levelNumbers.length;
  if (pd.maxValFreq / n > 0.55 && n >= 5) return { ok: false, score: 0, reasons: [`值重复`] };
  if (pd.maxShapeFreq / n > 0.50 && n >= 6) return { ok: false, score: 0, reasons: [`形状重复`] };
  if (pd.rowClusterRatio > 0.50) return { ok: false, score: 0, reasons: [`行聚集`] };
  if (pd.colClusterRatio > 0.50) return { ok: false, score: 0, reasons: [`列聚集`] };
  if (pd.sameValueAdjacent >= 6) return { ok: false, score: 0, reasons: [`同值相邻`] };
  const sm = computeStripeMetrics(levelNumbers);
  if (sm.stripeDensity > 0.45) return { ok: false, score: 0, reasons: [`长条`] };
  if (sm.orientUniformity > 0.85 && n >= 5) return { ok: false, score: 0, reasons: [`单向`] };
  const simpleRects = levelNumbers.filter(x => isTooObviousRect(x.solutionRect)).length;
  if (simpleRects > 1) return { ok: false, score: 0, reasons: [`简单矩形`] };
  const ld = computeCellDepth(levelNumbers, rows, cols);
  const avgCand = computeAverageCandidateCount(levelNumbers, rows, cols);
  const compCount = computeCellCompetition(levelNumbers, rows, cols);
  const orientMix = analyzeRegionStructure(levelNumbers).orientationMix;
  const uniqueVals = new Set(levelNumbers.map(x => x.value)).size;

  let score = pd.valueDiversity * 200 + pd.shapeDiversity * 150;
  score += (1 - Math.min(pd.sameValueAdjacent, 5) / 5) * 100;
  score += orientMix * 120;
  score += (ld.valid ? ld.depth : 0) * 150;
  score += Math.min(compCount / Math.max(1, rows * cols) * 100, 60);
  score -= sm.stripeDensity * 200;
  score -= sm.fullSpanRatio * 200;
  score -= (1 - uniqueVals / n) * 200;

  return { ok: score >= 300 && ld.valid && ld.depth >= 1 && simpleRects <= 1, score, depth: ld.depth };
}

// === MAIN TEST ===
console.log("=== Hard Difficulty Test ===");
console.log(`Grid: ${cols} x ${rows}, Difficulty: ${difficultyLevel}`);
console.log("");

const totalLevels = 20;
const results = [];
const SIMULATED_ATTEMPTS = 240;

function formatRect(r) {
  return `(${r.left},${r.top})-(${r.right},${r.bottom})`;
}

for (let seed = 0; seed < totalLevels; seed++) {
  // Reset RNG state per level (Math.random used everywhere)
  // Each level is independent
  nextNumberId = 1;
  
  const numbers = generateNumbers();
  
  // Per-number analysis
  const perNumber = numbers.map(n => ({
    id: n.id, value: n.value,
    row: n.row, col: n.col,
    solutionRect: formatRect(n.solutionRect),
    rectW: rectWidth(n.solutionRect),
    rectH: rectHeight(n.solutionRect),
    candidateCount: getPossibleRects(n.value, n.row, n.col, rows, cols).length,
    shapeOptions: countNumShapes(n.value),
  }));
  
  // Aggregate analysis
  const ld = computeCellDepth(numbers, rows, cols);
  const avgCand = computeAverageCandidateCount(numbers, rows, cols);
  const comp = computeCellCompetition(numbers, rows, cols);
  const sm = computeStripeMetrics(numbers);
  const struct = analyzeRegionStructure(numbers);
  const trivial = countTrivialFirstRound(numbers);
  const simpleRects = numbers.filter(n => isTooObviousRect(n.solutionRect)).length;
  
  // Spread of candidate counts
  const cands = numbers.map(n => getPossibleRects(n.value, n.row, n.col, rows, cols).length);
  const minCand = Math.min(...cands);
  const maxCand = Math.max(...cands);
  
  results.push({
    numbers: numbers.length,
    ldDepth: ld.depth,
    ldAllLocked: ld.allConstrained || false,
    ldLockedCount: ld.constrainedCount,
    avgCand,
    minCand, maxCand,
    competition: comp,
    stripeDensity: sm.stripeDensity,
    orientUniformity: sm.orientUniformity,
    fullSpanRatio: sm.fullSpanRatio,
    orientationMix: struct.orientationMix,
    trivialInFirstRound: trivial,
    simpleRects,
    perNumber,
  });
}

// === SUMMARY STATS ===
console.log(`=== ${totalLevels} 局困难难度测试 ===\n`);

// Aggregate
const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;

const ldDepths = results.map(r => r.ldDepth);
const avgCands = results.map(r => r.avgCand);
const comps = results.map(r => r.competition);
const trivials = results.map(r => r.trivialInFirstRound);
const simples = results.map(r => r.simpleRects);
const nums = results.map(r => r.numbers);
const stripeDens = results.map(r => r.stripeDensity);
const orientUniforms = results.map(r => r.orientUniformity);
const orientMixes = results.map(r => r.orientationMix);
const allLockedCount = results.filter(r => r.ldAllLocked).length;

console.log("┌─────────────────────────────────────────────────────┐");
console.log("│                  核心指标汇总                        │");
console.log("├─────────────────────┬───────────────────────────────┤");
console.log(`│ 平均 CellDepth        │ ${avg(ldDepths).toFixed(2)}                              │`);
console.log(`│ 最大 CellDepth        │ ${Math.max(...ldDepths)}                              │`);
console.log(`│ 最小 CellDepth        │ ${Math.min(...ldDepths)}                              │`);
console.log(`│ 全部约束局数         │ ${allLockedCount}/${totalLevels}                           │`);
console.log(`│ 平均数字数量         │ ${avg(nums).toFixed(1)}                             │`);
console.log(`│ 平均候选矩形数       │ ${avg(avgCands).toFixed(1)}                             │`);
console.log(`│ 平均空间竞争分       │ ${avg(comps).toFixed(1)}                            │`);
console.log(`│ 平均简单矩形数       │ ${avg(simples).toFixed(2)}                             │`);
console.log(`│ 平均条带密度         │ ${avg(stripeDens).toFixed(3)}                            │`);
console.log(`│ 平均方向均匀度       │ ${avg(orientUniforms).toFixed(3)}                            │`);
console.log(`│ 平均方向混合度       │ ${avg(orientMixes).toFixed(3)}                            │`);
console.log(`│ 开局唯一候选数       │ 平均 ${avg(trivials).toFixed(1)} / 局                    │`);
console.log("└─────────────────────┴───────────────────────────────┘\n");

// Distribution
console.log("CellDepth 分布:");
const ldDist = {};
for (const d of ldDepths) {
  const k = `depth=${d}`;
  ldDist[k] = (ldDist[k] || 0) + 1;
}
for (const [k, v] of Object.entries(ldDist).sort()) {
  const bar = "█".repeat(Math.round(v / totalLevels * 40));
  console.log(`  ${k}: ${v}/20 ${bar}`);
}
console.log("");

// Per-level detail
console.log("=== 每局详细数据 ===\n");
for (let i = 0; i < results.length; i++) {
  const r = results[i];
  console.log(`--- #${i + 1} ---`);
  console.log(`  数字: ${r.numbers}个, 候选: ${r.avgCand.toFixed(1)}, 竞争: ${r.competition}`);
  console.log(`  CellDepth: ${r.ldDepth}${r.ldAllLocked ? " (全部约束)" : ` (约束${r.ldLockedCount}/${r.numbers})`}`);
  console.log(`  开局唯一: ${r.trivialInFirstRound}个, 简单矩形: ${r.simpleRects}个`);
  console.log(`  条带: ${r.stripeDensity.toFixed(2)}, 方向均匀: ${r.orientUniformity.toFixed(2)}, 方向混合: ${r.orientationMix.toFixed(3)}`);
  
  // Show per-number candidate counts distribution
  const candBuckets = { "1": 0, "2-3": 0, "4-6": 0, "7-10": 0, "10+": 0 };
  for (const p of r.perNumber) {
    if (p.candidateCount <= 1) candBuckets["1"]++;
    else if (p.candidateCount <= 3) candBuckets["2-3"]++;
    else if (p.candidateCount <= 6) candBuckets["4-6"]++;
    else if (p.candidateCount <= 10) candBuckets["7-10"]++;
    else candBuckets["10+"]++;
  }
  console.log(`  候选分布: ${Object.entries(candBuckets).filter(([k,v]) => v>0).map(([k,v]) => `${k}:${v}个`).join(", ")}`);
  console.log("");
}

// === ANALYSIS ===
console.log("=== 分析结论 ===\n");

// Detect fake difficulty
const lowLd = ldDepths.filter(d => d < 2).length;
const highTrivial = results.filter(r => r.trivialInFirstRound >= 3).length;
const stripeProblems = results.filter(r => r.stripeDensity > 0.3 && r.orientUniformity > 0.7).length;
const lowComp = results.filter(r => r.competition < 10).length;

console.log(`假困难检测:`);
console.log(`  CellDepth < 2: ${lowLd}/${totalLevels}`);
console.log(`  开局可锁定≥3个: ${highTrivial}/${totalLevels}`);
console.log(`  条带化严重: ${stripeProblems}/${totalLevels}`);
console.log(`  空间竞争过低(<10): ${lowComp}/${totalLevels}`);

const perceivedDifficulty = avg(ldDepths) >= 3 && lowLd <= 2 ? "高" :
  avg(ldDepths) >= 2 ? "中" : "低";
console.log(`\n综合判定: 困难模式推理深度 ${perceivedDifficulty}`);
console.log(`平均需要 ${avg(ldDepths).toFixed(1)} 轮单元格覆盖约束传播`);
console.log(`平均每个数字有 ${avg(avgCands).toFixed(1)} 个候选矩形`);

// === SIMULATED SELECTION (120 attempts) ===
console.log("\n=== 模拟 evaluateHardQuality 筛选 ===\n");
console.log(`模拟 ${SIMULATED_ATTEMPTS} 次生成 + 筛选...`);
// Run more batches and simulate selection
const selectionSims = 5;
let bestSelected = null;
let bestScore = -Infinity;

for (let sim = 0; sim < selectionSims; sim++) {
  nextNumberId = 1;
  let bestOverall = null;
  let bestOverallScore = -Infinity;
  let bestPassing = null;
  let bestPassingScore = -Infinity;
  let attempted = 0;
  let validated = 0;
  let passed = 0;

  for (let a = 0; a < SIMULATED_ATTEMPTS; a++) {
    const nums = generateNumbers();
    attempted++;

    // Skip validation check (assume validateLevel passes for most)
    validated++;
    const hq = testHardQuality(nums);

    if (hq.score > bestOverallScore) {
      bestOverall = nums;
      bestOverallScore = hq.score;
    }
    if (hq.ok) {
      passed++;
      if (hq.score > bestPassingScore) {
        bestPassing = nums;
        bestPassingScore = hq.score;
      }
    }
  }

  if (bestPassing) {
    const ld = computeCellDepth(bestPassing, rows, cols);
    const n = bestPassing.length;
    const vals = bestPassing.map(x => x.value);
    const valsStr = "[" + vals.join(",") + "]";
    const positions = bestPassing.map(x => `(${x.row},${x.col})`).join(" ");
    console.log(`  批次${sim+1}: 尝试${attempted}, 通过${passed}, 选中最优(depth=${ld.depth}) 数值=${valsStr}`);
    if (bestPassingScore > bestScore) {
      bestScore = bestPassingScore;
      bestSelected = bestPassing;
    }
  } else {
    // Fall back to best overall
    if (bestOverall) {
      const ld = computeCellDepth(bestOverall, rows, cols);
      const hq = testHardQuality(bestOverall);
      console.log(`  批次${sim+1}: 尝试${attempted}, 通过${passed}, 回退(depth=${ld.depth}, score=${Math.round(hq.score)})`);
    }
  }
}

if (bestSelected) {
  const ld = computeCellDepth(bestSelected, rows, cols);
  const avgCand = computeAverageCandidateCount(bestSelected, rows, cols);
  const comp = computeCellCompetition(bestSelected, rows, cols);
  const sm = computeStripeMetrics(bestSelected);
  const sr = bestSelected.filter(n => isTooObviousRect(n.solutionRect)).length;

  console.log("\n--- 选中的最优关卡 ---");
  console.log(`  CellDepth: ${ld.depth}`);
  console.log(`  候选: ${avgCand.toFixed(1)}, 竞争: ${comp}`);
  console.log(`  简单矩形: ${sr}, 条带: ${sm.stripeDensity.toFixed(2)}`);
  console.log(`  方向均匀: ${sm.orientUniformity.toFixed(2)}`);
  console.log(`  数字数: ${bestSelected.length}`);
  console.log(`  数值: [${bestSelected.map(x=>x.value).join(",")}]`);
  console.log(`  位置: ${bestSelected.map(x=>`(${x.row},${x.col})`).join(" ")}`);
}
