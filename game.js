const gridEl = document.getElementById("grid");
const boardEl = document.getElementById("board");
const ringsLayer = document.getElementById("ringsLayer");
const answerLayer = document.getElementById("answerLayer");
const previewLayer = document.getElementById("previewLayer");
const statusText = document.getElementById("statusText");
const progressText = document.getElementById("progressText");
const winOverlay = document.getElementById("winOverlay");
const newButton = document.getElementById("newButton");
const nextButton = document.getElementById("nextButton");
const clearButton = document.getElementById("clearButton");
const answerButton = document.getElementById("answerButton");
const soundButton = document.getElementById("soundButton");
const volumeSlider = document.getElementById("volumeSlider");
const sizeSelect = document.getElementById("sizeSelect");
const difficultySelect = document.getElementById("difficultySelect");
const levelError = document.getElementById("levelError");
const debugStats = document.getElementById("debugStats");
const debugDiagnostics = document.getElementById("debugDiagnostics");

const COLORS = ["#2f80ed", "#eb5757", "#27ae60", "#f2994a", "#9b51e0", "#00a8a8", "#d94686"];

let rows = 8;
let cols = 8;
let numbers = [];
let rings = [];
let cells = [];
let dragStart = null;
let pendingStart = null;
let activePointer = null;
let movedDuringPointer = false;
let nextRingId = 1;
let nextNumberId = 1;
let answerVisible = false;
let hoveredSolutionId = null;
let selectedSolutionId = null;
let lastValidation = null;
let lastDiagnostics = null;
let lastQuality = null;
let soundEnabled = true;
let won = false;
let difficultyLevel = "normal";
let searchingForScore = false;
let searchScoreTarget = 0;

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function audioCall(method, ...args) {
  const manager = globalThis.AudioManager || globalThis.window?.AudioManager;
  if (!manager || typeof manager[method] !== "function") return;
  manager[method](...args);
}

function unlockAudio() {
  audioCall("unlock");
}

function parseSize(value) {
  const [c, r] = value.split("x").map(Number);
  return { cols: c, rows: r };
}

