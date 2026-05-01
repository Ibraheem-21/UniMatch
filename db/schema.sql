DROP TABLE IF EXISTS prerequisites;
DROP TABLE IF EXISTS programs;

CREATE TABLE programs (
  id SERIAL PRIMARY KEY,
  university TEXT NOT NULL,
  name TEXT NOT NULL,
  degree TEXT NOT NULL,
  city TEXT NOT NULL,
  campus_setting TEXT NOT NULL CHECK (campus_setting IN ('urban', 'suburban', 'rural')),
  description TEXT NOT NULL,
  admission_average_min NUMERIC(5,2) NOT NULL,
  admission_average_max NUMERIC(5,2) NOT NULL,
  typical_average NUMERIC(5,2) NOT NULL,
  tuition_domestic INTEGER NOT NULL,
  co_op BOOLEAN NOT NULL DEFAULT false,
  language TEXT NOT NULL DEFAULT 'English',
  career_outcomes TEXT[] NOT NULL DEFAULT '{}',
  interest_tags TEXT[] NOT NULL DEFAULT '{}',
  official_url TEXT,
  last_verified DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE prerequisites (
  id SERIAL PRIMARY KEY,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  course_code TEXT NOT NULL,
  course_name TEXT NOT NULL,
  min_grade NUMERIC(5,2),
  required BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX idx_programs_university ON programs (university);
CREATE INDEX idx_programs_city ON programs (city);
CREATE INDEX idx_programs_interest_tags ON programs USING GIN (interest_tags);
CREATE INDEX idx_prerequisites_program_id ON prerequisites (program_id);
