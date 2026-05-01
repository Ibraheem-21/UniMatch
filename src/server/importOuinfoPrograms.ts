import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as cheerio from "cheerio";
import type { ProgramRow } from "./recommendations";

const BASE_URL = "https://www.ouinfo.ca";
const PROGRAMS_URL = `${BASE_URL}/programs/all`;
const PROGRAM_GROUPS = ["a", "b", "c", "d-e", "f-g", "h", "i", "j-l", "m", "n-p", "q-s", "t-z"];
const CONCURRENCY = 12;

type ProgramSummary = {
  id: number;
  name: string;
  university: string;
  url: string;
  ouacCode: string;
  language: string;
  experientialLearning: string;
};

type GradeRange = {
  min: number;
  max: number;
  typical: number;
};

const universityCities: Record<string, string> = {
  "Algoma University": "Sault Ste. Marie",
  "Brock University": "St. Catharines",
  "Carleton University": "Ottawa",
  "Lakehead University": "Thunder Bay",
  "Laurentian University": "Sudbury",
  "McMaster University": "Hamilton",
  "Nipissing University": "North Bay",
  "OCAD University": "Toronto",
  "Ontario Tech University": "Oshawa",
  "Queen's University": "Kingston",
  "Royal Military College of Canada": "Kingston",
  "Toronto Metropolitan University (formerly Ryerson University)": "Toronto",
  "Trent University": "Peterborough",
  "Trent University – Durham Greater Toronto Area": "Oshawa",
  "Université de Hearst": "Hearst",
  "Université de l'Ontario français": "Toronto",
  "University of Guelph": "Guelph",
  "University of Guelph-Humber": "Toronto",
  "University of Ottawa": "Ottawa",
  "University of Ottawa – Saint Paul University": "Ottawa",
  "University of Toronto": "Toronto",
  "University of Toronto Mississauga": "Mississauga",
  "University of Toronto Scarborough": "Toronto",
  "University of Waterloo": "Waterloo",
  "University of Waterloo – Conrad Grebel University College": "Waterloo",
  "University of Waterloo – Renison University College": "Waterloo",
  "University of Waterloo – St. Jerome's University": "Waterloo",
  "University of Waterloo – United College": "Waterloo",
  "University of Windsor": "Windsor",
  "Western University": "London",
  "Western University – Huron University College": "London",
  "Western University – King's University College": "London",
  "Wilfrid Laurier University": "Waterloo",
  "Wilfrid Laurier University – Brantford Campus": "Brantford",
  "Wilfrid Laurier University – Milton Campus": "Milton",
  "York University": "Toronto",
  "York University – Glendon Campus": "Toronto",
  "York University – Markham Campus": "Markham"
};

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function parseAttributes(text: string) {
  const parts = text.split("|").map(cleanText).filter(Boolean);
  const language = parts[0] ?? "English";
  const ouacCode = parts[1] ?? "";
  const experientialLearning =
    parts.find((part) => part.toLowerCase().startsWith("exp. learning:"))?.replace(/^Exp\. learning:\s*/i, "") ?? "";

  return { language, ouacCode, experientialLearning };
}

async function fetchHtml(url: string) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "UniMatch data importer; educational MVP; contact: local-dev"
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  return response.text();
}

async function fetchProgramSummariesForUrl(url: string) {
  const html = await fetchHtml(url);
  const $ = cheerio.load(html);

  const summaries: ProgramSummary[] = [];
  $(".result-program").each((index, element) => {
    const article = $(element);
    const programLink = article.find(".result-heading a").first();
    const university = cleanText(article.find(".result-subheading a").first().text());
    const attributes = parseAttributes(cleanText(article.find(".result-attributes").first().text()));
    const href = programLink.attr("href");

    if (!href) {
      return;
    }

    summaries.push({
      id: Number(article.attr("data-program")) || index + 1,
      name: cleanText(programLink.text()),
      university,
      url: new URL(href, BASE_URL).toString(),
      ouacCode: attributes.ouacCode,
      language: attributes.language,
      experientialLearning: attributes.experientialLearning
    });
  });

  return summaries;
}

async function fetchProgramSummaries() {
  const allSummaries = await Promise.all(
    PROGRAM_GROUPS.map((group) =>
      fetchProgramSummariesForUrl(`${BASE_URL}/programs/search/?search=&group=${group}`)
    )
  );
  const summaries = allSummaries.flat();

  if (summaries.length > 0) {
    return summaries;
  }

  return fetchProgramSummariesForUrl(PROGRAMS_URL);
}