function rectArea(rect) {
  return (rect.right - rect.left + 1) * (rect.bottom - rect.top + 1);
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

function styleRect(el, rect) {
  el.style.left = `${(rect.left / cols) * 100}%`;
  el.style.top = `${(rect.top / rows) * 100}%`;
  el.style.width = `${((rect.right - rect.left + 1) / cols) * 100}%`;
  el.style.height = `${((rect.bottom - rect.top + 1) / rows) * 100}%`;
}

function getPreferredMaxArea() {
  // Difficulty-agnostic: generation produces same structural quality for all levels
  if (rows === 8 && cols === 8) return 16;
  return Math.max(8, Math.floor(rows * cols * 0.26));
}

function getHardMaxArea() {
  // Difficulty-agnostic: only caps region size, not a difficulty lever
  if (rows === 8 && cols === 8) return 18;
  return Math.floor(rows * cols * 0.30);
}

function getTargetRegionCount() {
  // Difficulty-agnostic: all modes get the same range of region counts
  if (rows === 8 && cols === 8) return randInt(9, 13);
  return Math.max(7, Math.min(14, Math.round((rows * cols) / 6.5)));
}

function getQualityOkThreshold() {
  if (difficultyLevel === "normal") return 80;
  return 68; // easy (hard uses its own evaluateHardQuality)
}

function getMaxQualityAttempts() {
  if (difficultyLevel === "easy") return 60;
  if (difficultyLevel === "hard") return 240;
  return 120; // normal
}

function rectWidth(rect) {
  return rect.right - rect.left + 1;
}

function rectHeight(rect) {
  return rect.bottom - rect.top + 1;
}

function splitRegion(region, context = {}) {
  const options = [];

  for (let cut = region.left; cut < region.right; cut += 1) {
    const left = { ...region, right: cut };
    const right = { ...region, left: cut + 1 };
    options.push({ parts: [left, right], score: scoreSplitParts(left, right, context) });
  }

  for (let cut = region.top; cut < region.bottom; cut += 1) {
    const top = { ...region, bottom: cut };
    const bottom = { ...region, top: cut + 1 };
    options.push({ parts: [top, bottom], score: scoreSplitParts(top, bottom, context) });
  }

  if (!options.length) return null;

  options.sort((a, b) => b.score - a.score);
  const bestScore = options[0].score;
  const pool = options.filter((option) => option.score >= bestScore - 15).slice(0, 18);
  if (!pool.length) return null;
  const floorScore = pool[pool.length - 1].score;
  const weighted = pool.map((option) => ({
    option,
    weight: Math.max(0.2, (option.score - floorScore + 1) ** 1.5),
  }));
  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
  let pick = Math.random() * totalWeight;

  for (const item of weighted) {
    pick -= item.weight;
    if (pick <= 0) return item.option.parts;
  }

  return pool[randInt(0, pool.length - 1)].parts;
}

function scoreSplitParts(a, b, context = {}) {
  const areaA = rectArea(a);
  const areaB = rectArea(b);
  const smaller = Math.min(areaA, areaB);
  const larger = Math.max(areaA, areaB);
  const balance = smaller / larger;
  const widthA = rectWidth(a);
  const heightA = rectHeight(a);
  const widthB = rectWidth(b);
  const heightB = rectHeight(b);

  let score = scoreRegionShape(a) + scoreRegionShape(b);

  // --- Balance: prefer moderate imbalance (less regular) ---
  if (balance >= 0.33 && balance <= 0.47) {
    score += 16;         // sweet spot
  } else if (balance >= 0.24 && balance <= 0.55) {
    score += 8;
  } else if (balance >= 0.12 && balance < 0.24) {
    score -= 8;
  } else if (balance < 0.12) {
    score -= 20;
  }
  // Near-equal splits create rigid symmetry
  if (balance > 0.47 && balance <= 0.53) {
    score -= 14;
  }

  // --- Orientation alternation (soft sliding window, avoid rigid locking) ---
  if (context.parentSplits && context.parentSplits.length > 0) {
    const isVerticalCut = (heightA === heightB);
    const isHorizontalCut = (widthA === widthB);
    // Count how many of the recent splits share this cut's orientation
    let sameCount = 0;
    for (const s of context.parentSplits) {
      if ((s === 'v' && isVerticalCut) || (s === 'h' && isHorizontalCut)) sameCount++;
    }
    if (sameCount >= 2) {
      score -= 12;  // 3+ consecutive same direction — too stripe-prone
    } else if (sameCount >= 1) {
      score -= 3;   // mild repetition — slight penalty
    } else {
      score += 5;   // full alternation — small bonus
    }
  }

  // --- Full-span stripes — penalize, but not so harshly that first cut collapses ---
  const makesFullHeightBands = heightA === rows && heightB === rows;
  const makesFullWidthBands = widthA === cols && widthB === cols;
  if (makesFullHeightBands || makesFullWidthBands) score -= 16;

  // --- Strip penalty (one dim >= 3x the other) ---
  const stripA = Math.max(widthA, heightA) >= Math.min(widthA, heightA) * 3;
  const stripB = Math.max(widthB, heightB) >= Math.min(widthB, heightB) * 3;
  if (stripA) score -= 16;
  if (stripB) score -= 16;
  if (stripA && stripB) score -= 12;

  // --- Width-1 or height-1 (extremely skinny strips) ---
  if (widthA === 1 || heightA === 1) score -= 12;
  if (widthB === 1 || heightB === 1) score -= 12;

  // --- Same orientation children ---
  const sameOrientation = (widthA > heightA && widthB > heightB) || (heightA > widthA && heightB > widthB);
  if (sameOrientation) score -= 14;

  // --- Same / near-same span penalty ---
  const sameSpan = (widthA === widthB && Math.abs(heightA - heightB) <= 1) || (heightA === heightB && Math.abs(widthA - widthB) <= 1);
  if (sameSpan) score -= 10;

  // --- Obvious rects (1x2, 2x2, 2x3) — notable penalty, not lethal ---
  if (isTooObviousRect(a)) score -= 16;
  if (isTooObviousRect(b)) score -= 16;

  // --- Small fragment prevention ---
  if (smaller === 1) score -= 14;
  if (smaller === 2 && balance < 0.2) score -= 8;

  // --- Area variety bonus ---
  const areaOptsA = countShapeOptions(areaA);
  const areaOptsB = countShapeOptions(areaB);
  if (areaOptsA >= 3) score += 4;
  if (areaOptsB >= 3) score += 4;
  if (areaA !== areaB && areaA >= 6 && areaB >= 6) score += 3;

  return score + Math.random() * 4;
}

function scoreRegionShape(rect) {
  const area = rectArea(rect);
  const width = rectWidth(rect);
  const height = rectHeight(rect);
  const shortSide = Math.min(width, height);
  const longSide = Math.max(width, height);
  let score = 0;

  if (area > getHardMaxArea()) score -= 100 + (area - getHardMaxArea()) * 6;
  if ([3, 4, 5, 6, 8, 10, 12, 14, 15, 16, 18].includes(area)) score += 10;
  if (area >= 8 && area <= getHardMaxArea()) score += 7;
  if (area <= 2) score -= 6;
  if (isTooObviousRect(rect)) score -= 16;
  if (width === height && area > 1) score -= 8;
  if (width === height && area >= 9) score -= 6;
  if (area >= 8 && longSide >= shortSide * 2 && shortSide > 1) score += 3;
  if (shortSide === 1 && area >= 6) score -= 10;
  if (shortSide === 1 && area >= 10) score -= 8;
  const shapeOptions = countShapeOptions(area);
  if (shapeOptions >= 4) score += 4;
  if (shapeOptions === 3) score += 2;

  return score;
}

function makeSolvableRegions() {
  // Track recent split orientations for alternation (sliding window of 2)
  const entries = [{ region: { left: 0, top: 0, right: cols - 1, bottom: rows - 1 }, parentSplits: [] }];
  const target = getTargetRegionCount();
  const preferredMaxArea = getPreferredMaxArea();
  const hardMaxArea = getHardMaxArea();
  let guard = 0;

  while (guard < 400) {
    guard += 1;
    const candidates = entries
      .map((entry, index) => ({ region: entry.region, parentSplits: entry.parentSplits, index, area: rectArea(entry.region) }))
      .filter(({ region, area }) => area > 1 && (region.right > region.left || region.bottom > region.top));

    if (!candidates.length) break;

    candidates.sort((a, b) => b.area - a.area);
    const largest = candidates[0];
    // Force-split any region that spans full board width or height (avoids boring stripes)
    const isFullSpan = (largest.region.left === 0 && largest.region.right === cols - 1) ||
                       (largest.region.top === 0 && largest.region.bottom === rows - 1);
    const shouldSplitLargest = largest.area > hardMaxArea || entries.length < target || isFullSpan;
    if (!shouldSplitLargest) break;

    // Pick region to split: prefer largest > preferredMaxArea, with randomness for diversity
    const pool = candidates.filter(({ area }) => area > preferredMaxArea);
    let picked;
    if (pool.length >= 3) {
      picked = pool[randInt(0, 2)];       // randomly pick from top 3
    } else if (pool.length > 0) {
      picked = pool[0];                    // only 1–2 candidates, take the largest
    } else {
      picked = candidates[randInt(0, Math.min(2, candidates.length - 1))];
    }

    // Split with orientation history context
    const split = splitRegion(picked.region, { parentSplits: picked.parentSplits });
    if (!split) break;

    // Determine this split's orientation
    const splitIsVertical = (rectHeight(split[0]) === rectHeight(split[1]));
    const childOrientation = splitIsVertical ? 'v' : 'h';

    // Append to window, keep last 2
    const newSplits = [...picked.parentSplits, childOrientation].slice(-2);

    entries.splice(picked.index, 1,
      { region: split[0], parentSplits: newSplits },
      { region: split[1], parentSplits: newSplits }
    );
  }

  return entries.map((e) => e.region);
}

function cloneRect(rect) {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
}

function generateNumbers() {
  const regions = makeSolvableRegions();
  const isHard = difficultyLevel === "hard";
  const isNormal = difficultyLevel === "normal";
  const targetCount = getTargetRegionCount();

  // Build placement order: process larger rects first
  const indexed = regions.map((region, index) => ({ region, index, area: rectArea(region) }));
  indexed.sort((a, b) => b.area - a.area);

  // Track occupied rows/cols to avoid clustering
  const usedRows = new Set();
  const usedCols = new Set();
  const placementResult = new Array(regions.length);

  for (const { region, index } of indexed) {
    const solutionRect = cloneRect(region);
    let row, col;

    // Collect valid cells with penalty for used rows/cols
    const validCells = [];
    for (let r = solutionRect.top; r <= solutionRect.bottom; r++) {
      for (let c = solutionRect.left; c <= solutionRect.right; c++) {
        let penalty = 0;
        if (usedRows.has(r)) penalty += 1;
        if (usedCols.has(c)) penalty += 1;
        validCells.push({ row: r, col: c, penalty });
      }
    }

    // Shuffle then sort by penalty (prefer fresh rows/cols)
    for (let i = validCells.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      const tmp = validCells[i];
      validCells[i] = validCells[j];
      validCells[j] = tmp;
    }
    validCells.sort((a, b) => a.penalty - b.penalty);

    if (isHard) {
      // Hard: strongly bias toward edges and corners
      const edgeCells = validCells.filter((c) =>
        c.row === solutionRect.top || c.row === solutionRect.bottom ||
        c.col === solutionRect.left || c.col === solutionRect.right
      );
      const pool = edgeCells.length >= 2 ? edgeCells : validCells;
      const pick = pool[randInt(0, Math.min(pool.length - 1, 3))];
      row = pick.row;
      col = pick.col;
    } else if (isNormal) {
      // Normal: prefer non-center positions (outer 60% of rect)
      const outerCells = validCells.filter((c) => {
        const rDist = Math.min(c.row - solutionRect.top, solutionRect.bottom - c.row);
        const cDist = Math.min(c.col - solutionRect.left, solutionRect.right - c.col);
        const maxDist = Math.max(Math.floor(rectHeight(solutionRect) / 2), Math.floor(rectWidth(solutionRect) / 2));
        return Math.min(rDist, cDist) < Math.max(1, Math.floor(maxDist * 0.6));
      });
      const pool = outerCells.length >= 2 ? outerCells : validCells;
      const pick = pool[randInt(0, Math.min(pool.length - 1, 5))];
      row = pick.row;
      col = pick.col;
    } else {
      // Easy: prefer row/col diversity
      const pick = validCells[randInt(0, Math.min(validCells.length - 1, 7))];
      row = pick.row;
      col = pick.col;
    }

    usedRows.add(row);
    usedCols.add(col);

    placementResult[index] = {
      id: `number-${nextNumberId++}`,
      solutionId: `solution-${index}`,
      row,
      col,
      value: rectArea(solutionRect),
      solutionRect,
      state: "neutral",
    };
  }

  const nums = placementResult;
  nums.targetRegionCount = targetCount;
  return nums;
}

function getSolutionRects(levelNumbers = numbers) {
  return levelNumbers.map((number) => number.solutionRect);
}

function getLevelData() {
  return {
    rows,
    cols,
    numbers: numbers.map((number) => ({
      id: number.id,
      solutionId: number.solutionId,
      row: number.row,
      col: number.col,
      value: number.value,
      state: number.state,
      solutionRect: cloneRect(number.solutionRect),
    })),
    solutionRects: getSolutionRects().map(cloneRect),
  };
}

function calculateStates(testRings, levelNumbers = numbers) {
  let completed = 0;
  const states = new Map();

  for (const number of levelNumbers) {
    const ring = testRings.find((item) => contains(item.rect, number));
    let state = "neutral";

    if (ring) {
      const inside = levelNumbers.filter((item) => contains(ring.rect, item));
      if (inside.length > 1) {
        state = "bad";
      } else if (ring.area === number.value) {
        state = "good";
      }
    }

    states.set(number.id, state);
    if (state === "good") completed += 1;
  }

  return {
    completed,
    allGood: completed === levelNumbers.length && levelNumbers.length > 0,
    states,
  };
}

function runLevelDiagnostics(levelNumbers = numbers) {
  const solutionRects = getSolutionRects(levelNumbers);
  const totalCells = rows * cols;
  const issues = [];
  const coveredBy = new Map();
  let totalArea = 0;
  let valueSum = 0;

  if (!levelNumbers.length) issues.push("没有生成任何数字。");
  if (solutionRects.length !== levelNumbers.length) {
    issues.push(`solutionRect 数量 ${solutionRects.length} 与数字数量 ${levelNumbers.length} 不一致。`);
  }

  for (let i = 0; i < solutionRects.length; i += 1) {
    const rect = solutionRects[i];
    const owner = levelNumbers[i];

    if (!rect) {
      issues.push(`数字 ${owner?.id || i} 缺少 solutionRect。`);
      continue;
    }

    const area = rectArea(rect);
    totalArea += area;
    if (area <= 0) issues.push(`solutionRect ${i} 面积为 ${area}。`);
    if (rect.left < 0 || rect.top < 0 || rect.right >= cols || rect.bottom >= rows) {
      issues.push(`solutionRect ${i} 超出地图边界。`);
    }

    if (owner) {
      valueSum += owner.value;
      if (!contains(rect, owner)) issues.push(`数字 ${owner.id} 没有落在自己的 solutionRect 内。`);
      if (owner.value !== area) issues.push(`数字 ${owner.id} 的值 ${owner.value} 与面积 ${area} 不一致。`);
    }

    const numbersInside = levelNumbers.filter((number) => contains(rect, number));
    if (numbersInside.length === 0) issues.push(`solutionRect ${i} 内没有数字。`);
    if (numbersInside.length > 1) {
      issues.push(`solutionRect ${i} 内有多个数字：${numbersInside.map((number) => number.value).join(", ")}。`);
    }

    for (let row = rect.top; row <= rect.bottom; row += 1) {
      for (let col = rect.left; col <= rect.right; col += 1) {
        const key = `${row},${col}`;
        if (coveredBy.has(key)) {
          issues.push(`格子 ${key} 被多个 solutionRect 覆盖。`);
        } else {
          coveredBy.set(key, i);
        }
      }
    }

    for (let j = i + 1; j < solutionRects.length; j += 1) {
      if (solutionRects[j] && intersects(rect, solutionRects[j])) {
        issues.push(`solutionRect ${i} 与 ${j} 重叠。`);
      }
    }
  }

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!coveredBy.has(`${row},${col}`)) issues.push(`格子 ${row},${col} 未被任何 solutionRect 覆盖。`);
    }
  }

  if (totalArea !== totalCells) issues.push(`solutionRect 总面积 ${totalArea} 不等于地图面积 ${totalCells}。`);
  if (valueSum !== totalCells) issues.push(`数字总和 ${valueSum} 不等于地图面积 ${totalCells}。`);

  return {
    ok: issues.length === 0,
    issues,
    totalArea,
    valueSum,
    coveredCells: coveredBy.size,
  };
}

