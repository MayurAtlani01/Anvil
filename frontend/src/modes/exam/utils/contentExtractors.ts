import {
  ExtractedFormulaCandidate,
  ParsedSyllabusChapterDraft,
  SyllabusParseResult,
} from '@/types';

const MATH_OPERATORS_RE = /[=≈≠≤≥∝∑∫√±×÷∂∇∈∀∃→⇒↔^]/;
const VARIABLE_DEF_WHERE_RE =
  /^\s*(?:[-*•]\s*)?([A-Za-z](?:[A-Za-z0-9_'|]{0,5}|\([A-Za-z0-9_,|\s]{1,10}\))?|[α-ωΑ-Ω])\s*(?:=|:|-|–|—|\bis\b|\bstands\s+for\b|\bdenotes\b|\brepresents\b)\s*(.+)$/i;

function isPlausibleMathSymbol(sym: string): boolean {
  const s = sym.trim();
  if (!s) return false;
  if (s.length <= 2) return true;
  if (/[()_|\d'α-ωΑ-Ω]/.test(s)) return true;
  return false;
}

function looksLikeUrlOrNoise(line: string): boolean {
  return /^https?:\/\//i.test(line.trim()) || line.trim().length < 3;
}

function isLikelyFormulaLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 220 || looksLikeUrlOrNoise(trimmed)) return false;

  // Reject normal English prose sentences with an incidental "=" unless compact equation-like
  const hasEquals = /[=≈≠≤≥∝]/.test(trimmed);
  const hasMathSymbols = /[∑∫√±×÷∂∇^]|\/[a-zA-Z0-9(]|\b(?:sin|cos|tan|log|ln|lim|det|max|min|O\(|P\(|E\[)\b/.test(
    trimmed
  );

  if (hasEquals) {
    // Strip optional "Name:" prefix before checking equation density
    const eqPart = trimmed.includes(':') ? trimmed.split(':').slice(1).join(':').trim() : trimmed;
    const eqTarget = eqPart || trimmed;
    const wordCount = eqTarget.split(/\s+/).length;
    if (wordCount <= 16) return true;
  }

  if (hasMathSymbols && /\d|[A-Za-z]\s*[\+\-\*\/\^=]/.test(trimmed) && trimmed.split(/\s+/).length <= 16) {
    return true;
  }

  return false;
}

function extractInlineEquation(line: string): { candidateName?: string; expression: string } {
  const trimmed = line.trim().replace(/^[-*•]\s*/, '');
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 1 && colonIdx < 50) {
    const before = trimmed.slice(0, colonIdx).trim();
    const after = trimmed.slice(colonIdx + 1).trim();
    if (after && MATH_OPERATORS_RE.test(after) && !MATH_OPERATORS_RE.test(before)) {
      return { candidateName: before, expression: after };
    }
  }
  return { expression: trimmed };
}

function extractVariablesFromLines(lines: string[]): Array<{ symbol: string; meaning: string }> {
  const vars: Array<{ symbol: string; meaning: string }> = [];
  const seen = new Set<string>();

  for (const raw of lines) {
    const cleaned = raw.trim();
    if (!cleaned || /^(?:example|e\.g\.|for example|worked example|note)\s*[:\-]/i.test(cleaned)) {
      continue;
    }

    // Handle "where m is mass, c is speed of light"
    const withoutWhere = cleaned.replace(/^where\s+/i, '');
    const parts = withoutWhere.includes(',')
      ? withoutWhere.split(',').map((p) => p.trim())
      : [withoutWhere];

    for (const part of parts) {
      const match = VARIABLE_DEF_WHERE_RE.exec(part);
      if (match) {
        const symbol = match[1].trim();
        const meaning = match[2].replace(/[.;]+$/, '').trim();
        if (
          isPlausibleMathSymbol(symbol) &&
          meaning &&
          meaning.length >= 2 &&
          meaning.length <= 120 &&
          !seen.has(symbol)
        ) {
          seen.add(symbol);
          vars.push({ symbol, meaning });
        }
      }
    }
  }
  return vars;
}

/**
 * Deterministically extracts one or more mathematical formulas, candidate names,
 * explicit variable definitions, surrounding explanation, and explicit examples
 * ONLY when actually grounded in the selected text.
 * Never invents equations, variable meanings, or examples.
 */
export function extractFormulasFromText(
  rawText: string,
  pageTitle?: string
): {
  formulas: ExtractedFormulaCandidate[];
  hasIdentifiableFormula: boolean;
  reason?: string;
} {
  const text = (rawText || '').trim();
  if (!text) {
    return {
      formulas: [],
      hasIdentifiableFormula: false,
      reason: 'No text was selected.',
    };
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const formulaLineIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (isLikelyFormulaLine(line)) {
      formulaLineIndices.push(idx);
    }
  });

  // Fallback: detect inline equation embedded inside a sentence (e.g. "According to Newton, F = m * a is ...")
  if (formulaLineIndices.length === 0) {
    const inlineEqMatch = text.match(
      /([A-Za-zα-ωΑ-Ω][A-Za-z0-9_'\[\]\(\)\s]{0,16}\s*[=≈≤≥∝]\s*[A-Za-z0-9α-ωΑ-Ω\(\)\[\]\{\}\+\-\*\/\^√∑∫·\.\s]{1,48})/
    );
    if (inlineEqMatch && /[=≈≤≥∝]/.test(inlineEqMatch[1])) {
      const expr = inlineEqMatch[1].trim().replace(/[.,;]+$/, '');
      if (expr.length >= 3 && expr.length <= 80 && !/^(http|https|www)/i.test(expr)) {
        const vars = extractVariablesFromLines(lines);
        const exampleLine = lines.find((l) => /^(?:example|e\.g\.|for example)\s*[:\-]/i.test(l)) || '';
        const fallbackName =
          lines.length > 1 && lines[0].length <= 60 && !MATH_OPERATORS_RE.test(lines[0])
            ? lines[0].replace(/:$/, '')
            : pageTitle?.slice(0, 60) || '';

        return {
          hasIdentifiableFormula: true,
          formulas: [
            {
              id: `ext_f_${Date.now()}_0`,
              name: fallbackName,
              expression: expr,
              variables: vars,
              explanation: text.replace(expr, '').trim().slice(0, 400),
              example: exampleLine.replace(/^(?:example|e\.g\.|for example)\s*[:\-]\s*/i, '').trim(),
            },
          ],
        };
      }
    }

    return {
      formulas: [],
      hasIdentifiableFormula: false,
      reason:
        'No identifiable mathematical formula or equation was found in the selected text. You can edit the formula expression manually below or save this selection as a Revision Note instead.',
    };
  }

  const formulaSet = new Set(formulaLineIndices);
  const explicitVars = extractVariablesFromLines(lines.filter((_, idx) => !formulaSet.has(idx)));
  const exampleLine =
    lines.find((l) => /^(?:example|e\.g\.|for example|worked example)\s*[:\-]/i.test(l)) || '';
  const cleanedExample = exampleLine
    .replace(/^(?:example|e\.g\.|for example|worked example)\s*[:\-]\s*/i, '')
    .trim();

  const nonFormulaLines = lines.filter(
    (l, idx) =>
      !formulaLineIndices.includes(idx) &&
      l !== exampleLine &&
      !/^where\s+/i.test(l)
  );

  const candidates: ExtractedFormulaCandidate[] = [];
  const seenExpr = new Set<string>();

  formulaLineIndices.forEach((lineIdx, orderIdx) => {
    const rawLine = lines[lineIdx];
    const { candidateName, expression } = extractInlineEquation(rawLine);
    const exprNorm = expression.replace(/\s+/g, '');
    if (!expression || seenExpr.has(exprNorm)) return;
    seenExpr.add(exprNorm);

    // Look at immediately preceding line if it reads like a heading/name
    let inferredName = candidateName || '';
    if (!inferredName && lineIdx > 0) {
      const prevLine = lines[lineIdx - 1];
      if (
        !formulaLineIndices.includes(lineIdx - 1) &&
        prevLine.length <= 70 &&
        !/[.!?]$/.test(prevLine)
      ) {
        inferredName = prevLine.replace(/:$/, '').trim();
      }
    }
    if (!inferredName && orderIdx === 0 && pageTitle) {
      inferredName = pageTitle.split('|')[0].split('-')[0].trim().slice(0, 60);
    }

    // Surrounding explanation from prose lines not identical to the inferred name
    const explanationLines = nonFormulaLines.filter((l) => l !== inferredName && l.length >= 12);
    const explanation =
      formulaLineIndices.length === 1
        ? explanationLines.join(' ').slice(0, 450)
        : (lineIdx + 1 < lines.length && !formulaLineIndices.includes(lineIdx + 1)
            ? lines[lineIdx + 1]
            : ''
          ).slice(0, 300);

    candidates.push({
      id: `ext_f_${Date.now()}_${orderIdx}`,
      name: inferredName,
      expression,
      variables: explicitVars,
      explanation,
      example: formulaLineIndices.length === 1 ? cleanedExample : '',
    });
  });

  if (candidates.length === 0) {
    return {
      formulas: [],
      hasIdentifiableFormula: false,
      reason: 'Could not isolate a clean formula expression from the selected text.',
    };
  }

  return {
    formulas: candidates,
    hasIdentifiableFormula: true,
  };
}

/**
 * Extracts a structured Syllabus hierarchy (Subject, Chapters, Topics) from webpage text.
 * Rejects unstructured prose with an actionable explanation instead of inventing syllabus nodes.
 */
export function parseSyllabusFromText(
  rawText: string,
  pageTitle?: string
): SyllabusParseResult {
  const text = (rawText || '').trim();
  const cleanTitle = (pageTitle || '').split('|')[0].split('—')[0].trim();

  if (text.length < 10) {
    return {
      isRecognizable: false,
      reason: 'Selected text is too short to represent a syllabus or topic list.',
      detectedSubjectName: cleanTitle,
      chapters: [],
    };
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\t/g, '  ').trimEnd())
    .filter((l) => l.trim().length > 0);

  const CHAPTER_HEADING_RE =
    /^(?:#{1,3}\s+|(?:unit|chapter|module|section|week|part)\s+[0-9ivx]+[:.\-–\s]+|(?:\d+|[IVX]+)[.)]\s+)/i;
  const TOPIC_SUBITEM_RE =
    /^(?:\d+\.\d+(?:\.\d+)?[.)]?\s+|[-*•◦▪]\s+|[a-z][.)]\s+)/i;

  const chapters: ParsedSyllabusChapterDraft[] = [];
  let detectedSubjectName = '';
  let currentChapter: ParsedSyllabusChapterDraft | null = null;

  const pushCurrentChapter = () => {
    if (currentChapter && currentChapter.title.trim()) {
      chapters.push(currentChapter);
    }
    currentChapter = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine.trim();

    if (trimmed.length > 160 && !trimmed.includes(':') && !trimmed.includes(',')) {
      // Long sentence paragraphs don't cleanly map to chapter titles unless colon-separated
      continue;
    }

    // Subject header hint on line 0 if short & followed by structured items
    if (
      i === 0 &&
      lines.length >= 3 &&
      /^subject\s*:/i.test(trimmed)
    ) {
      detectedSubjectName = trimmed.replace(/^subject\s*:\s*/i, '').trim();
      continue;
    }

    // Sub-item / topic detection
    if (TOPIC_SUBITEM_RE.test(trimmed) || (indent >= 2 && currentChapter)) {
      const topicText = trimmed.replace(TOPIC_SUBITEM_RE, '').trim();
      if (topicText && topicText.length <= 140) {
        if (!currentChapter) {
          currentChapter = {
            id: `draft_ch_${Date.now()}_${chapters.length}`,
            title: cleanTitle ? cleanTitle.slice(0, 60) : 'Module 1',
            topics: [],
            include: true,
          };
        }
        currentChapter.topics.push(topicText);
      }
      continue;
    }

    // Inline colon list: "Chapter 1 - OS Basics: Processes, Threads, Scheduling"
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 2 && colonIdx < 70 && trimmed.slice(colonIdx + 1).trim().length > 0) {
      const left = trimmed
        .slice(0, colonIdx)
        .replace(/^(?:#{1,3}\s+|(?:unit|chapter|module|section|week)\s+\d+[:.\-\s]*)/i, '')
        .replace(/^\d+[.)]\s+/, '')
        .trim();
      const right = trimmed.slice(colonIdx + 1).trim();
      const splitTopics = right
        .split(/[,;|•]/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && t.length <= 100);

      if (left && splitTopics.length >= 2) {
        pushCurrentChapter();
        chapters.push({
          id: `draft_ch_${Date.now()}_${chapters.length}`,
          title: left,
          topics: splitTopics,
          include: true,
        });
        continue;
      }
    }

    // Explicit chapter/unit/numbered heading
    if (CHAPTER_HEADING_RE.test(trimmed)) {
      pushCurrentChapter();
      const cleanHeading = trimmed
        .replace(/^#{1,3}\s+/, '')
        .replace(/^(?:unit|chapter|module|section|week|part)\s+[0-9ivx]+[:.\-–\s]*/i, '')
        .replace(/^(?:\d+|[IVX]+)[.)]\s+/, '')
        .replace(/:$/, '')
        .trim();
      currentChapter = {
        id: `draft_ch_${Date.now()}_${chapters.length}`,
        title: cleanHeading || trimmed.slice(0, 70),
        topics: [],
        include: true,
      };
      continue;
    }

    // Short standalone line: if first line & followed by headings/bullets -> subject name, else chapter header
    if (trimmed.length <= 75 && !/[.!?]$/.test(trimmed)) {
      if (i === 0 && lines.length >= 3 && !detectedSubjectName) {
        detectedSubjectName = trimmed.replace(/:$/, '');
      } else {
        pushCurrentChapter();
        currentChapter = {
          id: `draft_ch_${Date.now()}_${chapters.length}`,
          title: trimmed.replace(/:$/, ''),
          topics: [],
          include: true,
        };
      }
    }
  }

  pushCurrentChapter();

  // Single-line comma/semicolon topic list fallback when user selects a short topic outline
  if (chapters.length === 0 && lines.length === 1) {
    const items = text
      .split(/[;\n]|\s*,\s*(?=[A-Z0-9])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 90);
    if (items.length >= 2) {
      chapters.push({
        id: `draft_ch_${Date.now()}_0`,
        title: cleanTitle ? cleanTitle.slice(0, 60) : 'Imported Topics',
        topics: items,
        include: true,
      });
    }
  }

  const totalTopics = chapters.reduce((sum, ch) => sum + ch.topics.length, 0);
  const meaningfulChapters = chapters.filter((ch) => ch.title.length >= 2);

  if (meaningfulChapters.length === 0 || (meaningfulChapters.length === 1 && totalTopics === 0 && lines.length <= 1)) {
    return {
      isRecognizable: false,
      reason:
        'The selected text looks like general prose rather than a structured syllabus, chapter list, or topic outline. Select a bulleted/numbered outline or create a subject manually.',
      detectedSubjectName: detectedSubjectName || cleanTitle.slice(0, 60),
      chapters: [],
    };
  }

  return {
    isRecognizable: true,
    detectedSubjectName: detectedSubjectName || cleanTitle.slice(0, 60),
    chapters: meaningfulChapters,
  };
}

/**
 * Extracts a concise, clean session focus label from webpage text selection for Pomodoro.
 */
export function extractStudyFocusTitle(rawText: string, pageTitle?: string): string {
  const firstLine = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);

  if (firstLine) {
    const cleaned = firstLine.replace(/^[-*•#\d.)\s]+/, '').trim();
    if (cleaned.length > 0 && cleaned.length <= 75) {
      return cleaned;
    }
    if (cleaned.length > 75) {
      const sentenceEnd = cleaned.slice(0, 75).lastIndexOf(' ');
      return `${cleaned.slice(0, sentenceEnd > 25 ? sentenceEnd : 72)}...`;
    }
  }
  return (pageTitle || 'Focused Study Session').slice(0, 75);
}
