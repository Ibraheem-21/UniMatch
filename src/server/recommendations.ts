import { z } from "zod";
import { pool } from "./db";
import { fallbackPrograms } from "./programCatalog";

export const recommendationRequestSchema = z.object({
  courses: z
    .array(
      z.object({
        name: z.string().min(1),
        grade: z.coerce.number().min(0).max(100)
      })
    )
    .min(1),
  interests: z.array(z.string()).default([]),
  average: z.coerce.number().min(0).max(100).optional(),
  filters: z
    .object({
      universities: z.array(z.string()).default([]),
      geographicAreas: z.array(z.string()).default([])
    })
    .default({ universities: [], geographicAreas: [] })
});

type RecommendationRequest = z.infer<typeof recommendationRequestSchema>;

export type ProgramRow = {
  id: number;
  university: string;
  name: string;
  degree: string;
  city: string;
  campus_setting: string;
  description: string;
  admission_average_min: string;
  admission_average_max: string;
  typical_average: string;
  tuition_domestic: number;
  co_op: boolean;
  language: string;
  career_outcomes: string[];
  interest_tags: string[];
  official_url: string | null;
  last_verified: string;
  prerequisites: Array<{
    courseCode: string;
    courseName: string;
    minGrade: number | null;
    required: boolean;
  }>;
};

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeCourse(value: string) {
  return normalize(value).replace(/[^a-z0-9]/g, "");
}

function getGeographicArea(city: string) {
  const normalizedCity = normalize(city);

  if (["toronto", "mississauga", "scarborough", "markham", "brampton", "milton", "oshawa"].includes(normalizedCity)) {
    return "Greater Toronto Area";
  }

  if (["ottawa", "kingston"].includes(normalizedCity)) {
    return "Ottawa & Eastern Ontario";
  }

  if (["waterloo", "kitchener", "guelph", "brantford"].includes(normalizedCity)) {
    return "Waterloo-Wellington";
  }

  if (["london", "windsor", "hamilton"].includes(normalizedCity)) {
    return "Southwestern Ontario";
  }

  if (["st. catharines", "niagara"].includes(normalizedCity)) {
    return "Niagara";
  }

  if (["peterborough", "north bay", "orillia"].includes(normalizedCity)) {
    return "Central Ontario";
  }

  if (["sault ste. marie", "sudbury", "thunder bay", "hearst"].includes(normalizedCity)) {
    return "Northern Ontario";
  }

  if (normalizedCity === "ontario") {
    return "Ontario-wide";
  }

  return city || "Ontario-wide";
}

function getAverage(payload: RecommendationRequest) {
  if (typeof payload.average === "number") {
    return payload.average;
  }

  const grades = payload.courses.map((course) => course.grade);
  return grades.reduce((sum, grade) => sum + grade, 0) / grades.length;
}

function classify(studentAverage: number, typicalAverage: number) {
  if (studentAverage >= typicalAverage + 5) {
    return "safety";
  }

  if (studentAverage >= typicalAverage - 2) {
    return "match";
  }

  return "reach";
}

function averageScore(studentAverage: number, typicalAverage: number) {
  const delta = studentAverage - typicalAverage;
  if (delta >= 5) return 25;
  if (delta >= 0) return 22;
  if (delta >= -2) return 18;
  if (delta >= -5) return 12;
  return 6;
}

function interestScore(userInterests: string[], programTags: string[], description: string) {
  if (userInterests.length === 0) {
    return 0;
  }

  const normalizedTags = new Set(programTags.map(normalize));
  const normalizedDescription = normalize(description);
  const matches = userInterests.filter((interest) => {
    const normalizedInterest = normalize(interest);
    return normalizedTags.has(normalizedInterest) || normalizedDescription.includes(normalizedInterest);
  });

  return Math.min(20, Math.round((matches.length / userInterests.length) * 20));
}