function validateLevel(levelNumbers = numbers) {
  const diagnostics = runLevelDiagnostics(levelNumbers);
  const errors = [...diagnostics.issues];
  const solutionRects = getSolutionRects(levelNumbers);

  if (!diagnostics.ok) {
    return { ok: false, errors, diagnostics, solutionResult: null };
  }

  const solutionRings = solutionRects.map((rect, index) => ({
    id: `solution-${index}`,
    rect,
    area: rectArea(rect),
    color: COLORS[index % COLORS.length],
  }));
  const solutionResult = calculateStates(solutionRings, levelNumbers);
  if (!solutionResult.allGood) {
    errors.push("按 solutionRect 作为玩家圈判定时，没有全部变绿。");
  }

  return {
    ok: errors.length === 0,
    errors,
    diagnostics,
    solutionResult,
  };
}

function computeLeakPenalty(levelNumbers) {
  let adjacentPairs = 0;
  let highLeakPairs = 0;
  let totalPenalty = 0;

  for (let i = 0; i < levelNumbers.length; i++) {
    for (let j = i + 1; j < levelNumbers.length; j++) {
      if (!isAdjacent(levelNumbers[i].solutionRect, levelNumbers[j].solutionRect)) continue;
      adjacentPairs++;
      const diff = Math.abs(levelNumbers[i].value - levelNumbers[j].value);
      if (diff >= 5) {
        highLeakPairs++;
        totalPenalty += Math.min(diff, 10) * 0.5;
      }
    }
  }

  return { adjacentPairs, highLeakPairs, totalLeakPenalty: totalPenalty };
}

