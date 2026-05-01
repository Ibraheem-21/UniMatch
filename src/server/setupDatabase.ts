import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { closePool, pool } from "./db";
import { generatedPrograms } from "./programCatalog.generated";

async function setupDatabase() {
  const schema = await readFile(resolve("db/schema.sql"), "utf8");

  await pool.query(schema);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const program of generatedPrograms) {
      const result = await client.query<{ id: number }>(
        `
          INSERT INTO programs
            (university, name, degree, city, campus_setting, description, admission_average_min,
             admission_average_max, typical_average, tuition_domestic, co_op, language,
             career_outcomes, interest_tags, official_url, last_verified)
          VALUES
            ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          RETURNING id
        `,
        [
          program.university,
          program.name,
          program.degree,
          program.city,
          program.campus_setting,
          program.description,
          Number(program.admission_average_min),
          Number(program.admission_average_max),
          Number(program.typical_average),
          program.tuition_domestic,
          program.co_op,
          program.language,
          program.career_outcomes,
          program.interest_tags,
          program.official_url,
          program.last_verified
        ]
      );

      for (const prerequisite of program.prerequisites) {
        await client.query(
          `
            INSERT INTO prerequisites
              (program_id, course_code, course_name, min_grade, required)
            VALUES
              ($1, $2, $3, $4, $5)
          `,
          [
            result.rows[0].id,
            prerequisite.courseCode,
            prerequisite.courseName,
            prerequisite.minGrade,
            prerequisite.required
          ]
        );
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  console.log(`Database schema created and ${generatedPrograms.length} OUInfo programs seeded.`);
}

setupDatabase()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