function parseDefinitionList($: cheerio.CheerioAPI) {
  const fields = new Map<string, string>();
  const terms = $("h4")
    .filter((_, heading) => cleanText($(heading).text()).toLowerCase() === "program summary")
    .next("dl")
    .children();

  terms.each((index, element) => {
    const current = $(element);
    if (!current.is("dt")) return;

    const label = cleanText(current.text());
    const value = cleanText(terms.eq(index + 1).text());
    fields.set(label, value);
  });

  return fields;
}

function phraseBand(qualifier: string | undefined, decade: number): [number, number] {
  const normalizedQualifier = qualifier?.toLowerCase();
  if (normalizedQualifier === "low") return [decade, decade + 3];
  if (normalizedQualifier === "mid") return [decade + 4, decade + 6];
  if (normalizedQualifier === "high") return [decade + 7, decade + 9];
  return [decade, decade + 9];
}

function parseGradeRange(value: string): GradeRange {
  const text = cleanText(value).toLowerCase();
  if (!text || text.includes("not available") || text.includes("not applicable") || text.includes("no admission")) {
    return { min: 0, max: 100, typical: 0 };
  }

  const phraseMatches = [...text.matchAll(/\b(low|mid|high)?\s*(\d{2})s\b/g)];
  if (phraseMatches.length > 0) {
    const bands = phraseMatches.map((match) => phraseBand(match[1], Number(match[2])));
    const min = Math.min(...bands.map((band) => band[0]));
    const max = Math.max(...bands.map((band) => band[1]));
    return { min, max, typical: Math.round((min + max) / 2) };
  }

  const rangeMatch = text.match(/(\d{2,3})\s*(?:-|–|to)\s*(\d{2,3})/);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    return { min, max, typical: Math.round((min + max) / 2) };
  }

  const belowMatch = text.match(/below\s*(\d{2,3})/);
  if (belowMatch) {
    const max = Number(belowMatch[1]) - 1;
    return { min: 0, max, typical: Math.max(0, max - 3) };
  }

  const numberMatch = text.match(/(\d{2,3})/);
  if (numberMatch) {
    const valueNumber = Number(numberMatch[1]);
    return { min: valueNumber, max: valueNumber, typical: valueNumber };
  }

  return { min: 0, max: 100, typical: 0 };
}

function getPrerequisiteBullets($: cheerio.CheerioAPI) {
  const prerequisiteSection = $("h4")
    .filter((_, heading) => cleanText($(heading).text()).toLowerCase() === "prerequisites")
    .first()
    .parent();

  return prerequisiteSection
    .find("li")
    .toArray()
    .map((item) => cleanText($(item).text()))
    .filter(Boolean);
}

function parsePrerequisites(bullets: string[]) {
  const prerequisites: ProgramRow["prerequisites"] = [];
  const seen = new Set<string>();
  const inferredCourses = [
    { pattern: /\benglish\b/i, code: "ENG4U" },
    { pattern: /\badvanced functions\b/i, code: "MHF4U" },
    { pattern: /\bcalculus\b/i, code: "MCV4U" },
    { pattern: /\bdata management\b/i, code: "MDM4U" },
    { pattern: /\bbiology\b/i, code: "SBI4U" },
    { pattern: /\bchemistry\b/i, code: "SCH4U" },
    { pattern: /\bphysics\b/i, code: "SPH4U" }
  ];

  for (const bullet of bullets) {
    const explicitCodes = bullet.match(/\b[A-Z]{3}\d[A-Z]\b/g) ?? [];
    const inferredCodes = inferredCourses
      .filter((course) => course.pattern.test(bullet))
      .map((course) => course.code);
    const codes = [...new Set([...explicitCodes, ...inferredCodes])];
    if (codes.length === 0) {
      continue;
    }

    const minGradeMatch = bullet.match(/(?:minimum|min\.?|at least)\D{0,12}(\d{2,3})\s*%/i);
    const minGrade = minGradeMatch ? Number(minGradeMatch[1]) : null;
    const isChoice = codes.length > 1 && /\b(or|one of|one from|choose|select)\b/i.test(bullet);
    const rows = isChoice ? [codes.join("/")] : codes;

    for (const code of rows) {
      if (seen.has(code)) continue;
      seen.add(code);
      prerequisites.push({
        courseCode: code,
        courseName: bullet,
        minGrade,
        required: true
      });
    }
  }

  return prerequisites;
}