function evaluateLevelQuality(levelNumbers = numbers) {
  const values = levelNumbers.map((number) => number.value);
  const structuralValues = values.filter((value) => value > 1);
  const scoringValues = structuralValues.length ? structuralValues : values;
  const structuralLevelNumbers = levelNumbers.filter((number) => number.value > 1);
  const scoringLevelNumbers = structuralLevelNumbers.length ? structuralLevelNumbers : levelNumbers;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
  const standardDeviation = Math.sqrt(variance);
  const structuralAverage = structuralValues.reduce((sum, value) => sum + value, 0) / Math.max(1, structuralValues.length);
  const structuralVariance = structuralValues.reduce((sum, value) => sum + (value - structuralAverage) ** 2, 0) / Math.max(1, structuralValues.length);
  const structuralStandardDeviation = Math.sqrt(structuralVariance);
  const hardMax = getHardMaxArea();
  const targetCount = levelNumbers.targetRegionCount || getTargetRegionCount();
  const shapeOptions = scoringLevelNumbers.map((number) => countShapeOptions(number.value));
  const averageShapeOptions = shapeOptions.reduce((sum, count) => sum + count, 0) / shapeOptions.length;
  const averageDistance = getAverageNumberDistance(levelNumbers);
  const largeSmallAdjacency = countLargeSmallAdjacency(levelNumbers);
  const simpleRectCount = levelNumbers.filter((number) => isTooObviousRect(number.solutionRect)).length;
  const squareCount = levelNumbers.filter((number) => rectWidth(number.solutionRect) === rectHeight(number.solutionRect)).length;
  const evenSmallCount = values.filter((value) => value === 2 || value === 4 || value === 6).length;
  const oneCount = values.filter((value) => value === 1).length;
  const twoCount = values.filter((value) => value === 2).length;
  const cornerSmallCount = levelNumbers.filter((number) => number.value <= 2 && isCornerishRect(number.solutionRect)).length;
  const fragmentScore = getFragmentScore(levelNumbers);
  const structure = analyzeRegionStructure(scoringLevelNumbers);
  const uniqueValues = new Set(scoringValues).size;
  const leak = computeLeakPenalty(levelNumbers);
  const reasons = [];
  let difficultyScore = 45;

  if (max > hardMax) {
    difficultyScore -= 80;
    reasons.push(`最大数字 ${max} 超过硬限制 ${hardMax}。`);
  } else if (max >= 8 && max <= hardMax) {
    difficultyScore += 12;
    reasons.push("存在中大数字，形状选择更多。");
  }

  if (rows === 8 && cols === 8) {
    if (levelNumbers.length >= 8 && levelNumbers.length <= 11) {
      difficultyScore += 16;
      reasons.push("8x8 数字数量处于 8~11 的目标范围。");
    } else {
      difficultyScore -= Math.abs(levelNumbers.length - 10) * 8;
      reasons.push(`8x8 数字数量 ${levelNumbers.length} 偏离目标范围。`);
    }
  } else if (Math.abs(levelNumbers.length - targetCount) <= 2) {
    difficultyScore += 8;
  }

  if (averageShapeOptions >= 3) {
    difficultyScore += 16;
    reasons.push("多个数字存在多种可选矩形形状。");
  } else if (averageShapeOptions < 2) {
    difficultyScore -= 16;
    reasons.push("多数数字形状过于唯一。");
  }

  if (largeSmallAdjacency >= 2) {
    difficultyScore += 12;
    reasons.push("大数字与小数字相邻，产生局部约束。");
  }

  if (averageDistance <= Math.max(rows, cols) * 0.45) {
    difficultyScore += 10;
    reasons.push("数字距离较近，区域之间会互相限制。");
  } else if (averageDistance > Math.max(rows, cols) * 0.65) {
    difficultyScore -= 10;
    reasons.push("数字过于均匀铺开，约束较弱。");
  }

  if (structuralStandardDeviation >= 2.6 && uniqueValues >= Math.ceil(scoringValues.length * 0.55)) {
    difficultyScore += 12;
    reasons.push("数字大小有层次，不是均匀铺满。");
  }

  if (simpleRectCount > 0) {
    difficultyScore -= simpleRectCount * 8;
    reasons.push(`存在 ${simpleRectCount} 个 1x2、2x2 或 2x3 的一眼矩形。`);
  }

  if (oneCount > 0) {
    difficultyScore -= oneCount;
    reasons.push(`出现 ${oneCount} 个面积 1，作为小数字轻微扣分。`);
  }

  if (twoCount > 1) {
    difficultyScore -= (twoCount - 1) * 4;
    reasons.push(`面积 2 出现偏多。`);
  }

  if (cornerSmallCount > 0) {
    difficultyScore -= cornerSmallCount * 5;
    reasons.push(`有 ${cornerSmallCount} 个小区域贴近角落，像切分残余。`);
  }

  if (fragmentScore > 0) {
    difficultyScore -= fragmentScore;
    reasons.push("小区域与大区域比例反差略像残余碎片。");
  }

  if (structure.orientationMix >= 0.35) {
    difficultyScore += 12;
    reasons.push("横向和纵向区域混合，边界不易一眼看出。");
  } else {
    difficultyScore -= 24;
    reasons.push("区域方向过于一致，容易像整齐条带。");
  }

  if (structure.aspectVariety >= Math.ceil(scoringLevelNumbers.length * 0.55)) {
    difficultyScore += 10;
    reasons.push("宽高比例较多样。");
  } else {
    difficultyScore -= 10;
    reasons.push("宽高比例重复偏多。");
  }

  if (structure.stripRatio > 0.35) {
    difficultyScore -= Math.round((structure.stripRatio - 0.35) * 70);
    if (structure.stripRatio > 0.6) difficultyScore -= 12;
    reasons.push("长条区域比例过高。");
  }

  if (structure.repeatedWidthPenalty > 0 || structure.repeatedHeightPenalty > 0) {
    const repeatPenalty = structure.repeatedWidthPenalty + structure.repeatedHeightPenalty;
    difficultyScore -= repeatPenalty;
    reasons.push("多个区域宽度或高度重复，答案边界偏规整。");
  }

  if (structure.competitionScore >= 4) {
    difficultyScore += 10;
    reasons.push("大小区域交错，存在空间竞争。");
  }

  if (leak.totalLeakPenalty > 0) {
    difficultyScore = Math.max(0, difficultyScore - leak.totalLeakPenalty);
    reasons.push(`相邻泄题 ${leak.highLeakPairs}/${leak.adjacentPairs} 对，扣 ${leak.totalLeakPenalty.toFixed(1)} 分`);
  }

  if (squareCount > levelNumbers.length * 0.25) {
    difficultyScore -= 12;
    reasons.push("正方形答案区域偏多。");
  }

  if (evenSmallCount > levelNumbers.length * 0.45) {
    difficultyScore -= 14;
    reasons.push("2、4、6 这类简单偶数过多。");
  }

  if (uniqueValues <= Math.ceil(scoringValues.length * 0.45)) {
    difficultyScore -= 26;
    reasons.push("重复数字太多，谜题趋于机械。");
  } else if (uniqueValues >= Math.ceil(scoringValues.length * 0.65)) {
    difficultyScore += 8;
    reasons.push("数字种类较丰富。");
  }

  const selectionScore = Math.round(difficultyScore);
  difficultyScore = Math.max(0, Math.min(100, selectionScore));
  return {
    ok: difficultyScore >= getQualityOkThreshold() && max <= hardMax,
    score: difficultyScore,
    difficultyScore,
    selectionScore,
    max,
    min,
    average,
    standardDeviation,
    structuralStandardDeviation,
    averageShapeOptions,
    averageDistance,
    largeSmallAdjacency,
    orientationMix: structure.orientationMix,
    aspectVariety: structure.aspectVariety,
    stripRatio: structure.stripRatio,
    competitionScore: structure.competitionScore,
    simpleRectCount,
    squareCount,
    oneCount,
    twoCount,
    cornerSmallCount,
    fragmentScore,
    uniqueValues,
    adjacentPairs: leak.adjacentPairs,
    highLeakPairs: leak.highLeakPairs,
    leakPenalty: leak.totalLeakPenalty,
    reasons,
  };
}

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

  // Three-phase reasoning loop:
  // Phase 1: Cell coverage — cells coverable by only 1 number
  // Phase 2: Area matching — viable area == number value
  // Phase 3: Intersection — candidates' common cells force others' elimination
  let anyPhaseChanged = true;
  while (anyPhaseChanged && constrained.size < n) {
    anyPhaseChanged = false;

    // ---- Phase 1: Cell coverage ----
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

    // ---- Phase 2: Area matching ----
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

    // ---- Phase 3: Intersection propagation ----
    for (let i = 0; i < n; i++) {
      if (constrained.has(i)) continue;
      const rects = cands[i];
      if (rects.length <= 1) continue;

      // Compute intersection of all candidate rectangles
      let iLeft = -Infinity, iTop = -Infinity, iRight = Infinity, iBottom = Infinity;
      for (const rect of rects) {
        iLeft = Math.max(iLeft, rect.left);
        iTop = Math.max(iTop, rect.top);
        iRight = Math.min(iRight, rect.right);
        iBottom = Math.min(iBottom, rect.bottom);
      }

      if (iLeft > iRight || iTop > iBottom) continue; // no common intersection

      // These cells MUST belong to number i.
      // Remove other numbers' candidates that cover any of these cells.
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

    // ---- Phase 4: Branch testing ----
    // When deterministic phases stall, find the most-constrained number
    // and test each of its remaining candidates via quick propagation.
    if (!anyPhaseChanged && constrained.size < n) {
      let bestIdx = -1, bestCount = Infinity;
      for (let i = 0; i < n; i++) {
        if (constrained.has(i)) continue;
        if (cands[i].length >= 2 && cands[i].length < bestCount) {
          bestCount = cands[i].length;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        const testRects = cands[bestIdx];
        const viableRects = [];

        for (const testRect of testRects) {
          const tc = cands.map((c) => [...c]);
          const tcon = new Set(constrained);
          tc[bestIdx] = [testRect];
          tcon.add(bestIdx);

          // Quick propagation (Phase 1 only)
          let cont = false, changed = true;
          while (changed && !cont && tcon.size < n) {
            changed = false;
            for (let r = 0; r < gridRows && !cont; r++) {
              for (let c = 0; c < gridCols && !cont; c++) {
                let cov = -1, cnt = 0;
                for (let i = 0; i < n; i++) {
                  if (tcon.has(i)) continue;
                  if (tc[i].some((rx) => c >= rx.left && c <= rx.right && r >= rx.top && r <= rx.bottom)) {
                    cnt++; cov = i; if (cnt > 1) break;
                  }
                }
                if (cnt === 1 && !tcon.has(cov)) {
                  const b4 = tc[cov].length;
                  tc[cov] = tc[cov].filter((rx) => c >= rx.left && c <= rx.right && r >= rx.top && r <= rx.bottom);
                  if (tc[cov].length === 0) { cont = true; break; }
                  if (tc[cov].length < b4) { tcon.add(cov); changed = true; }
                }
              }
            }
          }
          if (!cont) viableRects.push(testRect);
        }

        const nv = viableRects.length;
        if (nv < testRects.length) {
          cands[bestIdx] = viableRects;
          anyPhaseChanged = true;
          if (nv === 0) return { depth, constrainedCount: constrained.size, valid: false };
          if (nv === 1) constrained.add(bestIdx);
        }
      }
    }

    if (anyPhaseChanged) depth++;
  }

  return {
    depth,
    constrainedCount: constrained.size,
    allConstrained: constrained.size === n,
    valid: true,
  };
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

function computeStripeMetrics(levelNumbers) {
  let stripCount = 0;
  let hCount = 0;
  let vCount = 0;
  let fullSpanCount = 0;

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

function computePatternDiversity(levelNumbers) {
  const n = levelNumbers.length;

  // 1. Value repetition
  const values = levelNumbers.map((x) => x.value);
  const valFreq = new Map();
  for (const v of values) valFreq.set(v, (valFreq.get(v) || 0) + 1);
  const maxValFreq = Math.max(...valFreq.values());
  const modeFreq = maxValFreq / n; // high = one value dominates

  // 2. Unique value ratio
  const uniqueVals = valFreq.size;
  const valueDiversity = uniqueVals / n; // 1 = all different, low = many repeats

  // 3. Shape repetition (solution rect w×h)
  const shapes = levelNumbers.map((x) => `${rectWidth(x.solutionRect)}x${rectHeight(x.solutionRect)}`);
  const shapeFreq = new Map();
  for (const s of shapes) shapeFreq.set(s, (shapeFreq.get(s) || 0) + 1);
  const maxShapeFreq = Math.max(...shapeFreq.values());
  const uniqueShapes = shapeFreq.size;
  const shapeDiversity = uniqueShapes / n;

  // 4. Row/col clustering
  const rowMap = new Map(), colMap = new Map();
  for (const x of levelNumbers) {
    rowMap.set(x.row, (rowMap.get(x.row) || 0) + 1);
    colMap.set(x.col, (colMap.get(x.col) || 0) + 1);
  }
  const maxInRow = Math.max(0, ...rowMap.values());
  const maxInCol = Math.max(0, ...colMap.values());
  const rowClusterRatio = maxInRow / n;
  const colClusterRatio = maxInCol / n;

  // 5. Value adjacency repetition: same value appearing in adjacent solution rects
  let sameValueAdjacent = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (levelNumbers[i].value !== levelNumbers[j].value) continue;
      if (isAdjacent(levelNumbers[i].solutionRect, levelNumbers[j].solutionRect)) {
        sameValueAdjacent++;
      }
    }
  }

  return {
    valueDiversity,
    shapeDiversity,
    maxValFreq,
    maxShapeFreq,
    rowClusterRatio,
    colClusterRatio,
    sameValueAdjacent,
  };
}

const rectCache = new Map();

function getCachedRects(value, row, col, gRows, gCols) {
  const key = `${value},${row},${col},${gRows},${gCols}`;
  let r = rectCache.get(key);
  if (!r) {
    r = getPossibleRects(value, row, col, gRows, gCols);
    rectCache.set(key, r);
  }
  return r;
}

/**
 * Pre-search constraint propagation: narrow candidates using cell coverage,
 * area matching, and intersection reasoning. Returns narrowed candidates,
 * or null if any number becomes impossible.
 */
function narrowCandidates(cands, levelNumbers, gridRows, gridCols) {
  const n = cands.length;
  const constrained = new Set();
  let anyPhaseChanged = true;

  while (anyPhaseChanged && constrained.size < n) {
    anyPhaseChanged = false;

    // Phase 1: Cell coverage — cells coverable by only 1 number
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
          if (cands[idx].length === 0) return null;
          if (cands[idx].length < before) {
            constrained.add(idx);
            anyPhaseChanged = true;
          }
        }
      }
    }

    // Phase 2: Area matching — if viable cells == number value, constrain
    for (let i = 0; i < n; i++) {
      if (constrained.has(i)) continue;
      const remaining = cands[i];
      if (remaining.length === 0) return null;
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
        if (cands[j].length === 0) return null;
        if (cands[j].length < before) {
          anyPhaseChanged = true;
        }
      }
    }
  }

  return cands;
}