function hasPrerequisites(program: ProgramRow, payload: RecommendationRequest) {
  const userCourses = new Map(
    payload.courses.map((course) => [normalizeCourse(course.name), course.grade])
  );

  const missing = [];

  for (const prerequisite of program.prerequisites.filter((item) => item.required)) {
    const courseCodeOptions = prerequisite.courseCode
      .split(/[\/|]/)
      .map((code) => normalizeCourse(code))
      .filter(Boolean);
    const codeMatch = courseCodeOptions
      .map((courseCode) => userCourses.get(courseCode))
      .find((grade) => grade !== undefined);
    const nameMatch = userCourses.get(normalizeCourse(prerequisite.courseName));
    const grade = codeMatch ?? nameMatch;

    if (grade === undefined) {
      missing.push(prerequisite);
      continue;
    }

    if (prerequisite.minGrade !== null && grade < prerequisite.minGrade) {
      missing.push(prerequisite);
    }
  }

  return {
    eligible: missing.length === 0,
    missing
  };
}

async function loadPrograms() {
  try {
    const result = await pool.query<ProgramRow>(`
      SELECT
        p.*,
        COALESCE(
          json_agg(
            json_build_object(
              'courseCode', pr.course_code,
              'courseName', pr.course_name,
              'minGrade', pr.min_grade,
              'required', pr.required
            )
            ORDER BY pr.id
          ) FILTER (WHERE pr.id IS NOT NULL),
          '[]'
        ) AS prerequisites
      FROM programs p
      LEFT JOIN prerequisites pr ON pr.program_id = p.id
      GROUP BY p.id
      ORDER BY p.university, p.name;
    `);

    return result.rows;
  } catch (error) {
    console.warn("PostgreSQL unavailable; using bundled Ontario program catalog fallback.");
    return fallbackPrograms;
  }
}

export async function getProgramFilterOptions() {
  const programs = await loadPrograms();
  const universities = [...new Set(programs.map((program) => program.university).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
  const geographicAreas = [...new Set(programs.map((program) => getGeographicArea(program.city)))].sort((a, b) =>
    a.localeCompare(b)
  );

  return { universities, geographicAreas };
}

export async function recommendPrograms(payload: RecommendationRequest) {
  const studentAverage = getAverage(payload);
  const interests = payload.interests.map((interest) => interest.trim()).filter(Boolean);
  const selectedUniversities = new Set(payload.filters.universities.map(normalize));
  const selectedGeographicAreas = new Set(payload.filters.geographicAreas.map(normalize));
  const programs = await loadPrograms();

  return programs
    .map((program) => {
      if (selectedUniversities.size > 0 && !selectedUniversities.has(normalize(program.university))) {
        return null;
      }

      if (selectedGeographicAreas.size > 0 && !selectedGeographicAreas.has(normalize(getGeographicArea(program.city)))) {
        return null;
      }

      const prerequisiteResult = hasPrerequisites(program, payload);

      if (!prerequisiteResult.eligible) {
        return null;
      }

      const admissionAverageMin = Number(program.admission_average_min);
      if (studentAverage < admissionAverageMin) {
        return null;
      }

      const typicalAverage = Number(program.typical_average);
      const avgScore = averageScore(studentAverage, typicalAverage);
      const interestsScore = interestScore(interests, program.interest_tags, program.description);
      const coOpScore = interests.some((interest) => normalize(interest).includes("co-op")) && program.co_op ? 10 : 5;
      const score = Math.min(100, 35 + avgScore + interestsScore + coOpScore);

      return {
        id: program.id,
        university: program.university,
        name: program.name,
        degree: program.degree,
        city: program.city,
        geographicArea: getGeographicArea(program.city),
        campusSetting: program.campus_setting,
        description: program.description,
        admissionAverageRange: {
          min: admissionAverageMin,
          max: Number(program.admission_average_max),
          typical: typicalAverage
        },
        tuitionDomestic: program.tuition_domestic,
        coOp: program.co_op,
        language: program.language,
        careerOutcomes: program.career_outcomes,
        interestTags: program.interest_tags,
        prerequisites: program.prerequisites,
        officialUrl: program.official_url,
        lastVerified: program.last_verified,
        matchScore: score,
        classification: classify(studentAverage, typicalAverage)
      };
    })
    .filter(Boolean)
    .sort((a, b) => b!.matchScore - a!.matchScore);
}