function deriveTags(programName: string, degree: string, experientialLearning: string) {
  const source = `${programName} ${degree}`.toLowerCase();
  const tags = new Set<string>();
  const add = (tag: string) => tags.add(tag);

  for (const word of source.split(/[^a-z0-9]+/).filter((item) => item.length > 2)) {
    add(word);
  }

  if (/computer|software|data|artificial intelligence|informatics|information technology/.test(source)) {
    ["computer science", "software", "data", "technology"].forEach(add);
  }
  if (/business|commerce|accounting|finance|economics|management|marketing/.test(source)) {
    ["business", "commerce", "finance", "management"].forEach(add);
  }
  if (/health|medical|medicine|nursing|kinesiology|biomedical|biology|life science/.test(source)) {
    ["health", "medicine", "biology", "science"].forEach(add);
  }
  if (/engineer|architecture|industrial design/.test(source)) {
    ["engineering", "design", "technology"].forEach(add);
  }
  if (/media|journalism|communication|film|music|theatre|art|design|creative/.test(source)) {
    ["media", "arts", "design", "creative"].forEach(add);
  }
  if (/environment|earth|geography|climate|sustainability/.test(source)) {
    ["environment", "climate", "science"].forEach(add);
  }
  if (/psychology|social|sociology|criminology|political|law|justice/.test(source)) {
    ["social science", "psychology", "justice"].forEach(add);
  }
  if (/education|teaching/.test(source)) {
    ["education", "teaching"].forEach(add);
  }
  if (/math|statistics|actuarial/.test(source)) {
    ["mathematics", "statistics"].forEach(add);
  }
  if (/co-op/i.test(experientialLearning)) {
    add("co-op");
  }

  return [...tags].slice(0, 14);
}

function inferCampusSetting(city: string) {
  if (["Toronto", "Ottawa", "Hamilton", "London", "Waterloo", "Windsor", "Kingston", "Oshawa", "Mississauga"].includes(city)) {
    return "urban";
  }

  if (["Markham", "Milton", "Brantford", "St. Catharines", "Guelph"].includes(city)) {
    return "suburban";
  }

  return "rural";
}

async function fetchProgramDetail(summary: ProgramSummary, index: number): Promise<ProgramRow> {
  const html = await fetchHtml(summary.url);
  const $ = cheerio.load(html);
  const fields = parseDefinitionList($);
  const degree = fields.get("Degree") || "Undergraduate Degree";
  const gradeRange = parseGradeRange(fields.get("Grade Range") || "");
  const experientialLearning = fields.get("Experiential Learning") || summary.experientialLearning;
  const language = fields.get("Instruction Language") || summary.language || "English";
  const university = fields.get("University") || summary.university;
  const city = universityCities[university] ?? "Ontario";
  const prerequisites = parsePrerequisites(getPrerequisiteBullets($));
  const ouacCode = fields.get("OUAC Program Code") || summary.ouacCode;

  return {
    id: index + 1,
    university,
    name: summary.name,
    degree,
    city,
    campus_setting: inferCampusSetting(city),
    description: `${degree} program at ${university}. OUAC code: ${ouacCode}.`,
    admission_average_min: String(gradeRange.min),
    admission_average_max: String(gradeRange.max),
    typical_average: String(gradeRange.typical),
    tuition_domestic: 0,
    co_op: /co-op/i.test(experientialLearning),
    language,
    career_outcomes: [],
    interest_tags: deriveTags(summary.name, degree, experientialLearning),
    official_url: summary.url,
    last_verified: new Date().toISOString().slice(0, 10),
    prerequisites
  };
}

async function mapWithConcurrency<T, U>(
  items: T[],
  mapper: (item: T, index: number) => Promise<U>
) {
  const results = new Array<U>(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
      if ((index + 1) % 100 === 0) {
        console.log(`Imported ${index + 1}/${items.length} OUInfo programs`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

async function main() {
  console.log("Fetching OUInfo program index...");
  const summaries = await fetchProgramSummaries();
  console.log(`Found ${summaries.length} OUInfo programs.`);

  const programs = await mapWithConcurrency(summaries, fetchProgramDetail);
  const output = `import type { ProgramRow } from "./recommendations";\n\nexport const generatedPrograms: ProgramRow[] = ${JSON.stringify(programs, null, 2)};\n`;

  await writeFile(resolve("src/server/programCatalog.generated.ts"), output, "utf8");
  console.log(`Wrote ${programs.length} programs to src/server/programCatalog.generated.ts`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