function countSolutions(levelNumbers, gridRows, gridCols, opts = {}) {
  const maxSolutions = opts.maxSolutions || 2;
  const nodeLimit = opts.nodeLimit || 1e8;
  const timeLimitMs = opts.timeLimitMs || 0;
  const stats = opts.stats || null;

  const startTime = performance.now();
  let nodes = 0;
  let solutions = 0;
  let stoppedBy = null;

  // Build pre-computed candidates with cell masks
  let cands = levelNumbers.map((n) =>
    getCachedRects(n.value, n.row, n.col, gridRows, gridCols)
  );
  if (cands.some((c) => c.length === 0)) {
    if (stats) stats.solverCalls++;
    return { solutions: 0, exact: true, reason: "no_candidates" };
  }

  // Pre-search constraint propagation to narrow candidates
  cands = narrowCandidates(cands, levelNumbers, gridRows, gridCols);
  if (!cands) {
    if (stats) stats.solverCalls++;
    return { solutions: 0, exact: true, reason: "propagation_eliminated" };
  }
  if (cands.every((c) => c.length === 1)) {
    // Unique solution deterministically determined
    if (stats) stats.solverCalls++;
    return { solutions: 1, exact: true, reason: "propagation_unique" };
  }

  // Pre-compute cell indices for each candidate rect
  const rectMasks = cands.map((rects) =>
    rects.map((r) => {
      const cells = [];
      for (let row = r.top; row <= r.bottom; row++)
        for (let col = r.left; col <= r.right; col++)
          cells.push(row * gridCols + col);
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, cells };
    })
  );

  // Order by fewest candidates first
  const order = levelNumbers.map((_, i) => i).sort((a, b) => rectMasks[a].length - rectMasks[b].length);
  const totalCells = gridRows * gridCols;

  // Uint8Array bitmask grid: 0=free, 1..n=occupied by number
  const grid = new Uint8Array(totalCells);

  function backtrack(idx) {
    if (stoppedBy) return;
    if (solutions >= maxSolutions) { stoppedBy = "max_solutions"; return; }

    // Node & time limits
    nodes++;
    if (nodes >= nodeLimit) { stoppedBy = "node_limit"; return; }
    if (timeLimitMs > 0 && (nodes & 127) === 0) { // check every 128 nodes
      if (performance.now() - startTime > timeLimitMs) { stoppedBy = "timeout"; return; }
    }

    if (idx === order.length) {
      solutions++;
      return;
    }

    const ni = order[idx];
    for (const r of rectMasks[ni]) {
      // Check conflict
      let conflict = false;
      for (let k = 0; k < r.cells.length && !conflict; k++) {
        if (grid[r.cells[k]] !== 0) conflict = true;
      }
      if (conflict) continue;

      // Fill
      for (let k = 0; k < r.cells.length; k++) grid[r.cells[k]] = ni + 1;

      backtrack(idx + 1);

      // Unfill
      for (let k = 0; k < r.cells.length; k++) grid[r.cells[k]] = 0;

      if (stoppedBy) return;
    }
  }

  backtrack(0);

  if (stats) {
    stats.solverCalls++;
    if (stoppedBy === "timeout") stats.solverTimeouts++;
    if (stoppedBy === "node_limit") stats.solverNodeLimitHits++;
    stats.totalSolverNodes += nodes;
    stats.solverCallCount++;
    stats.avgSolverMs = stats.solverCallCount > 0
      ? (stats.totalSolverMs + (performance.now() - startTime)) / stats.solverCallCount
      : 0;
    stats.totalSolverMs += performance.now() - startTime;
  }

  return {
    solutions,
    exact: stoppedBy === null,
    reason: stoppedBy || "completed",
  };
}

function evaluateHardQuality(levelNumbers) {
  const pd = computePatternDiversity(levelNumbers);
  const n = levelNumbers.length;

  // --- Gate 1: Pattern diversity ---
  // Reject levels where patterns make the puzzle trivially obvious

  // Value repetition: if >55% of numbers have the same value, reject
  if (pd.maxValFreq / n > 0.55 && n >= 5) {
    return { ok: false, totalScore: 0, reasons: [`值重复过多: ${pd.maxValFreq}/${n}`] };
  }
  // Shape repetition: if >50% have the same shape, reject
  if (pd.maxShapeFreq / n > 0.50 && n >= 6) {
    return { ok: false, totalScore: 0, reasons: [`形状重复过多: ${pd.maxShapeFreq}/${n}`] };
  }
  // Row clustering: if >50% of numbers in same row, reject
  if (pd.rowClusterRatio > 0.50) {
    return { ok: false, totalScore: 0, reasons: [`行聚集过高: ${(pd.rowClusterRatio * 100).toFixed(0)}%`] };
  }
  // Col clustering: if >50% in same column, reject
  if (pd.colClusterRatio > 0.50) {
    return { ok: false, totalScore: 0, reasons: [`列聚集过高: ${(pd.colClusterRatio * 100).toFixed(0)}%`] };
  }
  // Same value adjacent pairs: too many creates visible blocks
  if (pd.sameValueAdjacent >= 6) {
    return { ok: false, totalScore: 0, reasons: [`同值相邻过多: ${pd.sameValueAdjacent}对`] };
  }

  // --- Gate 2: Striping ---
  const sm = computeStripeMetrics(levelNumbers);
  if (sm.stripeDensity > 0.45) {
    return { ok: false, totalScore: 0, reasons: [`长条比例 ${sm.stripeDensity.toFixed(2)} 过高`] };
  }
  if (sm.orientUniformity > 0.85 && n >= 5) {
    return { ok: false, totalScore: 0, reasons: [`方向过于统一 ${sm.orientUniformity.toFixed(2)}`] };
  }

  // --- Gate 3: Simple rects ---
  const simpleRects = levelNumbers.filter((x) => isTooObviousRect(x.solutionRect)).length;
  if (simpleRects > 1) {
    return { ok: false, totalScore: 0, reasons: [`简单矩形 ${simpleRects} 个`] };
  }

  // --- Scoring ---
  const ld = computeCellDepth(levelNumbers, rows, cols);
  const avgCand = computeAverageCandidateCount(levelNumbers, rows, cols);
  const compCount = computeCellCompetition(levelNumbers, rows, cols);
  const structure = analyzeRegionStructure(levelNumbers);
  const orientMix = structure.orientationMix;
  const values = levelNumbers.map((x) => x.value);
  const uniqueVals = new Set(values).size;
  const vAvg = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - vAvg) ** 2, 0) / values.length;
  const stdDev = Math.sqrt(variance);

  let totalScore = 0;
  // Pattern diversity (high weight)
  totalScore += pd.valueDiversity * 200;
  totalScore += pd.shapeDiversity * 150;
  totalScore += (1 - Math.min(pd.sameValueAdjacent, 5) / 5) * 100;
  totalScore += orientMix * 120;
  // CellDepth (secondary)
  totalScore += (ld.valid ? ld.depth : 0) * 150;
  // Competition (tertiary)
  totalScore += Math.min(compCount / Math.max(1, rows * cols) * 100, 60);
  // Penalties
  totalScore -= sm.stripeDensity * 200;
  totalScore -= sm.fullSpanRatio * 200;
  totalScore -= (1 - uniqueVals / n) * 200;
  // Leak penalty
  const leak = computeLeakPenalty(levelNumbers);
  totalScore = Math.max(0, totalScore - leak.totalLeakPenalty * 2);

  const pass = ld.valid && ld.depth >= 1 && simpleRects <= 1;
  const ok = pass && totalScore >= 300;

  return {
    ok,
    totalScore: Math.round(totalScore),
    logicDepth: ld.depth,
    avgCandidates: avgCand,
    competitionCount: compCount,
    orientationMix: orientMix,
    simpleRectCount: simpleRects,
    uniqueValues: uniqueVals,
    valueDiversity: pd.valueDiversity,
    shapeDiversity: pd.shapeDiversity,
    sameValueAdjacent: pd.sameValueAdjacent,
    maxValFreq: pd.maxValFreq,
    maxShapeFreq: pd.maxShapeFreq,
    stripeDensity: sm.stripeDensity,
    standardDeviation: stdDev,
    adjacentPairs: leak.adjacentPairs,
    highLeakPairs: leak.highLeakPairs,
    leakPenalty: leak.totalLeakPenalty,
    reasons: [
      `值多样性: ${pd.valueDiversity.toFixed(2)}`,
      `形状多样性: ${pd.shapeDiversity.toFixed(2)}`,
      `同值相邻: ${pd.sameValueAdjacent}`,
      `长条密度: ${sm.stripeDensity.toFixed(2)}`,
      `方向混合: ${orientMix.toFixed(2)}`,
      `CellDepth: ${ld.depth}`,
      `泄题 ${leak.highLeakPairs}/${leak.adjacentPairs} 扣${leak.totalLeakPenalty.toFixed(1)}`,
    ],
  };
}

function getFragmentScore(levelNumbers) {
  let score = 0;

  for (const number of levelNumbers) {
    if (number.value > 2) continue;
    const neighbors = levelNumbers.filter((other) => other !== number && isAdjacent(number.solutionRect, other.solutionRect));
    if (neighbors.some((other) => other.value >= 8)) score += 4;
    if (neighbors.length <= 1) score += 2;
  }

  return score;
}

function analyzeRegionStructure(levelNumbers) {
  let horizontal = 0;
  let vertical = 0;
  let stripCount = 0;
  let competitionScore = 0;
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
  const repeatedWidthPenalty = getRepeatPenalty(widths);
  const repeatedHeightPenalty = getRepeatPenalty(heights);

  return {
    orientationMix,
    aspectVariety: aspectKeys.size,
    stripRatio: stripCount / Math.max(1, levelNumbers.length),
    repeatedWidthPenalty,
    repeatedHeightPenalty,
    competitionScore,
  };
}

function getRepeatPenalty(counts) {
  let penalty = 0;
  for (const count of counts.values()) {
    if (count >= 4) penalty += (count - 3) * 5;
    else if (count === 3) penalty += 3;
  }
  return penalty;
}

function countShapeOptions(area) {
  let count = 0;
  for (let width = 1; width <= cols; width += 1) {
    if (area % width !== 0) continue;
    const height = area / width;
    if (height <= rows) count += 1;
  }
  return count;
}

function getAverageNumberDistance(levelNumbers) {
  if (levelNumbers.length < 2) return 0;
  let total = 0;
  let pairs = 0;

  for (let i = 0; i < levelNumbers.length; i += 1) {
    for (let j = i + 1; j < levelNumbers.length; j += 1) {
      total += Math.abs(levelNumbers[i].row - levelNumbers[j].row) + Math.abs(levelNumbers[i].col - levelNumbers[j].col);
      pairs += 1;
    }
  }

  return total / pairs;
}

function countLargeSmallAdjacency(levelNumbers) {
  let count = 0;
  for (let i = 0; i < levelNumbers.length; i += 1) {
    for (let j = i + 1; j < levelNumbers.length; j += 1) {
      if (!isAdjacent(levelNumbers[i].solutionRect, levelNumbers[j].solutionRect)) continue;
      const high = Math.max(levelNumbers[i].value, levelNumbers[j].value);
      const low = Math.min(levelNumbers[i].value, levelNumbers[j].value);
      if (high >= 8 && low >= 2 && low <= 5) count += 1;
    }
  }
  return count;
}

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

function buildGrid() {
  gridEl.innerHTML = "";
  cells = [];
  boardEl.style.setProperty("--cols", cols);
  boardEl.style.setProperty("--rows", rows);

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.row = row;
      cell.dataset.col = col;
      cell.dataset.colLast = String(col === cols - 1);
      cell.dataset.rowLast = String(row === rows - 1);

      const number = numbers.find((item) => item.row === row && item.col === col);
      if (number) {
        const badge = document.createElement("span");
        badge.className = "number";
        badge.textContent = number.value;
        badge.dataset.numberId = number.id;
        badge.title = `答案面积 ${number.value}`;
        badge.addEventListener("click", (event) => {
          event.stopPropagation();
          selectedSolutionId = number.id;
          answerVisible = true;
          renderAnswers();
          updateAnswerHighlight();
        });
        cell.appendChild(badge);
      }

      gridEl.appendChild(cell);
      cells.push(cell);
    }
  }
}

function clearPendingStart() {
  if (pendingStart) {
    const el = getCellEl(pendingStart);
    if (el) el.classList.remove("pending");
  }
  pendingStart = null;
}

function getCellEl(point) {
  return cells[point.row * cols + point.col];
}

function pointFromEvent(event) {
  const rect = boardEl.getBoundingClientRect();
  const x = Math.max(0, Math.min(rect.width - 1, event.clientX - rect.left));
  const y = Math.max(0, Math.min(rect.height - 1, event.clientY - rect.top));
  return {
    col: Math.floor((x / rect.width) * cols),
    row: Math.floor((y / rect.height) * rows),
  };
}

function drawPreview(a, b) {
  previewLayer.innerHTML = "";
  if (!a || !b) return;
  const rect = normalizeRect(a, b);
  const preview = document.createElement("div");
  preview.className = "preview-ring";
  styleRect(preview, rect);
  previewLayer.appendChild(preview);
}

function chooseColor(rect, currentRings) {
  const blocked = new Set(
    currentRings
      .filter((ring) => isAdjacent(rect, ring.rect))
      .map((ring) => ring.color)
  );
  const start = randInt(0, COLORS.length - 1);
  for (let i = 0; i < COLORS.length; i++) {
    const color = COLORS[(start + i) % COLORS.length];
    if (!blocked.has(color)) return color;
  }
  return COLORS[randInt(0, COLORS.length - 1)];
}

function addRing(a, b) {
  const rect = normalizeRect(a, b);
  const removed = rings.filter((ring) => intersects(rect, ring.rect));
  const survivors = rings.filter((ring) => !intersects(rect, ring.rect));
  const color = chooseColor(rect, survivors);
  const ring = { id: nextRingId, rect, color, area: rectArea(rect) };
  nextRingId += 1;

  rings = [...survivors, ring];
  renderRings(removed.map((item) => item.id));
  audioCall("drawSound");
  if (removed.length > 0) audioCall("deleteSound");
  clearPendingStart();
  updateStates();
  // Debug assert: rings should never overlap after addRing
  if (rings.length > 1) {
    for (let i = 0; i < rings.length; i++)
      for (let j = i + 1; j < rings.length; j++)
        if (intersects(rings[i].rect, rings[j].rect))
          console.error("BUG: overlapping rings detected", rings[i], rings[j]);
  }
}

function renderRings(destroyingIds = []) {
  for (const old of ringsLayer.querySelectorAll(".ring")) {
    const id = Number(old.dataset.id);
    if (destroyingIds.includes(id)) {
      old.classList.add("destroying");
      old.addEventListener("animationend", () => old.remove(), { once: true });
    } else if (!rings.some((ring) => ring.id === id)) {
      if (old.classList.contains("destroying")) continue;
      old.remove();
    }
  }

  for (const ring of rings) {
    if (ringsLayer.querySelector(`[data-id="${ring.id}"]`)) continue;
    const el = document.createElement("div");
    el.className = "ring";
    el.dataset.id = ring.id;
    el.style.setProperty("--ring-color", ring.color);
    styleRect(el, ring.rect);
    ringsLayer.appendChild(el);
  }
}

function renderAnswers() {
  answerLayer.innerHTML = "";
  answerButton.setAttribute("aria-pressed", String(answerVisible));
  answerButton.textContent = answerVisible ? "隐藏答案" : "显示答案";

  if (!answerVisible) return;

  for (const number of numbers) {
    const el = document.createElement("div");
    el.className = "answer-ring";
    el.dataset.numberId = number.id;
    styleRect(el, number.solutionRect);

    answerLayer.appendChild(el);
  }

  updateAnswerHighlight();
}

function toggleAnswers() {
  answerVisible = !answerVisible;
  if (!answerVisible) {
    hoveredSolutionId = null;
    selectedSolutionId = null;
  }
  renderAnswers();
}

function getActiveHighlightId() {
  return selectedSolutionId || hoveredSolutionId;
}

function updateAnswerHighlight() {
  const activeId = getActiveHighlightId();

  for (const ring of answerLayer.querySelectorAll(".answer-ring")) {
    ring.classList.toggle("highlighted", ring.dataset.numberId === activeId);
  }

  for (const badge of gridEl.querySelectorAll(".number")) {
    badge.classList.toggle("debug-highlight", badge.dataset.numberId === activeId);
  }
}

function updateHoverHighlight(point) {
  if (!answerVisible || selectedSolutionId) return;
  const number = numbers.find((item) => contains(item.solutionRect, point));
  const nextId = number?.id || null;
  if (hoveredSolutionId === nextId) return;
  hoveredSolutionId = nextId;
  updateAnswerHighlight();
}

function clearHoverHighlight() {
  if (!hoveredSolutionId || selectedSolutionId) return;
  hoveredSolutionId = null;
  updateAnswerHighlight();
}

function rateLevel(numbers) {
  // Unified scoring using original game params (hardMax=19, target 8-11 for 8×8)
  const saved = difficultyLevel;
  difficultyLevel = "easy"; // easy = original game params
  const q = evaluateLevelQuality(numbers);
  difficultyLevel = saved;
  return Math.min(100, Math.max(1, Math.round(q.difficultyScore)));
}

function loadLevelFromNumbers(newNumbers) {
  numbers = newNumbers;
  rings = [];
  nextRingId = 1;
  nextNumberId = 1;
  won = false;
  answerVisible = false;
  hoveredSolutionId = null;
  selectedSolutionId = null;
  activePointer = null;
  movedDuringPointer = false;
  levelError.hidden = true;
  winOverlay.hidden = true;
  ringsLayer.innerHTML = "";
  answerLayer.innerHTML = "";
  previewLayer.innerHTML = "";
  clearPendingStart();
  lastValidation = validateLevel();
  lastDiagnostics = lastValidation.diagnostics;
  lastQuality = difficultyLevel === "hard" ? evaluateHardQuality(numbers) : evaluateLevelQuality();
  buildGrid();
  renderAnswers();
  updateStates();
  renderDebugPanel();
}

function findLevelByScore(targetScore) {
  if (searchingForScore) return;
  searchingForScore = true;
  searchScoreTarget = targetScore;
  renderDebugPanel();

  const BATCH = 100;
  const MAX_BATCHES = 50;
  let batchCount = 0;
  let bestScore = Infinity;
  let bestNumbers = null;

  function tick() {
    if (!searchingForScore) return;
    for (let i = 0; i < BATCH; i++) {
      const cand = generateNumbers();
      const valid = validateLevel(cand);
      if (!valid.ok) continue;

      const score = rateLevel(cand);
      const diff = Math.abs(score - targetScore);

      if (diff < bestScore) {
        bestScore = diff;
        bestNumbers = cand;
        if (diff === 0) break;
      }
    }
    batchCount++;

    if (bestNumbers && (bestScore === 0 || batchCount >= MAX_BATCHES)) {
      searchingForScore = false;
      searchScoreTarget = 0;
      loadLevelFromNumbers(bestNumbers);
      return;
    }

    renderDebugPanel();
    setTimeout(tick, 5);
  }

  tick();
}

function renderDebugPanel() {
  if (!debugStats || !debugDiagnostics) return;

  const data = getLevelData();
  const diagnostics = lastDiagnostics || runLevelDiagnostics();
  const validation = lastValidation || validateLevel();
  const isHardQuality = lastQuality && lastQuality.logicDepth !== undefined;

  const quality = lastQuality || (numbers.length ? evaluateLevelQuality() : {
    ok: false,
    score: 0,
    difficultyScore: 0,
    selectionScore: 0,
    max: 0,
    min: 0,
    average: 0,
    standardDeviation: 0,
    structuralStandardDeviation: 0,
    averageShapeOptions: 0,
    averageDistance: 0,
    largeSmallAdjacency: 0,
    orientationMix: 0,
    aspectVariety: 0,
    stripRatio: 0,
    competitionScore: 0,
    simpleRectCount: 0,
    oneCount: 0,
    twoCount: 0,
    cornerSmallCount: 0,
    fragmentScore: 0,
    squareCount: 0,
    uniqueValues: 0,
    reasons: ["当前没有可显示的关卡数据。"],
  });

  const diffName = { easy: "简单", normal: "普通", hard: "困难" }[difficultyLevel] || difficultyLevel;

  let stdScore = 0;
  if (numbers.length) stdScore = rateLevel(numbers);

  let stats;
  if (isHardQuality) {
    stats = [
      ["难度", diffName],
      ["地图尺寸", `${data.cols} x ${data.rows}`],
      ["数字数量", data.numbers.length],
      ["总面积", diagnostics.totalArea],
      ["数字总和", diagnostics.valueSum],
      ["validateLevel", validation.ok ? "通过" : "失败"],
      ["LogicDepth", quality.logicDepth],
      ["困难总分", Math.round(quality.totalScore)],
      ["平均候选数", quality.avgCandidates.toFixed(1)],
      ["空间竞争", quality.competitionCount],
      ["方向混合", quality.orientationMix.toFixed(2)],
      ["简单矩形数", quality.simpleRectCount],
      ["数字种类", quality.uniqueValues],
      ["标准差", quality.standardDeviation.toFixed(2)],
    ];
  } else {
    stats = [
      ["难度", diffName],
      ["地图尺寸", `${data.cols} x ${data.rows}`],
      ["数字数量", data.numbers.length],
      ["solutionRect 数量", data.solutionRects.length],
      ["总面积", diagnostics.totalArea],
      ["数字总和", diagnostics.valueSum],
      ["validateLevel", validation.ok ? "通过" : "失败"],
      ["难度评分", `${stdScore} / 100`],
      ["最大 / 最小", `${quality.max} / ${quality.min}`],
      ["平均数字", quality.average.toFixed(2)],
      ["标准差", quality.standardDeviation.toFixed(2)],
      ["平均形状数", quality.averageShapeOptions.toFixed(2)],
      ["平均距离", quality.averageDistance.toFixed(2)],
      ["大小相邻约束", quality.largeSmallAdjacency],
      ["方向混合", quality.orientationMix.toFixed(2)],
      ["比例种类", quality.aspectVariety],
      ["长条比例", quality.stripRatio.toFixed(2)],
      ["空间竞争", quality.competitionScore],
      ["简单矩形数", quality.simpleRectCount],
    ];
  }

  if (genStats) {
    stats.push(["生成尝试", genStats.attempts]);
    stats.push(["有效关卡", genStats.validCount]);
    if (difficultyLevel !== "easy") stats.push(["唯一解通过", genStats.uniqueCount]);
    stats.push(["质量达标", genStats.qualityOkCount]);
    stats.push(["低质跳过", genStats.skippedByLowQuality]);
    if (genStats.solverCalls > 0) {
      stats.push(["求解器调用", genStats.solverCalls]);
      stats.push(["超时/超节点", `${genStats.solverTimeouts}/${genStats.solverNodeLimitHits}`]);
      stats.push(["求解平均", `${genStats.avgSolverMs.toFixed(1)}ms`]);
    }
    stats.push(["选定评分", genStats.selectedScore]);
    if (genStats.fallbackReason) stats.push(["回落原因", genStats.fallbackReason]);
  }

  debugStats.innerHTML = "";
  for (const [label, value] of stats) {
    const item = document.createElement("div");
    item.className = "debug-stat";

    if (label === "难度评分" && !isHardQuality) {
      const labelEl = document.createElement("span");
      labelEl.textContent = "难度评分";
      item.appendChild(labelEl);

      const valEl = document.createElement("strong");
      valEl.style.cursor = "pointer";
      valEl.title = "单击编辑目标难度（1-100），回车搜索";
      valEl.textContent = `${stdScore} / 100`;
      item.appendChild(valEl);

      valEl.addEventListener("click", () => {
        if (searchingForScore) return;
        const inp = document.createElement("input");
        inp.type = "text";
        inp.inputMode = "numeric";
        inp.value = String(stdScore);
        inp.style.cssText = `
          width:40px; border:none; background:transparent; padding:0; margin:0;
          font:inherit; font-weight:700; color:inherit; outline:none;
          display:inline-block; text-align:inherit;
        `;
        valEl.replaceWith(inp);
        inp.focus();
        inp.select();

        const restore = () => {
          if (inp.parentNode) inp.replaceWith(valEl);
        };
        const commit = () => {
          const t = parseInt(inp.value);
          if (t >= 1 && t <= 100 && !searchingForScore) {
            restore();
            findLevelByScore(t);
          } else {
            restore();
          }
        };
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") { e.preventDefault(); restore(); }
        });
        inp.addEventListener("blur", () => {
          // On blur, extract number from input
          const t = parseInt(inp.value);
          if (t >= 1 && t <= 100 && !searchingForScore) {
            restore();
            findLevelByScore(t);
          } else {
            restore();
          }
        });
        // Clamp to 1-100 on input
        inp.addEventListener("input", () => {
          inp.value = inp.value.replace(/[^0-9]/g, "");
          const v = parseInt(inp.value);
          if (v > 100) inp.value = "100";
          if (inp.value === "0") inp.value = "1";
        });
      });
    } else {
      item.innerHTML = `<span>${label}</span><strong>${value}</strong>`;
    }

    debugStats.appendChild(item);
  }

  debugDiagnostics.innerHTML = "";
  const messages = [
    ...(diagnostics.issues.length ? diagnostics.issues : ["结构诊断通过。"]),
    ...(validation.errors.length ? validation.errors.map((error) => `验证失败：${error}`) : []),
    ...(quality.reasons.length ? quality.reasons.map((reason) => `难度提示：${reason}`) : ["难度评分通过。"]),
  ];

  for (const message of messages) {
    const item = document.createElement("li");
    item.textContent = message;
    debugDiagnostics.appendChild(item);
  }
}

function updateStates() {
  const result = calculateStates(rings);

  for (const badge of gridEl.querySelectorAll(".number")) {
    const number = numbers.find((item) => item.id === badge.dataset.numberId);
    const previousState = number?.state || "neutral";
    if (number) {
      number.state = result.states.get(number.id) || "neutral";
      if (previousState !== number.state) {
        if (number.state === "good") audioCall("successSound");
        if (number.state === "bad") audioCall("errorSound");
      }
    }
    badge.classList.toggle("good", number?.state === "good");
    badge.classList.toggle("bad", number?.state === "bad");
  }

  const completed = result.completed;
  progressText.textContent = `${completed} / ${numbers.length}`;
  statusText.textContent = won
    ? "已完成"
    : pendingStart
      ? "再点一格完成矩形"
      : completed > 0
        ? `已完成 ${completed} 个数字`
        : "拖拽或点击两格来画矩形";

  if (!won && completed === numbers.length && numbers.length > 0) {
    won = true;
    statusText.textContent = "已完成";
    winOverlay.hidden = false;
    audioCall("winSound");
  }
}

function clearRings() {
  rings = [];
  ringsLayer.innerHTML = "";
  previewLayer.innerHTML = "";
  clearPendingStart();
  won = false;
  winOverlay.hidden = true;
  updateStates();
}

function initAudioControls() {
  audioCall("init");
  audioCall("setEnabled", soundEnabled);
  audioCall("setVolume", 0.7);

  if (soundButton) {
    soundButton.setAttribute("aria-pressed", String(soundEnabled));
    soundButton.textContent = soundEnabled ? "音效开" : "音效关";
    soundButton.addEventListener("click", () => {
      unlockAudio();
      soundEnabled = !soundEnabled;
      audioCall("setEnabled", soundEnabled);
      soundButton.setAttribute("aria-pressed", String(soundEnabled));
      soundButton.textContent = soundEnabled ? "音效开" : "音效关";
    });
  }

  if (volumeSlider) {
    volumeSlider.value = "85";
    volumeSlider.addEventListener("input", () => {
      unlockAudio();
      audioCall("setVolume", Number(volumeSlider.value) / 100);
    });
  }

  window.addEventListener("pointerdown", unlockAudio, { once: true, passive: true });
  window.addEventListener("touchstart", unlockAudio, { once: true, passive: true });
}

let genStats = null;

function newLevel() {
  searchingForScore = false;
  searchScoreTarget = 0;
  const size = parseSize(sizeSelect.value);
  const previousCols = cols;
  const previousRows = rows;
  cols = size.cols;
  rows = size.rows;
  difficultyLevel = difficultySelect.value;

  genStats = {
    attempts: 0, validCount: 0, qualityOkCount: 0, uniqueCount: 0,
    selectedScore: 0, fallbackReason: "",
    solverCalls: 0, solverTimeouts: 0, solverNodeLimitHits: 0,
    totalSolverNodes: 0, totalSolverMs: 0, avgSolverMs: 0, maxSolverMs: 0,
    solverCallCount: 0, skippedByLowQuality: 0,
  };
  let selected = null;
  let selectedValidation = null;
  let selectedQuality = null;
  let bestOk = null;
  let bestOkValidation = null;
  let bestOkQuality = null;
  let bestOverall = null;
  let bestOverallValidation = null;
  let bestOverallQuality = null;
  let validationFailures = 0;
  const maxQualityAttempts = getMaxQualityAttempts();

  let hardBest = null;
  let hardBestQuality = null;
  let hardBestOverall = null;
  let hardBestOverallQuality = null;

  // Screening thresholds by difficulty
  const isEasy = difficultyLevel === "easy";
  const isHard = difficultyLevel === "hard";
  const solverTimeLimit = isHard ? 80 : 30;
  const solverNodeLimit = isHard ? 12000 : 3000;
  const earlyExitCount = isHard ? 3 : 1;
  const earlyExitMinScore = isHard ? 0 : 80;

  for (let attempt = 1; attempt <= maxQualityAttempts; attempt += 1) {
    genStats.attempts++;
    const candidate = generateNumbers();
    const validation = validateLevel(candidate);

    if (!validation.ok) {
      validationFailures += 1;
      if (validationFailures > 5) {
        lastValidation = validation;
        lastDiagnostics = validation.diagnostics;
        lastQuality = candidate.length ? evaluateLevelQuality(candidate) : null;
        genStats.fallbackReason = "验证失败超过5次";
        break;
      }
      continue;
    }
    genStats.validCount++;

    // Step 1: Quality check (cheap) — skip low quality before expensive solver
    let candidateQuality = null;
    let candidateScore = 0;
    let candidateOk = false;

    if (isHard) {
      const hq = evaluateHardQuality(candidate);
      candidateQuality = hq;
      candidateScore = hq.totalScore;
      candidateOk = hq.ok;
    } else {
      const q = evaluateLevelQuality(candidate);
      candidateQuality = q;
      candidateScore = q.selectionScore || q.difficultyScore || 0;
      candidateOk = q.ok;
    }

    // Track best overall (always)
    if (isHard) {
      if (!hardBestOverallQuality || candidateScore > hardBestOverallQuality.totalScore) {
        hardBestOverall = candidate;
        hardBestOverallQuality = candidateQuality;
      }
    } else {
      if (!bestOverallQuality || candidateScore > bestOverallQuality.selectionScore) {
        bestOverall = candidate;
        bestOverallValidation = validation;
        bestOverallQuality = candidateQuality;
      }
    }

    // Skip low quality for unique check
    if (!candidateOk) {
      genStats.skippedByLowQuality++;
      continue;
    }
    genStats.qualityOkCount++;

    // Step 2: Unique solution check (expensive - only for quality-ok candidates)
    // Easy mode skips unique check entirely
    let uniqueResult = null;
    if (!isEasy) {
      uniqueResult = countSolutions(candidate, rows, cols, {
        maxSolutions: 2,
        nodeLimit: solverNodeLimit,
        timeLimitMs: solverTimeLimit,
        stats: genStats,
      });
    }

    // Step 3: Evaluate based on uniqueness + quality
    if (isEasy) {
      // Easy: quality.ok is enough
      if (!bestOkQuality || candidateScore > (bestOkQuality.difficultyScore || 0)) {
        bestOk = candidate;
        bestOkValidation = validation;
        bestOkQuality = candidateQuality;
      }
    } else if (isHard) {
      // Hard: strict unique requirement
      if (uniqueResult && uniqueResult.exact && uniqueResult.solutions === 1) {
        genStats.uniqueCount++;
        if (!hardBestQuality || candidateScore > hardBestQuality.totalScore) {
          hardBest = candidate;
          hardBestQuality = candidateQuality;
        }
        // Early exit: found 3 quality.ok+unique candidates
        const count = hardBestQuality ? 1 : 0; // simplified
        if (hardBest && hardBestQuality) {
          // Count how many unique+ok candidates we've found
          // Track via a simple counter
          if (!window._hardUniqueCount) window._hardUniqueCount = 0;
          window._hardUniqueCount++;
          if (window._hardUniqueCount >= earlyExitCount) break;
        }
      } else {
        // Non-unique or timeout: track as fallback
        const reason = uniqueResult ? (uniqueResult.reason || "非唯一解") : "未检测";
        if (!hardBestOverallQuality || candidateScore > hardBestOverallQuality.totalScore) {
          hardBestOverall = candidate;
          hardBestOverallQuality = candidateQuality;
        }
      }
    } else {
      // Normal: prefer unique, but accept non-unique as fallback
      if (uniqueResult && uniqueResult.exact && uniqueResult.solutions === 1) {
        genStats.uniqueCount++;
        if (!bestOkQuality || candidateScore > (bestOkQuality.selectionScore || 0)) {
          bestOk = candidate;
          bestOkValidation = validation;
          bestOkQuality = candidateQuality;
          genStats.selectedScore = Math.round(candidateScore);
        }
        // Early exit: found 1 quality.ok+unique candidate with score >= 80
        if (candidateScore >= earlyExitMinScore) {
          // Use the counter approach
          if (!window._normalUniqueCount) window._normalUniqueCount = 0;
          window._normalUniqueCount++;
          if (window._normalUniqueCount >= earlyExitCount) break;
        }
      } else {
        // Non-unique or timeout: still track as best overall (fallback)
        if (uniqueResult && !uniqueResult.exact) {
          genStats.fallbackReason = genStats.fallbackReason || "唯一解检测未完成";
        }
      }
    }
  }

  // Clean up temp counters
  delete window._hardUniqueCount;
  delete window._normalUniqueCount;

  // Select best candidate
  if (isHard) {
    if (hardBest) {
      selected = hardBest;
      selectedQuality = hardBestQuality;
      selectedValidation = validateLevel(hardBest);
      genStats.selectedScore = Math.round(hardBestQuality.totalScore);
    } else if (hardBestOverall) {
      selected = hardBestOverall;
      selectedQuality = hardBestOverallQuality;
      selectedValidation = validateLevel(hardBestOverall);
      genStats.selectedScore = Math.round(hardBestOverallQuality.totalScore);
      genStats.fallbackReason = genStats.fallbackReason || "未达标质量门限或唯一解检测失败";
    }
  } else {
    if (bestOk) {
      selected = bestOk;
      selectedValidation = bestOkValidation;
      selectedQuality = bestOkQuality;
      genStats.selectedScore = Math.round(bestOkQuality.selectionScore || bestOkQuality.difficultyScore || 0);
    } else if (bestOverall) {
      selected = bestOverall;
      selectedValidation = bestOverallValidation;
      selectedQuality = bestOverallQuality;
      genStats.selectedScore = Math.round(bestOverallQuality.selectionScore || bestOverallQuality.difficultyScore || 0);
      genStats.fallbackReason = genStats.fallbackReason || "未达标质量门限";
    }
  }

  if (!selected) {
    console.error("Failed to generate a valid level after repeated validation or quality checks.", {
      rows, cols, validationFailures, genStats,
    });
    cols = previousCols;
    rows = previousRows;
    levelError.hidden = false;
    statusText.textContent = "关卡生成失败";
    renderDebugPanel();
    return;
  }

  numbers = selected;
  lastValidation = selectedValidation;
  lastDiagnostics = selectedValidation.diagnostics;
  lastQuality = selectedQuality;
  rings = [];
  nextRingId = 1;
  nextNumberId = 1;
  won = false;
  answerVisible = false;
  hoveredSolutionId = null;
  selectedSolutionId = null;
  activePointer = null;
  movedDuringPointer = false;
  levelError.hidden = true;
  winOverlay.hidden = true;
  ringsLayer.innerHTML = "";
  answerLayer.innerHTML = "";
  previewLayer.innerHTML = "";
  clearPendingStart();
  buildGrid();
  renderAnswers();
  updateStates();
  renderDebugPanel();
}

boardEl.addEventListener("pointerdown", (event) => {
  if (event.button !== undefined && event.button !== 0) return;
  event.preventDefault();
  unlockAudio();
  boardEl.setPointerCapture(event.pointerId);
  activePointer = event.pointerId;
  movedDuringPointer = false;
  dragStart = pointFromEvent(event);
  drawPreview(dragStart, dragStart);
});

boardEl.addEventListener("pointermove", (event) => {
  const point = pointFromEvent(event);
  if (event.pointerId !== activePointer || !dragStart) {
    updateHoverHighlight(point);
    return;
  }

  event.preventDefault();
  if (point.row !== dragStart.row || point.col !== dragStart.col) {
    movedDuringPointer = true;
  }
  drawPreview(dragStart, point);
});

boardEl.addEventListener("pointerleave", clearHoverHighlight);

boardEl.addEventListener("pointerup", (event) => {
  if (event.pointerId !== activePointer || !dragStart) return;
  event.preventDefault();
  const end = pointFromEvent(event);
  previewLayer.innerHTML = "";
  activePointer = null;

  if (movedDuringPointer) {
    addRing(dragStart, end);
  } else if (pendingStart) {
    addRing(pendingStart, end);
  } else {
    pendingStart = end;
    getCellEl(end)?.classList.add("pending");
    statusText.textContent = "再点一格完成矩形";
  }

  dragStart = null;
  movedDuringPointer = false;
});

boardEl.addEventListener("pointercancel", () => {
  activePointer = null;
  dragStart = null;
  movedDuringPointer = false;
  previewLayer.innerHTML = "";
});

boardEl.addEventListener("dblclick", (event) => {
  event.preventDefault();
});

document.addEventListener("click", (e) => {
  if (e.target.closest("button")) {
    unlockAudio();
    audioCall("clickSound");
  }
});

newButton.addEventListener("click", newLevel);
nextButton.addEventListener("click", newLevel);
clearButton.addEventListener("click", clearRings);
answerButton.addEventListener("click", toggleAnswers);
sizeSelect.addEventListener("change", newLevel);
difficultySelect.addEventListener("change", () => {
  difficultyLevel = difficultySelect.value;
});

initAudioControls();
newLevel();
